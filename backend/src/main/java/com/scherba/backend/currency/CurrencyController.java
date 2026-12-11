package com.scherba.backend.currency;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.currency.CurrencyDtos.*;

@RestController
@RequestMapping("/api/v1")
class CurrencyController {
    private final CurrencyService currencies;
    private final NbrbRateSync nbrb;

    CurrencyController(CurrencyService currencies, NbrbRateSync nbrb) {
        this.currencies = currencies;
        this.nbrb = nbrb;
    }

    @GetMapping("/currencies")
    List<Currency> catalog() {
        return currencies.currencies();
    }

    @GetMapping("/currency-settings")
    Settings settings(@AuthenticationPrincipal Jwt jwt) {
        return currencies.settings(UUID.fromString(jwt.getSubject()));
    }

    @PutMapping("/currency-settings")
    Settings updateSettings(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Settings request) {
        return currencies.updateSettings(UUID.fromString(jwt.getSubject()), request);
    }

    @GetMapping("/rates")
    List<Rate> rates(@AuthenticationPrincipal Jwt jwt,
                     @RequestParam(required = false) Code currency,
                     @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                     @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return currencies.rates(UUID.fromString(jwt.getSubject()), currency, from, to);
    }

    @PutMapping("/rates/manual")
    Rate setManualRate(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ManualRate request) {
        return currencies.setManualRate(UUID.fromString(jwt.getSubject()), request);
    }

    @PostMapping("/rates/sync")
    List<Rate> sync(@Valid @RequestBody SyncRequest request) {
        return nbrb.sync(request.date());
    }

    @GetMapping("/capital")
    Capital capital(@AuthenticationPrincipal Jwt jwt) {
        return currencies.capital(UUID.fromString(jwt.getSubject()));
    }

    @GetMapping("/analytics")
    Analytics analytics(@AuthenticationPrincipal Jwt jwt,
                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return currencies.analytics(UUID.fromString(jwt.getSubject()), from, to);
    }
}
