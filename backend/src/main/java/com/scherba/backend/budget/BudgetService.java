package com.scherba.backend.budget;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.budget.BudgetDtos.*;

@Service
class BudgetService {
    private static final ZoneId MINSK = ZoneId.of("Europe/Minsk");
    private static final BigDecimal WARNING_FRACTION = new BigDecimal("0.80");
    private static final RowMapper<Plan> PLAN = (row, index) -> new Plan(row.getObject("id", UUID.class),
            row.getString("name"), Kind.valueOf(row.getString("kind")), Currency.valueOf(row.getString("currency")),
            row.getObject("starts_on", LocalDate.class), row.getObject("ends_on", LocalDate.class), row.getBigDecimal("amount"));

    private final JdbcClient jdbc;

    BudgetService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Summary> list(UUID owner, YearMonth requestedMonth) {
        LocalDate today = LocalDate.now(MINSK);
        YearMonth month = requestedMonth == null ? YearMonth.from(today) : requestedMonth;
        requireSupportedYear(month.getYear());
        return jdbc.sql("""
                SELECT id, name, kind, currency, starts_on, ends_on, amount
                FROM budget_plan
                WHERE owner_id = :owner AND starts_on <= :month_end AND ends_on >= :month_start
                ORDER BY kind DESC, starts_on, name, id
                """).param("owner", owner).param("month_start", month.atDay(1)).param("month_end", month.atEndOfMonth())
                .query(PLAN).list().stream().map(plan -> summarize(owner, plan, today)).toList();
    }

    @Transactional
    public Summary create(UUID owner, Draft draft) {
        UUID id = UUID.randomUUID();
        validate(draft);
        try {
            jdbc.sql("""
                    INSERT INTO budget_plan (id, owner_id, name, kind, currency, starts_on, ends_on, amount)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(id, owner, draft.name().strip(), draft.kind().name(), draft.currency().name(),
                    draft.from(), draft.to(), new BigDecimal(draft.amount())).update();
        } catch (DuplicateKeyException exception) {
            throw duplicateMonth();
        }
        return saveLimitsAndSummarize(owner, id, draft);
    }

    @Transactional
    public Summary update(UUID owner, UUID id, Draft draft) {
        validate(draft);
        try {
            int updated = jdbc.sql("""
                    UPDATE budget_plan SET name = ?, kind = ?, currency = ?, starts_on = ?, ends_on = ?, amount = ?
                    WHERE id = ? AND owner_id = ?
                    """).params(draft.name().strip(), draft.kind().name(), draft.currency().name(), draft.from(),
                    draft.to(), new BigDecimal(draft.amount()), id, owner).update();
            if (updated == 0) throw notFound();
        } catch (DuplicateKeyException exception) {
            throw duplicateMonth();
        }
        return saveLimitsAndSummarize(owner, id, draft);
    }

    void delete(UUID owner, UUID id) {
        if (jdbc.sql("DELETE FROM budget_plan WHERE id = ? AND owner_id = ?").params(id, owner).update() == 0) {
            throw notFound();
        }
    }

    private Summary saveLimitsAndSummarize(UUID owner, UUID id, Draft draft) {
        if (!draft.limits().isEmpty()) {
            var categories = draft.limits().stream().map(LimitDraft::categoryId).toList();
            List<UUID> available = jdbc.sql("""
                    SELECT c.id FROM category c
                    WHERE c.id IN (:categories) AND c.type = 'EXPENSE' AND (c.owner_id IS NULL OR c.owner_id = :owner)
                        AND (NOT c.archived OR EXISTS (
                            SELECT 1 FROM budget_limit old WHERE old.budget_id = :id AND old.category_id = c.id
                        ))
                    """).param("categories", categories).param("owner", owner).param("id", id).query(UUID.class).list();
            if (available.size() != categories.size()) throw badRequest("Выберите доступные категории расходов.");
        }

        jdbc.sql("DELETE FROM budget_limit WHERE budget_id = ?").param(id).update();
        for (LimitDraft limit : draft.limits()) {
            jdbc.sql("INSERT INTO budget_limit (budget_id, category_id, amount) VALUES (?, ?, ?)")
                    .params(id, limit.categoryId(), new BigDecimal(limit.amount())).update();
        }

        Plan plan = jdbc.sql("SELECT id, name, kind, currency, starts_on, ends_on, amount FROM budget_plan WHERE id = ?")
                .param(id).query(PLAN).single();
        return summarize(owner, plan, LocalDate.now(MINSK));
    }

    private Summary summarize(UUID owner, Plan plan, LocalDate today) {
        var limits = new LinkedHashMap<UUID, LimitUsage>();
        jdbc.sql("""
                SELECT c.id, c.name, bl.amount FROM budget_limit bl JOIN category c ON c.id = bl.category_id
                WHERE bl.budget_id = ? ORDER BY c.name, c.id
                """).param(plan.id()).query((row, index) -> new LimitUsage(row.getObject("id", UUID.class),
                row.getString("name"), row.getBigDecimal("amount"), new Spend())).list()
                .forEach(limit -> limits.put(limit.categoryId(), limit));

        Spend overall = new Spend();
        boolean restrictToLimits = plan.kind() == Kind.CUSTOM && !limits.isEmpty();
        LocalDate until = today.isBefore(plan.to()) ? today : plan.to();
        if (!until.isBefore(plan.from())) {
            for (Expense expense : expenses(owner, plan, until)) {
                LimitUsage direct = limits.get(expense.categoryId());
                LimitUsage parent = limits.get(expense.parentCategoryId());
                if (direct != null) direct.spend().add(expense, plan.currency());
                if (parent != null) parent.spend().add(expense, plan.currency());
                if (!restrictToLimits || direct != null || parent != null) overall.add(expense, plan.currency());
            }
        }

        BigDecimal remaining = overall.remaining(plan.amount());
        LocalDate from = today.isAfter(plan.from()) ? today : plan.from();
        long remainingDays = ChronoUnit.DAYS.between(from, plan.to()) + 1;
        BigDecimal daily = remaining == null || remainingDays <= 0 ? null
                : remaining.max(BigDecimal.ZERO).divide(BigDecimal.valueOf(remainingDays), 2, RoundingMode.DOWN);
        return new Summary(plan.id(), plan.name(), plan.kind(), plan.currency(), plan.from(), plan.to(),
                money(plan.amount()), money(overall.amount()), money(remaining), money(daily),
                overall.status(plan.amount()), List.copyOf(overall.missing), limits.values().stream().map(LimitUsage::result).toList());
    }

    private List<Expense> expenses(UUID owner, Plan plan, LocalDate until) {
        return jdbc.sql("""
                WITH expenses AS (
                    SELECT t.category_id, c.parent_id, a.currency, t.transaction_date, SUM(t.amount) AS amount
                    FROM account_transaction t
                    JOIN account a ON a.owner_id = t.owner_id AND a.id = t.account_id
                    JOIN category c ON c.id = t.category_id
                    WHERE t.owner_id = :owner AND t.type = 'EXPENSE' AND t.transaction_date BETWEEN :start AND :until
                    GROUP BY t.category_id, c.parent_id, a.currency, t.transaction_date
                ), rates AS (
                    SELECT currency, rate_date, rate, FALSE AS manual FROM official_exchange_rate WHERE rate_date <= :until
                    UNION ALL
                    SELECT currency, rate_date, rate, TRUE AS manual FROM manual_exchange_rate
                    WHERE owner_id = :owner AND rate_date <= :until
                )
                SELECT e.category_id, e.parent_id, e.currency, e.amount, fx.source_rate, fx.target_rate
                FROM expenses e
                LEFT JOIN LATERAL (
                    SELECT max(r.rate) FILTER (WHERE r.currency = e.currency) AS source_rate,
                        max(r.rate) FILTER (WHERE r.currency = :currency) AS target_rate
                    FROM (
                        SELECT DISTINCT ON (currency) currency, rate FROM rates
                        WHERE currency IN (e.currency, :currency) AND rate_date <= e.transaction_date
                        ORDER BY currency, rate_date DESC, manual DESC
                    ) r
                ) fx ON e.currency <> :currency
                """).param("owner", owner).param("start", plan.from()).param("until", until)
                .param("currency", plan.currency().name()).query((row, index) -> new Expense(
                        row.getObject("category_id", UUID.class), row.getObject("parent_id", UUID.class),
                        Currency.valueOf(row.getString("currency")), row.getBigDecimal("amount"),
                        row.getBigDecimal("source_rate"), row.getBigDecimal("target_rate"))).list();
    }

    private static void validate(Draft draft) {
        requireSupportedYear(draft.from().getYear());
        requireSupportedYear(draft.to().getYear());
        YearMonth month = YearMonth.from(draft.from());
        if (draft.from().isAfter(draft.to()) || (draft.kind() == Kind.MONTHLY
                && (!draft.from().equals(month.atDay(1)) || !draft.to().equals(month.atEndOfMonth())))) {
            throw badRequest("Выберите период бюджета. Общий месячный бюджет должен охватывать весь календарный месяц.");
        }
        requirePositive(draft.amount());
        var categories = new HashSet<UUID>();
        for (LimitDraft limit : draft.limits()) {
            requirePositive(limit.amount());
            if (!categories.add(limit.categoryId())) throw badRequest("Для категории можно указать только один лимит.");
        }
    }

    private static void requireSupportedYear(int year) {
        if (year < 1 || year > 9999) throw badRequest("Укажите дату с четырёхзначным положительным годом.");
    }

    private static void requirePositive(String value) {
        if (new BigDecimal(value).signum() <= 0) throw badRequest("Сумма бюджета и лимита должна быть больше нуля.");
    }

    private static String money(BigDecimal amount) {
        return amount == null ? null : amount.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException duplicateMonth() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Общий бюджет на этот месяц уже есть.");
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Бюджет не найден.");
    }

    private record Plan(UUID id, String name, Kind kind, Currency currency, LocalDate from, LocalDate to, BigDecimal amount) {}

    private record Expense(UUID categoryId, UUID parentCategoryId, Currency currency, BigDecimal amount,
                           BigDecimal sourceRate, BigDecimal targetRate) {}

    private record LimitUsage(UUID categoryId, String categoryName, BigDecimal amount, Spend spend) {
        Limit result() {
            return new Limit(categoryId, categoryName, money(amount), money(spend.amount()), money(spend.remaining(amount)),
                    spend.status(amount), List.copyOf(spend.missing));
        }
    }

    private static final class Spend {
        private final EnumSet<Currency> missing = EnumSet.noneOf(Currency.class);
        private BigDecimal total = BigDecimal.ZERO;

        void add(Expense expense, Currency target) {
            Currency source = expense.currency();
            if (source == target) {
                total = total.add(expense.amount());
                return;
            }
            BigDecimal sourceRate = source == Currency.BYN ? BigDecimal.ONE : expense.sourceRate();
            BigDecimal targetRate = target == Currency.BYN ? BigDecimal.ONE : expense.targetRate();
            if (sourceRate == null) missing.add(source);
            if (targetRate == null) missing.add(target);
            if (sourceRate != null && targetRate != null) {
                total = total.add(expense.amount().multiply(sourceRate).divide(targetRate, 24, RoundingMode.HALF_UP));
            }
        }

        BigDecimal amount() {
            return missing.isEmpty() ? total.setScale(2, RoundingMode.HALF_UP) : null;
        }

        BigDecimal remaining(BigDecimal budget) {
            BigDecimal spent = amount();
            return spent == null ? null : budget.subtract(spent);
        }

        Status status(BigDecimal budget) {
            BigDecimal spent = amount();
            if (spent == null) return Status.UNAVAILABLE;
            if (spent.compareTo(budget) >= 0) return Status.EXCEEDED;
            return spent.compareTo(budget.multiply(WARNING_FRACTION)) >= 0 ? Status.WARNING : Status.OK;
        }
    }
}
