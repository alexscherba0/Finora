package com.scherba.backend.accounting;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import static com.scherba.backend.accounting.AccountingDtos.*;

@Service
class LedgerCatalog {
    private static final RowMapper<Account> ACCOUNT = (row, index) -> new Account(
            row.getObject("id", UUID.class), row.getString("name"), Currency.valueOf(row.getString("currency")),
            row.getBigDecimal("initial_balance").toPlainString(), row.getBigDecimal("balance").toPlainString(),
            row.getBoolean("archived"), row.getBoolean("excluded_from_available"));

    private static final RowMapper<Category> CATEGORY = (row, index) -> new Category(
            row.getObject("id", UUID.class), row.getString("name"), TransactionType.valueOf(row.getString("type")),
            row.getObject("parent_id", UUID.class), row.getObject("owner_id", UUID.class) != null, row.getBoolean("archived"));

    private final JdbcClient jdbc;

    LedgerCatalog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    List<Account> accounts(UUID ownerId) {
        return jdbc.sql("SELECT * FROM account_balance WHERE owner_id = ? ORDER BY archived, created_at, id")
                .param(ownerId).query(ACCOUNT).list();
    }

    Account createAccount(UUID ownerId, CreateAccount request) {
        return jdbc.sql("""
                INSERT INTO account (id, owner_id, name, currency, initial_balance)
                VALUES (?, ?, ?, ?, ?) RETURNING id, name, currency, initial_balance, initial_balance AS balance,
                    archived, excluded_from_available
                """).params(UUID.randomUUID(), ownerId, request.name().strip(), request.currency().name(),
                        new BigDecimal(request.initialBalance())).query(ACCOUNT).single();
    }

    @Transactional
    public Account updateAccount(UUID ownerId, UUID id, UpdateAccount request) {
        int updated = jdbc.sql("""
                UPDATE account SET name = ?, initial_balance = ?, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND id = ?
                """).params(request.name().strip(), new BigDecimal(request.initialBalance()), ownerId, id).update();
        if (updated == 0) {
            throw accountNotFound();
        }
        return jdbc.sql("SELECT * FROM account_balance WHERE owner_id = ? AND id = ?")
                .params(ownerId, id).query(ACCOUNT).single();
    }

    void archiveAccount(UUID ownerId, UUID id) {
        int updated = jdbc.sql("""
                UPDATE account SET archived = TRUE, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND id = ?
                """).params(ownerId, id).update();
        if (updated == 0) {
            throw accountNotFound();
        }
    }

    Account setAccountAvailability(UUID ownerId, UUID id, AccountAvailability request) {
        int updated = jdbc.sql("""
                UPDATE account SET excluded_from_available = ?, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND id = ?
                """).params(request.excludedFromAvailable(), ownerId, id).update();
        if (updated == 0) {
            throw accountNotFound();
        }
        return jdbc.sql("SELECT * FROM account_balance WHERE owner_id = ? AND id = ?")
                .params(ownerId, id).query(ACCOUNT).single();
    }

    void requireAccount(UUID ownerId, UUID id) {
        if (!jdbc.sql("SELECT EXISTS (SELECT 1 FROM account WHERE owner_id = ? AND id = ?)")
                .params(ownerId, id).query(Boolean.class).single()) {
            throw accountNotFound();
        }
    }

    List<AccountState> lockAccounts(UUID ownerId, List<UUID> ids) {
        var accounts = jdbc.sql("""
                SELECT id, currency, archived FROM account WHERE owner_id = :owner AND id IN (:ids)
                ORDER BY id FOR SHARE
                """).param("owner", ownerId).param("ids", ids).query((row, index) -> new AccountState(
                row.getObject("id", UUID.class), Currency.valueOf(row.getString("currency")), row.getBoolean("archived")))
                .list();
        if (accounts.size() != ids.size()) {
            throw accountNotFound();
        }
        return accounts;
    }

    List<Category> categories(UUID ownerId) {
        return jdbc.sql("""
                SELECT * FROM category WHERE owner_id IS NULL OR owner_id = ?
                ORDER BY archived, type, parent_id NULLS FIRST, name, id
                """).param(ownerId).query(CATEGORY).list();
    }

    @Transactional
    public Category createCategory(UUID ownerId, SaveCategory request) {
        lockCategoryOwner(ownerId);
        validateParent(ownerId, null, request);
        try {
            return jdbc.sql("""
                    INSERT INTO category (id, owner_id, name, type, parent_id)
                    VALUES (?, ?, ?, ?, ?) RETURNING *
                    """).params(UUID.randomUUID(), ownerId, request.name().strip(), request.type().name(), request.parentId())
                    .query(CATEGORY).single();
        } catch (DuplicateKeyException e) {
            throw duplicateCategory();
        }
    }

    @Transactional
    public Category updateCategory(UUID ownerId, UUID id, SaveCategory request) {
        lockCategoryOwner(ownerId);
        Category original = ownCategory(ownerId, id);
        if (original.type() != request.type()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Тип существующей категории нельзя изменить.");
        }
        validateParent(ownerId, original, request);
        try {
            return jdbc.sql("""
                    UPDATE category SET name = ?, parent_id = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE owner_id = ? AND id = ? RETURNING *
                    """).params(request.name().strip(), request.parentId(), ownerId, id).query(CATEGORY).single();
        } catch (DuplicateKeyException e) {
            throw duplicateCategory();
        }
    }

    @Transactional
    public void archiveCategory(UUID ownerId, UUID id) {
        lockCategoryOwner(ownerId);
        ownCategory(ownerId, id);
        jdbc.sql("""
                UPDATE category SET archived = TRUE, updated_at = CURRENT_TIMESTAMP
                WHERE owner_id = ? AND (id = ? OR parent_id = ?)
                """).params(ownerId, id, id).update();
    }

    void requireTransactionCategory(UUID ownerId, UUID id, TransactionType type, UUID originalId) {
        var category = visibleCategory(ownerId, id);
        if (category == null || category.type() != type || (category.archived() && !id.equals(originalId))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Категория недоступна для выбранного типа операции.");
        }
    }

    private void lockCategoryOwner(UUID ownerId) {
        jdbc.sql("SELECT id FROM app_user WHERE id = ? FOR UPDATE").param(ownerId).query(UUID.class).single();
    }

    private Category ownCategory(UUID ownerId, UUID id) {
        return jdbc.sql("SELECT * FROM category WHERE owner_id = ? AND id = ?")
                .params(ownerId, id).query(CATEGORY).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Категория не найдена."));
    }

    private Category visibleCategory(UUID ownerId, UUID id) {
        return jdbc.sql("SELECT * FROM category WHERE (owner_id IS NULL OR owner_id = ?) AND id = ? FOR SHARE")
                .params(ownerId, id).query(CATEGORY).optional().orElse(null);
    }

    private void validateParent(UUID ownerId, Category original, SaveCategory request) {
        if (request.type() == TransactionType.TRANSFER) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "У переводов нет категорий доходов и расходов.");
        }
        if (request.parentId() == null || (original != null && Objects.equals(original.parentId(), request.parentId()))) {
            return;
        }
        var parent = visibleCategory(ownerId, request.parentId());
        if (parent == null || parent.archived() || parent.parentId() != null || parent.type() != request.type()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Выберите активную корневую категорию того же типа.");
        }
        if (original != null && (original.id().equals(parent.id()) || hasChildren(original.id()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Категорию с подкатегориями нельзя вложить в другую.");
        }
    }

    private boolean hasChildren(UUID id) {
        return jdbc.sql("SELECT EXISTS (SELECT 1 FROM category WHERE parent_id = ?)")
                .param(id).query(Boolean.class).single();
    }

    private static ResponseStatusException accountNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Счёт не найден.");
    }

    private static ResponseStatusException duplicateCategory() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Активная категория с таким названием уже существует.");
    }

    record AccountState(UUID id, Currency currency, boolean archived) {
        void requireAvailable(UUID originalId) {
            if (archived && !id.equals(originalId)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Выберите активный счёт.");
            }
        }
    }
}
