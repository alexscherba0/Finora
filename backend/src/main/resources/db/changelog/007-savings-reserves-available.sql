--liquibase formatted sql
--changeset finora:007-savings-reserves-available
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
           ) m
       ), 0) AS balance,
       a.archived, a.created_at, a.excluded_from_available
FROM account a;
