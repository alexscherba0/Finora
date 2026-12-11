--liquibase formatted sql
--changeset finora:006-savings-idempotency
ALTER TABLE savings_operation ADD CONSTRAINT savings_operation_owner_id_id_key UNIQUE (owner_id, id);

CREATE TABLE savings_request (
    owner_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    request_key UUID NOT NULL,
    fingerprint TEXT NOT NULL,
    operation_id UUID,
    PRIMARY KEY (owner_id, request_key),
    FOREIGN KEY (owner_id, operation_id) REFERENCES savings_operation(owner_id, id) ON DELETE CASCADE
);

INSERT INTO savings_request (owner_id, request_key, fingerprint, operation_id)
SELECT owner_id, idempotency_key, fingerprint, id FROM savings_operation;

ALTER TABLE savings_operation
    DROP CONSTRAINT savings_operation_owner_id_idempotency_key_key,
    DROP COLUMN idempotency_key,
    DROP COLUMN fingerprint;
