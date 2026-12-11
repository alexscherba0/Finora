package com.scherba.backend.recurring;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;

enum Recurrence {
    WEEKLY(0, 52),
    MONTHLY(1, 12),
    QUARTERLY(3, 4),
    YEARLY(12, 1);

    private final int months;
    private final int paymentsPerYear;

    Recurrence(int months, int paymentsPerYear) {
        this.months = months;
        this.paymentsPerYear = paymentsPerYear;
    }

    LocalDate date(LocalDate anchor, long index) {
        return this == WEEKLY ? anchor.plusWeeks(index) : anchor.plusMonths(index * months);
    }

    long firstOnOrAfter(LocalDate anchor, LocalDate from) {
        if (!from.isAfter(anchor)) {
            return 0;
        }
        long index = this == WEEKLY ? ChronoUnit.WEEKS.between(anchor, from)
                : ChronoUnit.MONTHS.between(YearMonth.from(anchor), YearMonth.from(from)) / months;
        return date(anchor, index).isBefore(from) ? index + 1 : index;
    }

    int paymentsPerYear() {
        return paymentsPerYear;
    }
}
