--liquibase formatted sql
--changeset finora:008-budgets
CREATE TABLE budget_plan (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0),
    kind VARCHAR(7) NOT NULL CHECK (kind IN ('MONTHLY', 'CUSTOM')),
    currency VARCHAR(3) NOT NULL REFERENCES currency(code),
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    CHECK (starts_on <= ends_on),
    CHECK (kind <> 'MONTHLY' OR (
        EXTRACT(DAY FROM starts_on) = 1 AND ends_on = (starts_on + INTERVAL '1 month - 1 day')::date
    ))
);

CREATE INDEX budget_plan_owner_dates ON budget_plan(owner_id, starts_on, ends_on);
CREATE UNIQUE INDEX budget_plan_monthly ON budget_plan(owner_id, starts_on) WHERE kind = 'MONTHLY';

CREATE TABLE budget_limit (
    budget_id UUID NOT NULL REFERENCES budget_plan(id) ON DELETE CASCADE,
    category_id UUID NOT NULL REFERENCES category(id),
    amount NUMERIC(16, 2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
    PRIMARY KEY (budget_id, category_id)
);
