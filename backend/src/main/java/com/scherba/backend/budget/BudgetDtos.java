package com.scherba.backend.budget;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class BudgetDtos {
    private static final String AMOUNT = "[0-9]{1,14}(?:\\.[0-9]{1,2})?";

    enum Kind { MONTHLY, CUSTOM }

    enum Status { OK, WARNING, EXCEEDED, UNAVAILABLE }

    enum Currency { BYN, USD, EUR, PLN, RUB }

    record LimitDraft(@NotNull UUID categoryId, @NotNull @Pattern(regexp = AMOUNT) String amount) {}

    record Draft(@NotBlank @Size(max = 120) String name,
                 @NotNull Kind kind, @NotNull Currency currency,
                 @NotNull LocalDate from, @NotNull LocalDate to,
                 @NotNull @Pattern(regexp = AMOUNT) String amount,
                 @NotNull List<@NotNull @Valid LimitDraft> limits) {}

    record Limit(UUID categoryId, String categoryName, String amount, String spent,
                 String remaining, Status status, List<Currency> missingCurrencies) {}

    record Summary(UUID id, String name, Kind kind, Currency currency, LocalDate from, LocalDate to,
                   String amount, String spent, String remaining, String dailyRemaining, Status status,
                   List<Currency> missingCurrencies, List<Limit> limits) {}
}
