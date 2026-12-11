--liquibase formatted sql
--changeset finora:009-recurring
CREATE TABLE recurring_payment (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0),
    kind VARCHAR(12) NOT NULL CHECK (kind IN ('SUBSCRIPTION', 'BILL')),
    account_id UUID NOT NULL,
    category_id UUID NOT NULL REFERENCES category(id),
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    frequency VARCHAR(9) NOT NULL CHECK (frequency IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
    start_date DATE NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    materialized_through DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id, id),
    FOREIGN KEY (owner_id, account_id) REFERENCES account(owner_id, id)
);

CREATE INDEX recurring_payment_owner_idx ON recurring_payment(owner_id, id);

CREATE TABLE recurring_payment_occurrence (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL,
    recurring_payment_id UUID NOT NULL,
    name VARCHAR(120) NOT NULL,
    kind VARCHAR(12) NOT NULL CHECK (kind IN ('SUBSCRIPTION', 'BILL')),
    account_id UUID NOT NULL,
    category_id UUID NOT NULL REFERENCES category(id),
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    due_date DATE NOT NULL,
    status VARCHAR(8) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'PAID', 'CANCELED')),
    paid_date DATE,
    transaction_id UUID UNIQUE REFERENCES account_transaction(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (recurring_payment_id, due_date),
    FOREIGN KEY (owner_id, recurring_payment_id) REFERENCES recurring_payment(owner_id, id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id, account_id) REFERENCES account(owner_id, id),
    CHECK ((status = 'PAID') = (paid_date IS NOT NULL)),
    CHECK (transaction_id IS NULL OR status = 'PAID')
);

CREATE INDEX recurring_payment_occurrence_calendar_idx ON recurring_payment_occurrence(owner_id, due_date, id);
