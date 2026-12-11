--liquibase formatted sql
--changeset finora:003-ledger
ALTER TABLE account ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE category
    ADD COLUMN owner_id UUID REFERENCES app_user(id),
    ADD COLUMN parent_id UUID,
    ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE,
    ADD FOREIGN KEY (type, parent_id) REFERENCES category(type, id),
    DROP CONSTRAINT category_type_name_key,
    ADD CHECK (parent_id IS DISTINCT FROM id);

CREATE UNIQUE INDEX preset_category_name ON category(type, lower(name)) WHERE owner_id IS NULL;
CREATE UNIQUE INDEX active_custom_category_name ON category(owner_id, type, lower(name))
    WHERE owner_id IS NOT NULL AND NOT archived;

INSERT INTO category (id, name, type) VALUES
    ('00000000-0000-0000-0000-000000002007', 'Банковская комиссия', 'EXPENSE');

CREATE TABLE ledger_transfer (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL,
    account_id UUID NOT NULL,
    target_account_id UUID NOT NULL,
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    target_amount NUMERIC(16, 2) NOT NULL CHECK (target_amount > 0 AND target_amount <> 'NaN'::numeric),
    exchange_rate NUMERIC(32, 16) NOT NULL CHECK (exchange_rate > 0 AND exchange_rate <> 'NaN'::numeric),
    transaction_date DATE NOT NULL,
    note VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (account_id <> target_account_id),
    UNIQUE (owner_id, id),
    FOREIGN KEY (owner_id, account_id) REFERENCES account(owner_id, id),
    FOREIGN KEY (owner_id, target_account_id) REFERENCES account(owner_id, id)
);

CREATE INDEX ledger_transfer_owner_history ON ledger_transfer(owner_id, transaction_date DESC, created_at DESC, id);
CREATE INDEX ledger_transfer_source ON ledger_transfer(owner_id, account_id);
CREATE INDEX ledger_transfer_target ON ledger_transfer(owner_id, target_account_id);

ALTER TABLE account_transaction
    ADD COLUMN transfer_id UUID UNIQUE,
    ADD FOREIGN KEY (owner_id, transfer_id) REFERENCES ledger_transfer(owner_id, id) ON DELETE CASCADE,
    ADD CHECK (transfer_id IS NULL OR type = 'EXPENSE');

CREATE TABLE ledger_request (
    owner_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    request_key UUID NOT NULL,
    fingerprint TEXT NOT NULL,
    response JSONB,
    PRIMARY KEY (owner_id, request_key)
);

CREATE VIEW account_balance AS
SELECT a.owner_id, a.id, a.name, a.currency, a.initial_balance,
       a.initial_balance + COALESCE((
           SELECT SUM(m.amount)
           FROM (
               SELECT CASE WHEN t.type = 'INCOME' THEN t.amount ELSE -t.amount END AS amount
               FROM account_transaction t WHERE t.owner_id = a.owner_id AND t.account_id = a.id
               UNION ALL
               SELECT -t.amount FROM ledger_transfer t WHERE t.owner_id = a.owner_id AND t.account_id = a.id
               UNION ALL
               SELECT t.target_amount FROM ledger_transfer t WHERE t.owner_id = a.owner_id AND t.target_account_id = a.id
           ) m
       ), 0) AS balance,
       a.archived, a.created_at
FROM account a;

CREATE VIEW ledger_entry AS
SELECT t.owner_id, t.id, t.account_id, t.category_id, c.name AS category_name, t.type,
       t.amount, t.transaction_date, t.note, t.created_at,
       NULL::uuid AS target_account_id, NULL::numeric AS target_amount,
       NULL::numeric AS exchange_rate, NULL::numeric AS fee, t.transfer_id
FROM account_transaction t JOIN category c ON c.id = t.category_id
UNION ALL
SELECT t.owner_id, t.id, t.account_id, NULL::uuid, 'Перевод', 'TRANSFER',
       t.amount, t.transaction_date, t.note, t.created_at,
       t.target_account_id, t.target_amount, t.exchange_rate, e.amount, NULL::uuid
FROM ledger_transfer t LEFT JOIN account_transaction e ON e.transfer_id = t.id;
