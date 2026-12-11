package com.scherba.backend.recurring;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.recurring.RecurringPaymentDtos.*;

@Service
class RecurringPaymentService {
    private static final ZoneId MINSK = ZoneId.of("Europe/Minsk");
    private static final LocalDate MIN_DATE = LocalDate.of(2000, 1, 1);
    private static final BigDecimal MONTHS_PER_YEAR = BigDecimal.valueOf(12);
    private static final String PAYMENT_SELECT = """
            SELECT p.*, a.currency FROM recurring_payment p
            JOIN account a ON a.owner_id = p.owner_id AND a.id = p.account_id
            """;
    private static final String OCCURRENCE_SELECT = """
            SELECT o.*, a.currency FROM recurring_payment_occurrence o
            JOIN account a ON a.owner_id = o.owner_id AND a.id = o.account_id
            """;

    private static final RowMapper<Template> TEMPLATE = (row, index) -> {
        var frequency = Recurrence.valueOf(row.getString("frequency"));
        var amount = row.getBigDecimal("amount");
        var annual = amount.multiply(BigDecimal.valueOf(frequency.paymentsPerYear()));
        var monthly = annual.divide(MONTHS_PER_YEAR, 2, RoundingMode.HALF_UP);
        var payment = new Payment(row.getObject("id", UUID.class), row.getString("name"),
                Kind.valueOf(row.getString("kind")), row.getObject("account_id", UUID.class),
                row.getObject("category_id", UUID.class), amount.toPlainString(), frequency,
                row.getObject("start_date", LocalDate.class), row.getString("currency"), row.getBoolean("archived"),
                monthly.toPlainString(), annual.toPlainString());
        return new Template(payment, row.getObject("owner_id", UUID.class),
                row.getObject("materialized_through", LocalDate.class));
    };
    private static final RowMapper<Occurrence> OCCURRENCE = (row, index) -> new Occurrence(
            row.getObject("id", UUID.class), row.getObject("recurring_payment_id", UUID.class),
            row.getString("name"), Kind.valueOf(row.getString("kind")), row.getObject("account_id", UUID.class),
            row.getObject("category_id", UUID.class), row.getBigDecimal("amount").toPlainString(), row.getString("currency"),
            row.getObject("due_date", LocalDate.class), Status.valueOf(row.getString("status")),
            row.getObject("paid_date", LocalDate.class), row.getObject("transaction_id", UUID.class));

    private final JdbcClient jdbc;
    private final JdbcTemplate batches;

    RecurringPaymentService(JdbcClient jdbc, JdbcTemplate batches) {
        this.jdbc = jdbc;
        this.batches = batches;
    }

    List<Payment> payments(UUID ownerId) {
        return jdbc.sql(PAYMENT_SELECT + " WHERE p.owner_id = ? ORDER BY p.archived, p.start_date, p.id")
                .param(ownerId).query(TEMPLATE).list().stream().map(Template::payment).toList();
    }

    @Transactional
    public Payment create(UUID ownerId, Draft draft) {
        var amount = validateDraft(ownerId, draft);
        var id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO recurring_payment (id, owner_id, name, kind, account_id, category_id, amount, frequency, start_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, ownerId, draft.name().strip(), draft.kind().name(), draft.accountId(), draft.categoryId(),
                        amount, draft.frequency().name(), draft.startDate()).update();
        var template = lockedTemplate(ownerId, id);
        materialize(template, today());
        return template.payment();
    }

    @Transactional
    public Payment update(UUID ownerId, UUID id, Draft draft) {
        var original = lockedTemplate(ownerId, id);
        if (original.payment().archived()) {
            throw badRequest("Архивный платёж нельзя изменить.");
        }
        var amount = validateDraft(ownerId, draft);
        var today = today();
        var yesterday = today.minusDays(1);
        materialize(original, yesterday);
        cancelPlanned(ownerId, id, today);
        jdbc.sql("""
                UPDATE recurring_payment SET name = ?, kind = ?, account_id = ?, category_id = ?, amount = ?,
                    frequency = ?, start_date = ?, materialized_through = ?, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND id = ?
                """).params(draft.name().strip(), draft.kind().name(), draft.accountId(), draft.categoryId(), amount,
                        draft.frequency().name(), draft.startDate(), yesterday, ownerId, id).update();
        var updated = lockedTemplate(ownerId, id);
        materialize(updated, today);
        return updated.payment();
    }

    @Transactional
    public void archive(UUID ownerId, UUID id) {
        var template = lockedTemplate(ownerId, id);
        if (template.payment().archived()) {
            return;
        }
        var today = today();
        materialize(template, today);
        cancelPlanned(ownerId, id, today.plusDays(1));
        jdbc.sql("""
                UPDATE recurring_payment SET archived = TRUE, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND id = ?
                """).params(ownerId, id).update();
    }

    @Transactional
    public List<Occurrence> calendar(UUID ownerId, LocalDate from, LocalDate to) {
        var today = today();
        var start = from != null ? from : (to != null ? to : today).withDayOfMonth(1);
        var end = to != null ? to : start.withDayOfMonth(1).plusMonths(1).minusDays(1);
        var lastCalendarDay = YearMonth.from(today.plusYears(10)).atEndOfMonth();
        validateDate(start, lastCalendarDay);
        validateDate(end, lastCalendarDay);
        if (end.isBefore(start) || end.isAfter(start.plusDays(365))) {
            throw badRequest("Укажите период календаря не больше 366 дней.");
        }
        materializeDue(ownerId, end.isBefore(today) ? today : end);
        return jdbc.sql(OCCURRENCE_SELECT + """
                WHERE o.owner_id = ? AND o.due_date BETWEEN ? AND ?
                ORDER BY o.due_date, lower(o.name), o.id
                """).params(ownerId, start, end).query(OCCURRENCE).list();
    }

    @Transactional
    public void planDuePayments() {
        materializeDue(null, today());
    }

    @Transactional
    public Occurrence confirm(UUID ownerId, UUID id, LocalDate paidDate) {
        var occurrence = occurrence(ownerId, id, true);
        if (occurrence.status() == Status.PAID) {
            return occurrence;
        }
        if (occurrence.status() == Status.CANCELED) {
            throw badRequest("Отменённый платёж нельзя подтвердить.");
        }
        validateDate(paidDate, today());
        requirePostingDetails(ownerId, occurrence.accountId(), occurrence.categoryId(), paidDate);

        var transactionId = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO account_transaction (id, owner_id, account_id, category_id, type, amount, transaction_date, note)
                VALUES (?, ?, ?, ?, 'EXPENSE', ?, ?, ?)
                """).params(transactionId, ownerId, occurrence.accountId(), occurrence.categoryId(),
                        new BigDecimal(occurrence.amount()), paidDate, occurrence.name()).update();
        jdbc.sql("""
                UPDATE recurring_payment_occurrence SET status = 'PAID', paid_date = ?, transaction_id = ?,
                    updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND id = ?
                """).params(paidDate, transactionId, ownerId, id).update();
        return occurrence(ownerId, id, false);
    }

    private void materializeDue(UUID ownerId, LocalDate through) {
        String ownerFilter = ownerId == null ? "" : " AND p.owner_id = :owner";
        var selection = jdbc.sql(PAYMENT_SELECT + """
                WHERE NOT p.archived AND p.start_date <= :through
                AND (p.materialized_through IS NULL OR p.materialized_through < :through)
                """ + ownerFilter + " ORDER BY p.id FOR UPDATE OF p").param("through", through);
        if (ownerId != null) {
            selection.param("owner", ownerId);
        }
        for (var template : selection.query(TEMPLATE).list()) {
            materialize(template, through);
        }
    }

    private void materialize(Template template, LocalDate through) {
        var payment = template.payment();
        var anchor = payment.startDate();
        var previous = template.materializedThrough();
        if (anchor.isAfter(through) || (previous != null && !through.isAfter(previous))) {
            return;
        }
        long index = previous == null ? 0 : payment.frequency().firstOnOrAfter(anchor, previous.plusDays(1));
        var amount = new BigDecimal(payment.amount());
        var rows = new ArrayList<Object[]>();
        for (LocalDate due = payment.frequency().date(anchor, index); !due.isAfter(through);
             due = payment.frequency().date(anchor, ++index)) {
            rows.add(new Object[]{UUID.randomUUID(), template.ownerId(), payment.id(), payment.name(), payment.kind().name(),
                    payment.accountId(), payment.categoryId(), amount, due});
        }
        if (!rows.isEmpty()) {
            batches.batchUpdate("""
                    INSERT INTO recurring_payment_occurrence (id, owner_id, recurring_payment_id, name, kind,
                        account_id, category_id, amount, due_date)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (recurring_payment_id, due_date) DO UPDATE
                    SET id = EXCLUDED.id, name = EXCLUDED.name, kind = EXCLUDED.kind, account_id = EXCLUDED.account_id,
                        category_id = EXCLUDED.category_id, amount = EXCLUDED.amount, status = 'PLANNED',
                        updated_at = CURRENT_TIMESTAMP
                    WHERE recurring_payment_occurrence.status = 'CANCELED'
                    """, rows);
        }
        jdbc.sql("UPDATE recurring_payment SET materialized_through = ? WHERE owner_id = ? AND id = ?")
                .params(through, template.ownerId(), payment.id()).update();
    }

    private void cancelPlanned(UUID ownerId, UUID id, LocalDate from) {
        jdbc.sql("""
                UPDATE recurring_payment_occurrence SET status = 'CANCELED', updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND recurring_payment_id = ? AND due_date >= ? AND status = 'PLANNED'
                """).params(ownerId, id, from).update();
    }

    private Template lockedTemplate(UUID ownerId, UUID id) {
        return jdbc.sql(PAYMENT_SELECT + " WHERE p.owner_id = ? AND p.id = ? FOR UPDATE OF p")
                .params(ownerId, id).query(TEMPLATE).optional().orElseThrow(RecurringPaymentService::notFound);
    }

    private Occurrence occurrence(UUID ownerId, UUID id, boolean lock) {
        return jdbc.sql(OCCURRENCE_SELECT + " WHERE o.owner_id = ? AND o.id = ?" + (lock ? " FOR UPDATE OF o" : ""))
                .params(ownerId, id).query(OCCURRENCE).optional().orElseThrow(RecurringPaymentService::notFound);
    }

    private BigDecimal validateDraft(UUID ownerId, Draft draft) {
        validateDate(draft.startDate(), today().plusYears(10));
        var amount = new BigDecimal(draft.amount());
        if (amount.signum() <= 0) {
            throw badRequest("Сумма платежа должна быть больше нуля.");
        }
        requirePostingDetails(ownerId, draft.accountId(), draft.categoryId(), null);
        return amount;
    }

    private void requirePostingDetails(UUID ownerId, UUID accountId, UUID categoryId, LocalDate paidDate) {
        boolean allowed = jdbc.sql("""
                SELECT NOT archived OR COALESCE(CAST(? AS date) <= (updated_at AT TIME ZONE 'Europe/Minsk')::date, FALSE)
                FROM account WHERE owner_id = ? AND id = ? FOR SHARE
                """).params(paidDate, ownerId, accountId).query(Boolean.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Счёт не найден."));
        if (!allowed) {
            throw badRequest("Выберите активный счёт.");
        }
        boolean categoryExists = jdbc.sql("""
                SELECT id FROM category WHERE id = ? AND (owner_id IS NULL OR owner_id = ?)
                AND type = 'EXPENSE'
                AND (NOT archived OR CAST(? AS date) <= (updated_at AT TIME ZONE 'Europe/Minsk')::date)
                FOR SHARE
                """).params(categoryId, ownerId, paidDate).query(UUID.class).optional().isPresent();
        if (!categoryExists) {
            throw badRequest("Выберите активную категорию расходов.");
        }
    }

    private static void validateDate(LocalDate date, LocalDate maximum) {
        if (date.isBefore(MIN_DATE) || date.isAfter(maximum)) {
            throw badRequest("Дата должна быть в диапазоне с " + MIN_DATE + " по " + maximum + ".");
        }
    }

    private static LocalDate today() {
        return LocalDate.now(MINSK);
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Регулярный платёж не найден.");
    }

    private record Template(Payment payment, UUID ownerId, LocalDate materializedThrough) {}
}
