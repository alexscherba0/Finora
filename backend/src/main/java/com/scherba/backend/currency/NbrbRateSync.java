package com.scherba.backend.currency;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.EnumMap;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static com.scherba.backend.currency.CurrencyDtos.*;

@Service
class NbrbRateSync {
    private static final int MAX_PAYLOAD_BYTES = 65_536;
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build();

    private final CurrencyService currencies;
    private final URI ratesUrl;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    NbrbRateSync(CurrencyService currencies,
                 @Value("${finora.nbrb.rates-url:https://api.nbrb.by/exrates/rates}") URI ratesUrl) {
        this.currencies = currencies;
        this.ratesUrl = ratesUrl;
    }

    List<Rate> sync(LocalDate date) {
        CurrencyService.validateDate(date);
        URI uri = UriComponentsBuilder.fromUri(ratesUrl).queryParam("periodicity", 0)
                .queryParam("ondate", date).build().toUri();
        var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(6))
                .header("Accept", "application/json").GET().build();
        byte[] data = download(request);
        List<Rate> rates;
        try {
            rates = parseRates(data, date);
        } catch (RuntimeException invalidPayload) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "НБРБ вернул некорректный ответ.", invalidPayload);
        }
        if (rates.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "В ответе НБРБ нет курсов поддерживаемых валют.");
        }
        return currencies.storeOfficialRates(rates);
    }

    private byte[] download(HttpRequest request) {
        var pending = http.sendAsync(request, response -> boundedBody());
        try {
            var response = pending.get(6, TimeUnit.SECONDS);
            if (response.statusCode() != 200) {
                throw upstreamUnavailable(null);
            }
            return response.body();
        } catch (ExecutionException | TimeoutException error) {
            pending.cancel(true);
            throw upstreamUnavailable(error);
        } catch (InterruptedException error) {
            pending.cancel(true);
            Thread.currentThread().interrupt();
            throw upstreamUnavailable(error);
        }
    }

    private static HttpResponse.BodySubscriber<byte[]> boundedBody() {
        var body = new ByteArrayOutputStream();
        var receiver = HttpResponse.BodySubscribers.ofByteArrayConsumer(part -> part.ifPresent(bytes -> {
            if (bytes.length > MAX_PAYLOAD_BYTES - body.size()) {
                throw new IllegalArgumentException("Rate payload exceeds size limit");
            }
            body.writeBytes(bytes);
        }));
        return HttpResponse.BodySubscribers.mapping(receiver, ignored -> body.toByteArray());
    }

    private static List<Rate> parseRates(byte[] data, LocalDate requestedDate) {
        JsonNode rows = JSON.readTree(data);
        if (rows == null || !rows.isArray()) {
            throw new IllegalArgumentException("Expected array of rates");
        }
        var rates = new EnumMap<Code, Rate>(Code.class);
        for (JsonNode row : rows) {
            Code code = supportedCurrency(row.path("Cur_Abbreviation").asString());
            if (code == null) {
                continue;
            }
            LocalDate date = LocalDateTime.parse(row.path("Date").asString()).toLocalDate();
            CurrencyService.validateDate(date);
            if (date.isAfter(requestedDate)) {
                throw new IllegalArgumentException("Rate date is after the requested date");
            }
            JsonNode scale = row.path("Cur_Scale");
            JsonNode official = row.path("Cur_OfficialRate");
            if (!scale.isIntegralNumber() || !scale.canConvertToLong() || scale.longValue() <= 0 || !official.isNumber()) {
                throw new IllegalArgumentException("Invalid scale or official rate");
            }
            BigDecimal publishedRate = official.decimalValue();
            if (publishedRate.signum() <= 0 || Math.abs((long) publishedRate.scale()) > 24 || publishedRate.precision() > 24) {
                throw new IllegalArgumentException("Invalid official rate");
            }
            BigDecimal rate = publishedRate.divide(BigDecimal.valueOf(scale.longValue()), 12, RoundingMode.HALF_UP);
            if (rate.signum() <= 0 || rate.precision() > 24) {
                throw new IllegalArgumentException("Invalid normalized rate");
            }
            if (rates.putIfAbsent(code, new Rate(code, date, CurrencyService.decimal(rate), Source.NBRB)) != null) {
                throw new IllegalArgumentException("Duplicate currency in NBRB response");
            }
        }
        return List.copyOf(rates.values());
    }

    private static Code supportedCurrency(String value) {
        for (Code code : Code.values()) {
            if (code != Code.BYN && code.name().equals(value)) {
                return code;
            }
        }
        return null;
    }

    private static ResponseStatusException upstreamUnavailable(Exception cause) {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Не удалось получить курсы НБРБ. Повторите попытку позже.", cause);
    }
}
