package com.scherba.backend.recurring;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.UUID;

final class RecurringPaymentDtos {
    enum Kind { SUBSCRIPTION, BILL }

    enum Status { PLANNED, PAID, CANCELED }

    record Draft(@NotBlank @Size(max = 120) String name, @NotNull Kind kind,
                 @NotNull UUID accountId, @NotNull UUID categoryId,
                 @NotNull @Pattern(regexp = "[0-9]{1,14}(?:\\.[0-9]{1,2})?") String amount,
                 @NotNull Recurrence frequency, @NotNull LocalDate startDate) {}

    record Payment(UUID id, String name, Kind kind, UUID accountId, UUID categoryId, String amount,
                   Recurrence frequency, LocalDate startDate, String currency, boolean archived,
                   String monthlyCost, String annualCost) {}

    record Occurrence(UUID id, UUID recurringPaymentId, String name, Kind kind, UUID accountId,
                      UUID categoryId, String amount, String currency, LocalDate dueDate,
                      Status status, LocalDate paidDate, UUID transactionId) {}

    record Confirmation(@NotNull LocalDate paidDate) {}
}
