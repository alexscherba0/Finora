package com.scherba.backend.recurring;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
class RecurringPaymentJob {
    private final RecurringPaymentService recurring;

    RecurringPaymentJob(RecurringPaymentService recurring) {
        this.recurring = recurring;
    }

    @Scheduled(initialDelay = 5_000, fixedDelay = 900_000)
    void planDuePayments() {
        recurring.planDuePayments();
    }
}
