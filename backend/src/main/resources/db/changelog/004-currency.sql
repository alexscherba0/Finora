--liquibase formatted sql
--changeset finora:004-currency
CREATE TABLE currency (
    code VARCHAR(3) PRIMARY KEY,
    name VARCHAR(80) NOT NULL
);

INSERT INTO currency (code, name) VALUES
    ('BYN', 'Белорусский рубль'),
    ('USD', 'Доллар США'),
    ('EUR', 'Евро'),
    ('PLN', 'Польский злотый'),
    ('RUB', 'Российский рубль');

CREATE TABLE currency_setting (
    owner_id UUID PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    base_currency VARCHAR(3) NOT NULL REFERENCES currency (code),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE official_exchange_rate (
    currency VARCHAR(3) NOT NULL REFERENCES currency (code) CHECK (currency <> 'BYN'),
    rate_date DATE NOT NULL,
    rate NUMERIC(24, 12) NOT NULL CHECK (rate > 0 AND rate <> 'NaN'::numeric),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (currency, rate_date)
);

CREATE INDEX official_exchange_rate_date_idx ON official_exchange_rate (rate_date);

CREATE TABLE manual_exchange_rate (
    owner_id UUID NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    currency VARCHAR(3) NOT NULL REFERENCES currency (code) CHECK (currency <> 'BYN'),
    rate_date DATE NOT NULL,
    rate NUMERIC(24, 12) NOT NULL CHECK (rate > 0 AND rate <> 'NaN'::numeric),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (owner_id, currency, rate_date)
);

CREATE INDEX manual_exchange_rate_owner_date_idx ON manual_exchange_rate (owner_id, rate_date);
