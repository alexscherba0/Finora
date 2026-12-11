package com.scherba.backend.savings;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.savings.SavingsDtos.*;

@Service
class SavingsService {
    private static final ZoneId MINSK = ZoneId.of("Europe/Minsk");

    private final JdbcClient jdbc;
    private final JsonMapper json;

    SavingsService(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    List<Goal> goals(UUID ownerId) {
        return jdbc.sql("""
                SELECT g.*, COALESCE(SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END), 0) AS balance,
                    MIN(o.operation_date) AS first_operation_date,
                    COALESCE(SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END), 0) AS net_contributions
                FROM savings_goal g
                LEFT JOIN savings_operation o ON o.owner_id = g.owner_id AND o.goal_id = g.id
                WHERE g.owner_id = :owner
                GROUP BY g.id
                ORDER BY CASE g.status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 ELSE 2 END,
                         g.target_date, g.created_at, g.id
                """).param("owner", ownerId).query((row, index) -> goal(ownerId, row)).list();
    }

    @Transactional
    public Goal createGoal(UUID ownerId, CreateGoal request) {
        BigDecimal target = positive(request.targetAmount());
        if (request.targetDate().isBefore(today())) {
            throw badRequest("Срок достижения не может быть в прошлом.");
        }
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO savings_goal (id, owner_id, name, target_amount, currency, target_date, priority)
                VALUES (:id, :owner, :name, :target, :currency, :date, :priority)
                """).param("id", id).param("owner", ownerId).param("name", request.name().strip())
                .param("target", target).param("currency", request.currency().name())
                .param("date", request.targetDate()).param("priority", request.priority().name()).update();
        return findGoal(ownerId, id);
    }

    @Transactional
    public Goal pause(UUID ownerId, UUID id) {
        return changeStatus(ownerId, id, GoalStatus.ACTIVE, GoalStatus.PAUSED);
    }

    @Transactional
    public Goal resume(UUID ownerId, UUID id) {
        return changeStatus(ownerId, id, GoalStatus.PAUSED, GoalStatus.ACTIVE);
    }

    @Transactional
    public Goal archive(UUID ownerId, UUID id) {
        lockGoal(ownerId, id);
        Goal current = findGoal(ownerId, id);
        if (current.status() == GoalStatus.ARCHIVED) return current;
        if (new BigDecimal(current.balance()).compareTo(new BigDecimal(current.targetAmount())) < 0) {
            throw badRequest("Архивировать можно только достигнутую цель.");
        }
        updateStatus(ownerId, id, GoalStatus.ARCHIVED);
        return findGoal(ownerId, id);
    }

    @Transactional
    public Operation createOperation(UUID ownerId, UUID goalId, CreateOperation request, UUID key) {
        if (key == null) throw badRequest("Для операции копилки требуется ключ идемпотентности.");
        BigDecimal amount = positive(request.amount());
        String fingerprint = digest(goalId + ":" + json.writeValueAsString(request));
        Operation existing = findOperation(ownerId, key, fingerprint);
        if (existing != null) return existing;
        int requestReserved = jdbc.sql("""
                INSERT INTO savings_request (owner_id, request_key, fingerprint)
                VALUES (:owner, :key, :fingerprint) ON CONFLICT (owner_id, request_key) DO NOTHING
                """).param("owner", ownerId).param("key", key).param("fingerprint", fingerprint).update();
        if (requestReserved == 0) {
            return java.util.Objects.requireNonNull(findOperation(ownerId, key, fingerprint),
                    "Committed savings request has no operation.");
        }

        var goal = jdbc.sql("""
                SELECT currency, status FROM savings_goal WHERE owner_id = :owner AND id = :goal FOR UPDATE
                """).param("owner", ownerId).param("goal", goalId)
                .query((row, index) -> new GoalState(Currency.valueOf(row.getString("currency")),
                        GoalStatus.valueOf(row.getString("status"))))
                .optional().orElseThrow(SavingsService::notFound);
        if (request.type() == OperationType.DEPOSIT
                && (goal.status() == GoalStatus.ARCHIVED || goal.status() == GoalStatus.PAUSED)) {
            throw badRequest("Пополнять можно только активную копилку. Сначала возобновите накопление.");
        }

        var account = jdbc.sql("""
                SELECT currency, archived FROM account WHERE owner_id = :owner AND id = :account FOR UPDATE
                """).param("owner", ownerId).param("account", request.accountId())
                .query((row, index) -> new AccountState(Currency.valueOf(row.getString("currency")), row.getBoolean("archived")))
                .optional().orElseThrow(SavingsService::notFound);
        if (account.archived()) throw badRequest("Выберите активный счёт.");
        if (account.currency() != goal.currency()) {
            throw badRequest("Валюта счёта должна совпадать с валютой копилки.");
        }

        if (request.type() == OperationType.DEPOSIT) {
            BigDecimal available = jdbc.sql("""
                    SELECT a.balance - COALESCE((
                        SELECT SUM(CASE WHEN type = 'DEPOSIT' THEN amount ELSE -amount END)
                        FROM savings_operation WHERE owner_id = a.owner_id AND account_id = a.id
                    ), 0)
                    FROM account_balance a WHERE a.owner_id = :owner AND a.id = :account
                    """)
                    .param("owner", ownerId).param("account", request.accountId()).query(BigDecimal.class).single();
            if (available.compareTo(amount) < 0) {
                throw badRequest("На счёте недостаточно доступных средств для пополнения.");
            }
        } else {
            BigDecimal reserved = jdbc.sql("""
                    SELECT COALESCE(SUM(CASE WHEN type = 'DEPOSIT' THEN amount ELSE -amount END), 0)
                    FROM savings_operation WHERE owner_id = :owner AND goal_id = :goal AND account_id = :account
                    """).param("owner", ownerId).param("goal", goalId).param("account", request.accountId())
                    .query(BigDecimal.class).single();
            if (reserved.compareTo(amount) < 0) {
                throw badRequest("На выбранном счёте недостаточно средств этой копилки.");
            }
        }

        UUID operationId = UUID.randomUUID();
        int inserted = jdbc.sql("""
                INSERT INTO savings_operation (id, owner_id, goal_id, account_id, type, amount, operation_date)
                VALUES (:id, :owner, :goal, :account, :type, :amount, :date)
                """).param("id", operationId).param("owner", ownerId).param("goal", goalId)
                .param("account", request.accountId()).param("type", request.type().name()).param("amount", amount)
                .param("date", request.date()).update();
        if (inserted != 1) throw new IllegalStateException("Savings operation was not saved.");
        jdbc.sql("""
                UPDATE savings_request SET operation_id = :operation
                WHERE owner_id = :owner AND request_key = :key
                """).param("operation", operationId).param("owner", ownerId).param("key", key).update();
        return new Operation(operationId, goalId, request.accountId(), request.type(), amount.toPlainString(), request.date());
    }

    List<Operation> history(UUID ownerId, UUID goalId) {
        requireGoal(ownerId, goalId);
        return jdbc.sql("""
                SELECT id, goal_id, account_id, type, amount, operation_date
                FROM savings_operation WHERE owner_id = :owner AND goal_id = :goal
                ORDER BY operation_date DESC, created_at DESC, id DESC
                """).param("owner", ownerId).param("goal", goalId).query((row, index) -> new Operation(
                row.getObject("id", UUID.class), row.getObject("goal_id", UUID.class),
                row.getObject("account_id", UUID.class), OperationType.valueOf(row.getString("type")),
                row.getBigDecimal("amount").toPlainString(), row.getObject("operation_date", LocalDate.class)
        )).list();
    }

    private Goal changeStatus(UUID ownerId, UUID id, GoalStatus expected, GoalStatus next) {
        lockGoal(ownerId, id);
        Goal current = findGoal(ownerId, id);
        if (current.status() == next) return current;
        if (current.status() != expected) throw badRequest("Изменить состояние этой копилки нельзя.");
        updateStatus(ownerId, id, next);
        return findGoal(ownerId, id);
    }

    private void updateStatus(UUID ownerId, UUID id, GoalStatus status) {
        if (jdbc.sql("""
                UPDATE savings_goal SET status = :status, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = :owner AND id = :id
                """).param("status", status.name()).param("owner", ownerId).param("id", id).update() == 0) {
            throw notFound();
        }
    }

    private Goal findGoal(UUID ownerId, UUID id) {
        return jdbc.sql("""
                SELECT g.*, COALESCE(SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END), 0) AS balance,
                    MIN(o.operation_date) AS first_operation_date,
                    COALESCE(SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END), 0) AS net_contributions
                FROM savings_goal g LEFT JOIN savings_operation o ON o.owner_id = g.owner_id AND o.goal_id = g.id
                WHERE g.owner_id = :owner AND g.id = :id GROUP BY g.id
                """).param("owner", ownerId).param("id", id)
                .query((row, index) -> goal(ownerId, row)).optional().orElseThrow(SavingsService::notFound);
    }

    private Goal goal(UUID ownerId, java.sql.ResultSet row) throws java.sql.SQLException {
        BigDecimal target = row.getBigDecimal("target_amount");
        BigDecimal balance = row.getBigDecimal("balance");
        LocalDate today = today();
        LocalDate targetDate = row.getObject("target_date", LocalDate.class);
        LocalDate firstOperationDate = row.getObject("first_operation_date", LocalDate.class);
        BigDecimal net = row.getBigDecimal("net_contributions");
        List<Reserve> reserves = jdbc.sql("""
                SELECT a.id, a.name, SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END) AS amount
                FROM savings_operation o JOIN account a ON a.owner_id = o.owner_id AND a.id = o.account_id
                WHERE o.owner_id = :owner AND o.goal_id = :goal
                GROUP BY a.id, a.name HAVING SUM(CASE WHEN o.type = 'DEPOSIT' THEN o.amount ELSE -o.amount END) <> 0
                ORDER BY a.name, a.id
                """).param("owner", ownerId).param("goal", row.getObject("id", UUID.class))
                .query((reserve, index) -> new Reserve(reserve.getObject("id", UUID.class),
                        reserve.getString("name"), reserve.getBigDecimal("amount").toPlainString())).list();
        return new Goal(row.getObject("id", UUID.class), row.getString("name"), target.toPlainString(),
                Currency.valueOf(row.getString("currency")), targetDate, Priority.valueOf(row.getString("priority")),
                GoalStatus.valueOf(row.getString("status")), balance.toPlainString(),
                SavingsMath.progressPercent(balance, target),
                SavingsMath.monthlyContribution(balance, target, today, targetDate),
                SavingsMath.forecastDate(balance, target, net, firstOperationDate, today), reserves);
    }

    private Operation findOperation(UUID ownerId, UUID key, String fingerprint) {
        var stored = jdbc.sql("""
                SELECT r.fingerprint, o.id, o.goal_id, o.account_id, o.type, o.amount, o.operation_date
                FROM savings_request r LEFT JOIN savings_operation o
                    ON o.owner_id = r.owner_id AND o.id = r.operation_id
                WHERE r.owner_id = :owner AND r.request_key = :key
                """).param("owner", ownerId).param("key", key).query((row, index) -> {
            if (!fingerprint.equals(row.getString("fingerprint"))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Этот ключ уже использован для другой операции.");
            }
            if (row.getObject("id", UUID.class) == null) return null;
            return new Operation(row.getObject("id", UUID.class), row.getObject("goal_id", UUID.class),
                    row.getObject("account_id", UUID.class), OperationType.valueOf(row.getString("type")),
                    row.getBigDecimal("amount").toPlainString(), row.getObject("operation_date", LocalDate.class));
        }).optional();
        return stored.orElse(null);
    }

    private void requireGoal(UUID ownerId, UUID id) {
        boolean exists = jdbc.sql("SELECT EXISTS (SELECT 1 FROM savings_goal WHERE owner_id = :owner AND id = :id)")
                .param("owner", ownerId).param("id", id).query(Boolean.class).single();
        if (!exists) throw notFound();
    }

    private void lockGoal(UUID ownerId, UUID id) {
        jdbc.sql("SELECT id FROM savings_goal WHERE owner_id = :owner AND id = :id FOR UPDATE")
                .param("owner", ownerId).param("id", id).query(UUID.class).optional()
                .orElseThrow(SavingsService::notFound);
    }

    private static BigDecimal positive(String value) {
        BigDecimal amount = new BigDecimal(value);
        if (amount.signum() <= 0) throw badRequest("Сумма должна быть больше нуля.");
        return amount;
    }

    private static LocalDate today() {
        return LocalDate.now(MINSK);
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Копилка или счёт не найдены.");
    }

    private record GoalState(Currency currency, GoalStatus status) {}
    private record AccountState(Currency currency, boolean archived) {}
}
