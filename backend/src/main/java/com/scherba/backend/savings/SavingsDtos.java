package com.scherba.backend.savings;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class SavingsDtos {
    private static final String DECIMAL = "[0-9]{1,14}(?:\\.[0-9]{1,2})?";

    enum Currency { BYN, USD, EUR, PLN, RUB }
    enum Priority { LOW, MEDIUM, HIGH }
    enum GoalStatus { ACTIVE, PAUSED, ARCHIVED }
    enum OperationType { DEPOSIT, WITHDRAWAL }

    record CreateGoal(
            @NotBlank @Size(max = 120) String name,
            @NotNull @Pattern(regexp = DECIMAL) String targetAmount,
            @NotNull Currency currency,
            @NotNull LocalDate targetDate,
            @NotNull Priority priority
    ) {}

    record CreateOperation(
            @NotNull UUID accountId,
            @NotNull OperationType type,
            @NotNull @Pattern(regexp = DECIMAL) String amount,
            @NotNull LocalDate date
    ) {}

    record Reserve(UUID accountId, String accountName, String amount) {}

    record Goal(UUID id, String name, String targetAmount, Currency currency, LocalDate targetDate,
                Priority priority, GoalStatus status, String balance, String progressPercent,
                String monthlyContribution, LocalDate forecastDate, List<Reserve> reserves) {}

    record Operation(UUID id, UUID goalId, UUID accountId, OperationType type, String amount, LocalDate date) {}

    private SavingsDtos() {}
}
