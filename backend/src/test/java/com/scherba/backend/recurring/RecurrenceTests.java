package com.scherba.backend.recurring;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class RecurrenceTests {
    @Test
    void shortMonthsDoNotMoveTheAnchorForLaterPayments() {
        var anchor = LocalDate.of(2026, 1, 31);
        assertThat(Recurrence.MONTHLY.date(anchor, 1)).isEqualTo(LocalDate.of(2026, 2, 28));
        assertThat(Recurrence.MONTHLY.date(anchor, 2)).isEqualTo(LocalDate.of(2026, 3, 31));
        assertThat(Recurrence.MONTHLY.firstOnOrAfter(anchor, LocalDate.of(2026, 3, 1))).isEqualTo(2);
        assertThat(Recurrence.QUARTERLY.date(anchor, 1)).isEqualTo(LocalDate.of(2026, 4, 30));
        assertThat(Recurrence.QUARTERLY.date(anchor, 2)).isEqualTo(LocalDate.of(2026, 7, 31));
    }

    @Test
    void weeklyAndYearlyRecurrencesPreserveTheirOriginalAnchor() {
        var anchor = LocalDate.of(2024, 2, 29);
        assertThat(Recurrence.WEEKLY.firstOnOrAfter(anchor, LocalDate.of(2024, 3, 8))).isEqualTo(2);
        assertThat(Recurrence.YEARLY.date(anchor, 1)).isEqualTo(LocalDate.of(2025, 2, 28));
        assertThat(Recurrence.YEARLY.date(anchor, 4)).isEqualTo(LocalDate.of(2028, 2, 29));
        assertThat(Recurrence.YEARLY.firstOnOrAfter(anchor, LocalDate.of(2023, 1, 1))).isZero();
    }
}
