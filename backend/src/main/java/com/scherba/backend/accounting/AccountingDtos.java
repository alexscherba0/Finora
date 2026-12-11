package com.scherba.backend.accounting;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.UUID;

final class AccountingDtos {
    private static final String DECIMAL = "[0-9]{1,14}(?:\\.[0-9]{1,2})?";

    enum Currency {
        BYN, USD, EUR, PLN, RUB
    }

    enum TransactionType {
        INCOME, EXPENSE, TRANSFER
    }

    record CreateAccount(
            @NotBlank @Size(max = 120) String name,
            @NotNull Currency currency,
            @NotNull @Pattern(regexp = "-?" + DECIMAL) String initialBalance
    ) {}

    record UpdateAccount(
            @NotBlank @Size(max = 120) String name,
            @NotNull @Pattern(regexp = "-?" + DECIMAL) String initialBalance
    ) {}

    record Account(UUID id, String name, Currency currency, String initialBalance, String balance,
                   boolean archived, boolean excludedFromAvailable) {}

    record AccountAvailability(@NotNull Boolean excludedFromAvailable) {}

    record Category(UUID id, String name, TransactionType type, UUID parentId, boolean custom, boolean archived) {}

    record SaveCategory(@NotBlank @Size(max = 120) String name, @NotNull TransactionType type, UUID parentId) {}

    record CreateTransaction(
            @NotNull UUID accountId,
            @NotNull UUID categoryId,
            @NotNull TransactionType type,
            @NotNull @Pattern(regexp = DECIMAL) String amount,
            @NotNull LocalDate date,
            @Size(max = 500) String note
    ) {}

    record SaveTransfer(
            @NotNull UUID accountId,
            @NotNull UUID targetAccountId,
            @NotNull @Pattern(regexp = DECIMAL) String amount,
            @NotNull @Pattern(regexp = DECIMAL) String targetAmount,
            @Pattern(regexp = DECIMAL) String fee,
            @NotNull LocalDate date,
            @Size(max = 500) String note
    ) {}

    record Transaction(
            UUID id, UUID accountId, UUID categoryId, String categoryName,
            TransactionType type, String amount, LocalDate date, String note,
            UUID targetAccountId, String targetAmount, String exchangeRate, String fee, UUID transferId,
            UUID recurringOccurrenceId
    ) {}

    enum HistorySort {
        dateDesc, dateAsc, amountDesc, amountAsc
    }

    record HistoryFilter(UUID accountId, String query, TransactionType type, UUID categoryId,
                         LocalDate from, LocalDate to, HistorySort sort, int page, int size) {}

    record HistoryPage(java.util.List<Transaction> items, long total, int page, int size) {}
}
