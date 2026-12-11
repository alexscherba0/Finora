package com.scherba.backend.savings;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;

final class SavingsMath {
    private static final YearMonth LAST_ISO_MONTH = YearMonth.of(9999, 12);

    private SavingsMath() {}

    static String progressPercent(BigDecimal balance, BigDecimal target) {
        return balance.multiply(BigDecimal.valueOf(100)).divide(target, 2, RoundingMode.HALF_UP)
                .min(BigDecimal.valueOf(100)).setScale(2, RoundingMode.DOWN).toPlainString();
    }

    static String monthlyContribution(BigDecimal balance, BigDecimal target, LocalDate today, LocalDate targetDate) {
        BigDecimal remaining = target.subtract(balance).max(BigDecimal.ZERO);
        long months = Math.max(1, ChronoUnit.MONTHS.between(YearMonth.from(today), YearMonth.from(targetDate)));
        return remaining.divide(BigDecimal.valueOf(months), 2, RoundingMode.CEILING).toPlainString();
    }

    static LocalDate forecastDate(BigDecimal balance, BigDecimal target, BigDecimal netContributions,
                                  LocalDate firstOperationDate, LocalDate today) {
        BigDecimal remaining = target.subtract(balance).max(BigDecimal.ZERO);
        if (remaining.signum() == 0) return today;
        if (firstOperationDate == null || netContributions.signum() <= 0) return null;
        long monthsElapsed = Math.max(1, ChronoUnit.MONTHS.between(
                YearMonth.from(firstOperationDate), YearMonth.from(today)) + 1);
        BigDecimal monthlyAverage = netContributions.divide(BigDecimal.valueOf(monthsElapsed), 8, RoundingMode.HALF_UP);
        if (monthlyAverage.signum() <= 0) return null;
        BigDecimal monthsNeeded = remaining.divide(monthlyAverage, 0, RoundingMode.CEILING);
        long supportedMonths = ChronoUnit.MONTHS.between(YearMonth.from(today), LAST_ISO_MONTH);
        if (monthsNeeded.compareTo(BigDecimal.valueOf(supportedMonths)) > 0) return null;
        return today.plusMonths(monthsNeeded.longValueExact());
    }
}
