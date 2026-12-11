package com.scherba.backend.currency;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.time.LocalDate;
import java.util.List;

final class CurrencyDtos {
    enum Code {
        BYN, USD, EUR, PLN, RUB
    }

    enum Source {
        NBRB, MANUAL
    }

    record Currency(Code code, String name) {}

    record Settings(@NotNull Code baseCurrency) {}

    record Rate(Code currency, LocalDate date, String rate, Source source) {}

    record ManualRate(
            @NotNull Code currency,
            @NotNull LocalDate date,
            @NotNull @Pattern(regexp = "[0-9]{1,12}(?:\\.[0-9]{1,12})?") String rate
    ) {}

    record SyncRequest(@NotNull LocalDate date) {}

    record Capital(Code baseCurrency, String total, String knownTotal, List<Code> missingCurrencies,
                   String availableTotal, String availableKnownTotal, List<Code> availableMissingCurrencies,
                   LocalDate date) {}

    record ConvertedAmount(String total, String knownTotal, List<Code> missingCurrencies) {}

    record CategoryAmount(java.util.UUID categoryId, String categoryName, ConvertedAmount amount) {}

    record MonthAmount(LocalDate month, ConvertedAmount income, ConvertedAmount expense) {}

    record AccountAmount(java.util.UUID accountId, String accountName, Code currency, String balance,
                         boolean archived, ConvertedAmount baseValue) {}

    record CurrencyAmount(Code currency, String balance, ConvertedAmount baseValue) {}

    record Analytics(Code baseCurrency, LocalDate from, LocalDate to, ConvertedAmount income,
                     ConvertedAmount expense, List<CategoryAmount> expensesByCategory,
                     List<MonthAmount> monthly, List<AccountAmount> accounts,
                     List<CurrencyAmount> currencies) {}
}
