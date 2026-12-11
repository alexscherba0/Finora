package com.scherba.backend.currency;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.server.ResponseStatusException;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(prefix = "finora.nbrb", name = "auto-sync-enabled", havingValue = "true", matchIfMissing = true)
class NbrbRateJob {
    private static final Logger LOG = LoggerFactory.getLogger(NbrbRateJob.class);

    private final CurrencyService currencies;
    private final NbrbRateSync nbrb;

    NbrbRateJob(CurrencyService currencies, NbrbRateSync nbrb) {
        this.currencies = currencies;
        this.nbrb = nbrb;
    }

    @Scheduled(initialDelay = 60_000, fixedDelay = 3_600_000)
    void syncToday() {
        var date = CurrencyService.today();
        if (!currencies.hasOfficialRates(date)) {
            try {
                nbrb.sync(date);
            } catch (ResponseStatusException error) {
                LOG.warn("Could not import NBRB rates for {}: {}", date, error.getReason());
            }
        }
    }
}
