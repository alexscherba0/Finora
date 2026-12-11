--liquibase formatted sql
--changeset finora:005-savings
ALTER TABLE account ADD COLUMN excluded_from_available BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE savings_goal (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0),
    target_amount NUMERIC(16, 2) NOT NULL CHECK (target_amount > 0 AND target_amount <> 'NaN'::numeric),
    currency VARCHAR(3) NOT NULL REFERENCES currency(code),
    target_date DATE NOT NULL,
    priority VARCHAR(6) NOT NULL CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id, id)
);

CREATE TABLE savings_operation (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL,
    goal_id UUID NOT NULL,
    account_id UUID NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('DEPOSIT', 'WITHDRAWAL')),
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    operation_date DATE NOT NULL,
    idempotency_key UUID NOT NULL,
    fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id, goal_id) REFERENCES savings_goal(owner_id, id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id, account_id) REFERENCES account(owner_id, id),
    UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX savings_operation_goal_history
    ON savings_operation(owner_id, goal_id, operation_date DESC, created_at DESC, id);
CREATE INDEX savings_operation_account ON savings_operation(owner_id, account_id);

CREATE OR REPLACE VIEW account_balance AS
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
               UNION ALL
               SELECT CASE WHEN o.type = 'DEPOSIT' THEN -o.amount ELSE o.amount END
               FROM savings_operation o WHERE o.owner_id = a.owner_id AND o.account_id = a.id
           ) m
       ), 0) AS balance,
       a.archived, a.created_at, a.excluded_from_available
FROM account a;
