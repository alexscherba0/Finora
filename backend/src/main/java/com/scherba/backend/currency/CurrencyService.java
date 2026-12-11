package com.scherba.backend.currency;

import org.springframework.http.HttpStatus;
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
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.scherba.backend.currency.CurrencyDtos.*;

@Service
class CurrencyService {
    private static final ZoneId MINSK = ZoneId.of("Europe/Minsk");
    private static final LocalDate FIRST_BYN_DATE = LocalDate.of(2016, 7, 1);

    private final JdbcClient jdbc;

    CurrencyService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    List<Currency> currencies() {
        return jdbc.sql("SELECT code, name FROM currency ORDER BY code <> 'BYN', code")
                .query((row, index) -> new Currency(Code.valueOf(row.getString("code")), row.getString("name")))
                .list();
    }

    Settings settings(UUID owner) {
        String base = jdbc.sql("SELECT base_currency FROM currency_setting WHERE owner_id = :owner")
                .param("owner", owner).query(String.class).optional().orElse(Code.BYN.name());
        return new Settings(Code.valueOf(base));
    }

    Settings updateSettings(UUID owner, Settings settings) {
        jdbc.sql("""
                INSERT INTO currency_setting (owner_id, base_currency) VALUES (:owner, :base)
                ON CONFLICT (owner_id) DO UPDATE
                SET base_currency = EXCLUDED.base_currency, updated_at = CURRENT_TIMESTAMP
                """).param("owner", owner).param("base", settings.baseCurrency().name()).update();
        return settings;
    }

    List<Rate> rates(UUID owner, Code currency, LocalDate from, LocalDate to) {
        LocalDate end = to == null ? today() : to;
        validateDate(end);
        LocalDate start = from == null ? end.minusDays(29) : from;
        if (from == null && start.isBefore(FIRST_BYN_DATE)) {
            start = FIRST_BYN_DATE;
        }
        validateDate(start);
        if (start.isAfter(end) || end.isAfter(start.plusDays(365))) {
            throw badRequest("Выберите диапазон курсов не больше года.");
        }
        String currencyFilter = currency == null ? "" : " WHERE currency = :currency";
        var query = jdbc.sql("""
                SELECT currency, rate_date, rate, source FROM (
                    SELECT currency, rate_date, rate, 'NBRB' AS source FROM official_exchange_rate
                    WHERE rate_date BETWEEN :start AND :end
                    UNION ALL
                    SELECT currency, rate_date, rate, 'MANUAL' AS source FROM manual_exchange_rate
                    WHERE owner_id = :owner AND rate_date BETWEEN :start AND :end
                ) rates
                """ + currencyFilter + " ORDER BY rate_date DESC, currency, source")
                .param("start", start).param("end", end).param("owner", owner);
        if (currency != null) {
            query.param("currency", currency.name());
        }
        return query.query((row, index) -> new Rate(
                Code.valueOf(row.getString("currency")), row.getObject("rate_date", LocalDate.class),
                decimal(row.getBigDecimal("rate")), Source.valueOf(row.getString("source"))
        )).list();
    }

    Rate setManualRate(UUID owner, ManualRate request) {
        validateDate(request.date());
        if (request.currency() == Code.BYN) {
            throw badRequest("Курс белорусского рубля к BYN равен 1.");
        }
        BigDecimal rate = new BigDecimal(request.rate());
        if (rate.signum() <= 0) {
            throw badRequest("Курс должен быть больше нуля.");
        }
        jdbc.sql("""
                INSERT INTO manual_exchange_rate (owner_id, currency, rate_date, rate)
                VALUES (:owner, :currency, :date, :rate)
                ON CONFLICT (owner_id, currency, rate_date) DO UPDATE
                SET rate = EXCLUDED.rate, updated_at = CURRENT_TIMESTAMP
                """).param("owner", owner).param("currency", request.currency().name())
                .param("date", request.date()).param("rate", rate).update();
        return new Rate(request.currency(), request.date(), decimal(rate), Source.MANUAL);
    }

    @Transactional
    public List<Rate> storeOfficialRates(List<Rate> rates) {
        for (Rate rate : rates) {
            jdbc.sql("""
                    INSERT INTO official_exchange_rate (currency, rate_date, rate) VALUES (:currency, :date, :rate)
                    ON CONFLICT (currency, rate_date) DO UPDATE
                    SET rate = EXCLUDED.rate, updated_at = CURRENT_TIMESTAMP
                    WHERE official_exchange_rate.rate <> EXCLUDED.rate
                    """).param("currency", rate.currency().name()).param("date", rate.date())
                    .param("rate", new BigDecimal(rate.rate())).update();
        }
        return rates;
    }

    boolean hasOfficialRates(LocalDate date) {
        int stored = jdbc.sql("SELECT count(*) FROM official_exchange_rate WHERE rate_date = :date")
                .param("date", date).query(Integer.class).single();
        return stored == Code.values().length - 1;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Capital capital(UUID owner) {
        LocalDate date = today();
        Code base = settings(owner).baseCurrency();
        List<Position> positions = jdbc.sql("""
                SELECT currency, SUM(balance) AS balance FROM account_balance
                WHERE owner_id = :owner GROUP BY currency HAVING SUM(balance) <> 0
                """).param("owner", owner).query((row, index) -> new Position(
                Code.valueOf(row.getString("currency")), row.getBigDecimal("balance")
        )).list();
        List<Position> availablePositions = jdbc.sql("""
                SELECT currency, SUM(balance) AS balance FROM (
                    SELECT a.currency, a.balance - COALESCE(r.reserved, 0) AS balance
                    FROM account_balance a
                    LEFT JOIN (
                        SELECT owner_id, account_id,
                            SUM(CASE WHEN type = 'DEPOSIT' THEN amount ELSE -amount END) AS reserved
                        FROM savings_operation GROUP BY owner_id, account_id
                    ) r ON r.owner_id = a.owner_id AND r.account_id = a.id
                    WHERE a.owner_id = :owner AND NOT a.excluded_from_available
                ) available GROUP BY currency HAVING SUM(balance) <> 0
                """).param("owner", owner).query((row, index) -> new Position(
                Code.valueOf(row.getString("currency")), row.getBigDecimal("balance")
        )).list();

        var exchange = conversionRates(owner, date);
        Converted total = convert(positions, base, exchange);
        Converted available = convert(availablePositions, base, exchange);
        return new Capital(base, total.missing().isEmpty() ? total.known().toPlainString() : null,
                total.known().toPlainString(), total.missing(),
                available.missing().isEmpty() ? available.known().toPlainString() : null,
                available.known().toPlainString(), available.missing(), date);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Analytics analytics(UUID owner, LocalDate from, LocalDate to) {
        LocalDate date = today();
        LocalDate end = to == null ? date : to;
        LocalDate start = from == null ? YearMonth.from(end).minusMonths(5).atDay(1) : from;
        if (start.isAfter(end) || end.isAfter(start.plusDays(365)) || end.isAfter(date)) {
            throw badRequest("Выберите корректный период не больше года и не позднее сегодняшнего дня.");
        }

        Code base = settings(owner).baseCurrency();
        EnumMap<Code, BigDecimal> exchange = conversionRates(owner, date);
        Map<Code, BigDecimal> income = transactionTotals(owner, "INCOME", start, end);
        Map<Code, BigDecimal> expense = transactionTotals(owner, "EXPENSE", start, end);
        ConvertedAmount incomeAmount = convertAmounts(income, base, exchange);
        ConvertedAmount expenseAmount = convertAmounts(expense, base, exchange);

        Map<UUID, CategoryTotals> categories = new HashMap<>();
        jdbc.sql("""
                SELECT e.category_id, e.category_name, a.currency, SUM(e.amount) AS amount
                FROM ledger_entry e JOIN account a ON a.owner_id = e.owner_id AND a.id = e.account_id
                WHERE e.owner_id = :owner AND e.type = 'EXPENSE'
                    AND e.transaction_date BETWEEN :start AND :end
                GROUP BY e.category_id, e.category_name, a.currency
                ORDER BY e.category_name, e.category_id
                """).param("owner", owner).param("start", start).param("end", end)
                .query((row, index) -> {
                    UUID categoryId = row.getObject("category_id", UUID.class);
                    CategoryTotals totals = categories.computeIfAbsent(categoryId,
                            ignored -> new CategoryTotals(rowString(row, "category_name")));
                    totals.values().put(Code.valueOf(rowString(row, "currency")), rowAmount(row, "amount"));
                    return categoryId;
                }).list();
        List<CategoryAmount> categoryAmounts = categories.entrySet().stream()
                .map(entry -> new CategoryAmount(entry.getKey(), entry.getValue().name(),
                        convertAmounts(entry.getValue().values(), base, exchange)))
                .sorted((left, right) -> new BigDecimal(right.amount().knownTotal())
                        .compareTo(new BigDecimal(left.amount().knownTotal())))
                .toList();

        Map<YearMonth, MonthlyTotals> monthlyTotals = new HashMap<>();
        jdbc.sql("""
                SELECT date_trunc('month', e.transaction_date)::date AS month, e.type, a.currency,
                    SUM(e.amount) AS amount
                FROM ledger_entry e JOIN account a ON a.owner_id = e.owner_id AND a.id = e.account_id
                WHERE e.owner_id = :owner AND e.type IN ('INCOME', 'EXPENSE')
                    AND e.transaction_date BETWEEN :start AND :end
                GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
                """).param("owner", owner).param("start", start).param("end", end)
                .query((row, index) -> {
                    YearMonth month = YearMonth.from(row.getObject("month", LocalDate.class));
                    MonthlyTotals totals = monthlyTotals.computeIfAbsent(month, ignored -> new MonthlyTotals());
                    Map<Code, BigDecimal> target = "INCOME".equals(rowString(row, "type"))
                            ? totals.income() : totals.expense();
                    target.put(Code.valueOf(rowString(row, "currency")), rowAmount(row, "amount"));
                    return month;
                }).list();
        List<MonthAmount> months = new ArrayList<>();
        for (YearMonth month = YearMonth.from(start); !month.isAfter(YearMonth.from(end)); month = month.plusMonths(1)) {
            MonthlyTotals totals = monthlyTotals.getOrDefault(month, new MonthlyTotals());
            months.add(new MonthAmount(month.atDay(1), convertAmounts(totals.income(), base, exchange),
                    convertAmounts(totals.expense(), base, exchange)));
        }

        List<AccountAmount> accounts = jdbc.sql("""
                SELECT id, name, currency, balance, archived FROM account_balance
                WHERE owner_id = :owner ORDER BY archived, name, id
                """).param("owner", owner).query((row, index) -> {
            Code currency = Code.valueOf(rowString(row, "currency"));
            BigDecimal balance = rowAmount(row, "balance");
            return new AccountAmount(row.getObject("id", UUID.class), rowString(row, "name"), currency,
                    balance.toPlainString(), row.getBoolean("archived"), convertAmounts(Map.of(currency, balance), base, exchange));
        }).list();
        List<CurrencyAmount> currencies = jdbc.sql("""
                SELECT currency, SUM(balance) AS balance FROM account_balance
                WHERE owner_id = :owner GROUP BY currency HAVING SUM(balance) <> 0 ORDER BY currency
                """).param("owner", owner).query((row, index) -> {
            Code currency = Code.valueOf(rowString(row, "currency"));
            BigDecimal balance = rowAmount(row, "balance");
            return new CurrencyAmount(currency, balance.toPlainString(),
                    convertAmounts(Map.of(currency, balance), base, exchange));
        }).list();

        return new Analytics(base, start, end, incomeAmount, expenseAmount, categoryAmounts, months, accounts, currencies);
    }

    private Map<Code, BigDecimal> transactionTotals(UUID owner, String type, LocalDate from, LocalDate to) {
        var totals = new EnumMap<Code, BigDecimal>(Code.class);
        jdbc.sql("""
                SELECT a.currency, SUM(e.amount) AS amount
                FROM ledger_entry e JOIN account a ON a.owner_id = e.owner_id AND a.id = e.account_id
                WHERE e.owner_id = :owner AND e.type = :type
                    AND e.transaction_date BETWEEN :from AND :to
                GROUP BY a.currency
                """).param("owner", owner).param("type", type).param("from", from).param("to", to)
                .query((row, index) -> {
                    totals.put(Code.valueOf(rowString(row, "currency")), rowAmount(row, "amount"));
                    return 1;
                }).list();
        return totals;
    }

    private ConvertedAmount convertAmounts(Map<Code, BigDecimal> amounts, Code base,
                                           EnumMap<Code, BigDecimal> exchange) {
        EnumSet<Code> missing = EnumSet.noneOf(Code.class);
        BigDecimal baseRate = exchange.get(base);
        BigDecimal total = BigDecimal.ZERO;
        for (var amount : amounts.entrySet()) {
            if (amount.getKey() == base) {
                total = total.add(amount.getValue());
                continue;
            }
            BigDecimal rate = exchange.get(amount.getKey());
            if (baseRate == null) missing.add(base);
            if (rate == null) missing.add(amount.getKey());
            else if (baseRate != null) total = total.add(amount.getValue().multiply(rate).divide(baseRate, 16, RoundingMode.HALF_UP));
        }
        String known = total.setScale(2, RoundingMode.HALF_UP).toPlainString();
        List<Code> missingCurrencies = List.copyOf(missing);
        return new ConvertedAmount(missingCurrencies.isEmpty() ? known : null, known, missingCurrencies);
    }

    private static String rowString(java.sql.ResultSet row, String name) {
        try {
            return row.getString(name);
        } catch (java.sql.SQLException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static BigDecimal rowAmount(java.sql.ResultSet row, String column) {
        try {
            return row.getBigDecimal(column);
        } catch (java.sql.SQLException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private Converted convert(List<Position> positions, Code base, EnumMap<Code, BigDecimal> exchange) {
        var amounts = new EnumMap<Code, BigDecimal>(Code.class);
        positions.forEach(position -> amounts.merge(position.currency(), position.balance(), BigDecimal::add));
        ConvertedAmount converted = convertAmounts(amounts, base, exchange);
        return new Converted(new BigDecimal(converted.knownTotal()), converted.missingCurrencies());
    }

    private EnumMap<Code, BigDecimal> conversionRates(UUID owner, LocalDate date) {
        var rates = new EnumMap<Code, BigDecimal>(Code.class);
        rates.put(Code.BYN, BigDecimal.ONE);
        jdbc.sql("""
                SELECT DISTINCT ON (currency) currency, rate
                FROM (
                    SELECT currency, rate_date, rate, 0 AS precedence FROM official_exchange_rate
                    WHERE rate_date <= :date
                    UNION ALL
                    SELECT currency, rate_date, rate, 1 AS precedence FROM manual_exchange_rate
                    WHERE owner_id = :owner AND rate_date <= :date
                ) rates
                ORDER BY currency, rate_date DESC, precedence DESC
                """).param("date", date).param("owner", owner).query((row, index) -> new Conversion(
                Code.valueOf(row.getString("currency")), row.getBigDecimal("rate")
        )).list().forEach(conversion -> rates.put(conversion.currency(), conversion.rate()));
        return rates;
    }

    static void validateDate(LocalDate date) {
        if (date.isBefore(FIRST_BYN_DATE) || date.isAfter(today())) {
            throw badRequest("Укажите дату с 1 июля 2016 года по сегодняшний день.");
        }
    }

    static LocalDate today() {
        return LocalDate.now(MINSK);
    }

    static String decimal(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString();
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private record Position(Code currency, BigDecimal balance) {}
    private record Conversion(Code currency, BigDecimal rate) {}
    private record Converted(BigDecimal known, List<Code> missing) {}
    private record CategoryTotals(String name, EnumMap<Code, BigDecimal> values) {
        private CategoryTotals(String name) {
            this(name, new EnumMap<>(Code.class));
        }
    }
    private record MonthlyTotals(EnumMap<Code, BigDecimal> income, EnumMap<Code, BigDecimal> expense) {
        private MonthlyTotals() {
            this(new EnumMap<>(Code.class), new EnumMap<>(Code.class));
        }
    }
}
