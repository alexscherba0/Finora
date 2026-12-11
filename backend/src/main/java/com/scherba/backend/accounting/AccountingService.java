package com.scherba.backend.accounting;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import static com.scherba.backend.accounting.AccountingDtos.*;

@Service
class AccountingService {
    private static final UUID FEE_CATEGORY = UUID.fromString("00000000-0000-0000-0000-000000002007");
    private static final String DATE_DESC = " e.transaction_date DESC, e.created_at DESC, e.id DESC";
    private static final String ENTRY_COLUMNS = """
            SELECT e.*, (SELECT o.id FROM recurring_payment_occurrence o
                        WHERE o.owner_id = e.owner_id AND o.transaction_id = e.id) AS recurring_occurrence_id
            """;
    private static final RowMapper<Transaction> ENTRY = (row, index) -> new Transaction(
            row.getObject("id", UUID.class), row.getObject("account_id", UUID.class),
            row.getObject("category_id", UUID.class), row.getString("category_name"),
            TransactionType.valueOf(row.getString("type")), decimal(row, "amount"),
            row.getObject("transaction_date", LocalDate.class), row.getString("note"),
            row.getObject("target_account_id", UUID.class), decimal(row, "target_amount"), decimal(row, "exchange_rate"),
            decimal(row, "fee"), row.getObject("transfer_id", UUID.class), row.getObject("recurring_occurrence_id", UUID.class));

    private final JdbcClient jdbc;
    private final LedgerCatalog catalog;
    private final JsonMapper json;

    AccountingService(JdbcClient jdbc, LedgerCatalog catalog, JsonMapper json) {
        this.jdbc = jdbc;
        this.catalog = catalog;
        this.json = json;
    }

    List<Transaction> transactions(UUID ownerId, UUID accountId) {
        var scope = historyScope(ownerId, accountId);
        return jdbc.sql(ENTRY_COLUMNS + scope.sql() + " ORDER BY" + DATE_DESC)
                .params(scope.params()).query(ENTRY).list();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public HistoryPage transactionPage(UUID ownerId, HistoryFilter filter) {
        if (filter.page() < 0 || filter.size() < 1 || filter.size() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите допустимый номер и размер страницы.");
        }
        if (filter.from() != null && filter.to() != null && filter.from().isAfter(filter.to())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Дата начала должна предшествовать дате окончания.");
        }

        var scope = historyScope(ownerId, filter.accountId());
        scope.filter(" AND e.type = :type", "type", filter.type() == null ? null : filter.type().name());
        scope.filter(" AND e.category_id = :category", "category", filter.categoryId());
        scope.filter(" AND e.transaction_date >= :from", "from", filter.from());
        scope.filter(" AND e.transaction_date <= :to", "to", filter.to());
        if (filter.query() != null && !filter.query().isBlank()) {
            var query = filter.query().strip();
            if (query.length() > 200) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поисковый запрос слишком длинный.");
            }
            scope.filter("""
                     AND strpos(lower(concat_ws(' ', e.note, e.category_name, source.name, target.name)), lower(:query)) > 0
                    """, "query", query);
        }

        long total = jdbc.sql("SELECT COUNT(*)" + scope.sql()).params(scope.params()).query(Long.class).single();
        scope.params().put("size", filter.size());
        scope.params().put("offset", (long) filter.page() * filter.size());
        String order = switch (filter.sort()) {
            case dateDesc -> DATE_DESC;
            case dateAsc -> " e.transaction_date ASC, e.created_at ASC, e.id ASC";
            case amountDesc -> " e.amount DESC," + DATE_DESC;
            case amountAsc -> " e.amount ASC," + DATE_DESC;
        };
        var items = jdbc.sql(ENTRY_COLUMNS + scope.sql() + " ORDER BY" + order + " LIMIT :size OFFSET :offset")
                .params(scope.params()).query(ENTRY).list();
        return new HistoryPage(items, total, filter.page(), filter.size());
    }

    private HistoryScope historyScope(UUID ownerId, UUID accountId) {
        var scope = new HistoryScope(new StringBuilder("""
                 FROM ledger_entry e
                 JOIN account source ON source.id = e.account_id
                 LEFT JOIN account target ON target.id = e.target_account_id
                 WHERE e.owner_id = :owner
                """), new HashMap<>(Map.of("owner", ownerId)));
        if (accountId != null) {
            catalog.requireAccount(ownerId, accountId);
            scope.filter(" AND (e.account_id = :account OR e.target_account_id = :account)", "account", accountId);
        }
        return scope;
    }

    @Transactional
    public Transaction createTransaction(UUID ownerId, CreateTransaction request, UUID key) {
        return once(ownerId, key, "transaction", request, () -> {
            var id = UUID.randomUUID();
            validateTransaction(ownerId, request, null);
            jdbc.sql("""
                    INSERT INTO account_transaction (id, owner_id, account_id, category_id, type, amount, transaction_date, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(id, ownerId, request.accountId(), request.categoryId(), request.type().name(),
                            new BigDecimal(request.amount()), request.date(), request.note()).update();
            return entry(ownerId, id, "type <> 'TRANSFER' AND transfer_id IS NULL");
        });
    }

    @Transactional
    public Transaction updateTransaction(UUID ownerId, UUID id, CreateTransaction request) {
        var original = lockIndependentTransaction(ownerId, id);
        validateTransaction(ownerId, request, original);
        jdbc.sql("""
                UPDATE account_transaction SET account_id = ?, category_id = ?, type = ?, amount = ?,
                    transaction_date = ?, note = ?, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND id = ?
                """).params(request.accountId(), request.categoryId(), request.type().name(), new BigDecimal(request.amount()),
                        request.date(), request.note(), ownerId, id).update();
        return entry(ownerId, id, "type <> 'TRANSFER' AND transfer_id IS NULL");
    }

    @Transactional
    public void deleteTransaction(UUID ownerId, UUID id) {
        lockIndependentTransaction(ownerId, id);
        jdbc.sql("DELETE FROM account_transaction WHERE owner_id = ? AND id = ?").params(ownerId, id).update();
    }

    private Transaction lockIndependentTransaction(UUID ownerId, UUID id) {
        lockEntry(ownerId, id, "account_transaction", " AND transfer_id IS NULL");
        var original = entry(ownerId, id, "type <> 'TRANSFER' AND transfer_id IS NULL");
        if (original.recurringOccurrenceId() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Расход связан с подтверждённым платежом в календаре.");
        }
        return original;
    }

    private void validateTransaction(UUID ownerId, CreateTransaction request, Transaction original) {
        catalog.lockAccounts(ownerId, List.of(request.accountId())).getFirst()
                .requireAvailable(original == null ? null : original.accountId());
        positiveAmount(request.amount());
        catalog.requireTransactionCategory(ownerId, request.categoryId(), request.type(),
                original == null ? null : original.categoryId());
    }

    @Transactional
    public Transaction createTransfer(UUID ownerId, SaveTransfer request, UUID key) {
        return once(ownerId, key, "transfer", request, () -> {
            var id = UUID.randomUUID();
            var amounts = validateTransfer(ownerId, request, null);
            jdbc.sql("""
                    INSERT INTO ledger_transfer (id, owner_id, account_id, target_account_id, amount, target_amount,
                        exchange_rate, transaction_date, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(id, ownerId, request.accountId(), request.targetAccountId(), amounts.source(), amounts.target(),
                            amounts.rate(), request.date(), request.note()).update();
            saveFee(ownerId, id, request, amounts.fee());
            return entry(ownerId, id, "type = 'TRANSFER'");
        });
    }

    @Transactional
    public Transaction updateTransfer(UUID ownerId, UUID id, SaveTransfer request) {
        lockEntry(ownerId, id, "ledger_transfer", "");
        var original = entry(ownerId, id, "type = 'TRANSFER'");
        var amounts = validateTransfer(ownerId, request, original);
        jdbc.sql("""
                UPDATE ledger_transfer SET account_id = ?, target_account_id = ?, amount = ?, target_amount = ?,
                    exchange_rate = ?, transaction_date = ?, note = ?, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND id = ?
                """).params(request.accountId(), request.targetAccountId(), amounts.source(), amounts.target(), amounts.rate(),
                        request.date(), request.note(), ownerId, id).update();
        saveFee(ownerId, id, request, amounts.fee());
        return entry(ownerId, id, "type = 'TRANSFER'");
    }

    void deleteTransfer(UUID ownerId, UUID id) {
        if (jdbc.sql("DELETE FROM ledger_transfer WHERE owner_id = ? AND id = ?").params(ownerId, id).update() == 0) {
            throw entryNotFound();
        }
    }

    private TransferAmounts validateTransfer(UUID ownerId, SaveTransfer request, Transaction original) {
        if (request.accountId().equals(request.targetAccountId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Выберите два разных счёта.");
        }
        var accounts = catalog.lockAccounts(ownerId, List.of(request.accountId(), request.targetAccountId()));
        var source = accounts.getFirst().id().equals(request.accountId()) ? accounts.getFirst() : accounts.getLast();
        var target = accounts.getFirst().id().equals(request.targetAccountId()) ? accounts.getFirst() : accounts.getLast();
        source.requireAvailable(original == null ? null : original.accountId());
        target.requireAvailable(original == null ? null : original.targetAccountId());
        var sourceAmount = positiveAmount(request.amount());
        var targetAmount = positiveAmount(request.targetAmount());
        if (source.currency() == target.currency() && sourceAmount.compareTo(targetAmount) != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Для счетов в одной валюте суммы перевода должны совпадать.");
        }
        var fee = request.fee() == null ? BigDecimal.ZERO : new BigDecimal(request.fee());
        var rate = targetAmount.divide(sourceAmount, 16, RoundingMode.HALF_UP);
        return new TransferAmounts(sourceAmount, targetAmount, rate, fee);
    }

    private void saveFee(UUID ownerId, UUID id, SaveTransfer request, BigDecimal fee) {
        if (fee.signum() == 0) {
            jdbc.sql("DELETE FROM account_transaction WHERE owner_id = ? AND transfer_id = ?").params(ownerId, id).update();
            return;
        }
        jdbc.sql("""
                INSERT INTO account_transaction (id, owner_id, account_id, category_id, type, amount, transaction_date, transfer_id)
                VALUES (?, ?, ?, ?, 'EXPENSE', ?, ?, ?)
                ON CONFLICT (transfer_id) DO UPDATE SET account_id = EXCLUDED.account_id, amount = EXCLUDED.amount,
                    transaction_date = EXCLUDED.transaction_date, updated_at = CURRENT_TIMESTAMP
                """).params(UUID.randomUUID(), ownerId, request.accountId(), FEE_CATEGORY, fee, request.date(), id).update();
    }

    private void lockEntry(UUID ownerId, UUID id, String table, String condition) {
        jdbc.sql("SELECT id FROM " + table + " WHERE owner_id = ? AND id = ?" + condition + " FOR UPDATE")
                .params(ownerId, id).query(UUID.class).optional().orElseThrow(AccountingService::entryNotFound);
    }

    private Transaction entry(UUID ownerId, UUID id, String condition) {
        return jdbc.sql(ENTRY_COLUMNS + " FROM ledger_entry e WHERE e.owner_id = ? AND e.id = ? AND " + condition)
                .params(ownerId, id).query(ENTRY).optional().orElseThrow(AccountingService::entryNotFound);
    }

    private Transaction once(UUID ownerId, UUID key, String operation, Object request, Supplier<Transaction> save) {
        if (key == null) {
            return save.get();
        }
        var fingerprint = digest(operation + ":" + json.writeValueAsString(request));
        int reserved = jdbc.sql("""
                INSERT INTO ledger_request (owner_id, request_key, fingerprint)
                VALUES (?, ?, ?) ON CONFLICT (owner_id, request_key) DO NOTHING
                """).params(ownerId, key, fingerprint).update();
        if (reserved == 0) {
            return jdbc.sql("SELECT fingerprint, response::text FROM ledger_request WHERE owner_id = ? AND request_key = ?")
                    .params(ownerId, key).query((row, index) -> {
                        if (!fingerprint.equals(row.getString(1))) {
                            throw new ResponseStatusException(HttpStatus.CONFLICT, "Этот ключ уже использован для другого запроса.");
                        }
                        return json.readValue(row.getString(2), Transaction.class);
                    }).single();
        }
        var created = save.get();
        jdbc.sql("UPDATE ledger_request SET response = CAST(? AS jsonb) WHERE owner_id = ? AND request_key = ?")
                .params(json.writeValueAsString(created), ownerId, key).update();
        return created;
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static BigDecimal positiveAmount(String value) {
        var amount = new BigDecimal(value);
        if (amount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Сумма операции должна быть больше нуля.");
        }
        return amount;
    }

    private static String decimal(ResultSet row, String field) throws SQLException {
        BigDecimal value = row.getBigDecimal(field);
        return value == null ? null : value.toPlainString();
    }

    private static ResponseStatusException entryNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Операция не найдена.");
    }

    private record TransferAmounts(BigDecimal source, BigDecimal target, BigDecimal rate, BigDecimal fee) {}

    private record HistoryScope(StringBuilder sql, Map<String, Object> params) {
        void filter(String condition, String name, Object value) {
            if (value != null) {
                sql.append(condition);
                params.put(name, value);
            }
        }
    }
}

