package com.scherba.backend.savings;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class SavingsMathTests {
    @Test
    void computesCappedProgressAndRoundedMonthlyContribution() {
        assertThat(SavingsMath.progressPercent(new BigDecimal("25"), new BigDecimal("100"))).isEqualTo("25.00");
        assertThat(SavingsMath.progressPercent(new BigDecimal("110"), new BigDecimal("100"))).isEqualTo("100.00");
        assertThat(SavingsMath.monthlyContribution(new BigDecimal("50"), new BigDecimal("100"),
                LocalDate.of(2026, 12, 11), LocalDate.of(2027, 3, 11))).isEqualTo("16.67");
    }

    @Test
    void forecastsFromPositiveNetContributionsAndLeavesNoHistoryUnestimated() {
        LocalDate today = LocalDate.of(2026, 12, 11);
        assertThat(SavingsMath.forecastDate(new BigDecimal("50"), new BigDecimal("150"),
                new BigDecimal("100"), LocalDate.of(2026, 11, 1), today))
                .isEqualTo(LocalDate.of(2027, 2, 11));
        assertThat(SavingsMath.forecastDate(new BigDecimal("50"), new BigDecimal("150"),
                BigDecimal.ZERO, null, today)).isNull();
    }

    @Test
    void leavesForecastUnavailableWhenItExceedsTheSupportedCalendar() {
        LocalDate today = LocalDate.of(2026, 12, 11);
        assertThat(SavingsMath.forecastDate(new BigDecimal("0.01"), new BigDecimal("10000.00"),
                new BigDecimal("0.01"), today, today)).isNull();
    }
}
