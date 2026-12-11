--liquibase formatted sql
--changeset finora:002-accounting
CREATE TABLE account (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES app_user (id),
    name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0),
    currency VARCHAR(3) NOT NULL CHECK (currency IN ('BYN', 'USD', 'EUR', 'PLN', 'RUB')),
    initial_balance NUMERIC(16, 2) NOT NULL CHECK (initial_balance <> 'NaN'::numeric),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id, id)
);

CREATE TABLE category (
    id UUID PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    type VARCHAR(7) NOT NULL CHECK (type IN ('INCOME', 'EXPENSE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (type, id),
    UNIQUE (type, name)
);

CREATE TABLE account_transaction (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL,
    account_id UUID NOT NULL,
    category_id UUID NOT NULL,
    type VARCHAR(7) NOT NULL,
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    transaction_date DATE NOT NULL,
    note VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id, account_id) REFERENCES account (owner_id, id),
    FOREIGN KEY (type, category_id) REFERENCES category (type, id)
);

CREATE INDEX account_transaction_owner_history
    ON account_transaction (owner_id, transaction_date DESC, created_at DESC, id);
CREATE INDEX account_transaction_account_history
    ON account_transaction (owner_id, account_id, transaction_date DESC, created_at DESC, id);

INSERT INTO category (id, name, type) VALUES
    ('00000000-0000-0000-0000-000000001001', 'Зарплата', 'INCOME'),
    ('00000000-0000-0000-0000-000000001002', 'Подарки', 'INCOME'),
    ('00000000-0000-0000-0000-000000001003', 'Прочие доходы', 'INCOME'),
    ('00000000-0000-0000-0000-000000002001', 'Продукты', 'EXPENSE'),
    ('00000000-0000-0000-0000-000000002002', 'Транспорт', 'EXPENSE'),
    ('00000000-0000-0000-0000-000000002003', 'Жильё', 'EXPENSE'),
    ('00000000-0000-0000-0000-000000002004', 'Здоровье', 'EXPENSE'),
    ('00000000-0000-0000-0000-000000002005', 'Развлечения', 'EXPENSE'),
    ('00000000-0000-0000-0000-000000002006', 'Прочие расходы', 'EXPENSE');
