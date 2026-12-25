-- Runs before every deployment, so each statement must be safe to run again. To change the table, add
-- an ALTER TABLE below: editing CREATE TABLE does nothing to a database that already has it.

-- Two deployments at once would race, even with IF NOT EXISTS. The lock ends when this file has run.
SELECT pg_advisory_xact_lock(727001);

-- Append-only: rows are never updated, and the state of a payment is worked out from them.
CREATE TABLE IF NOT EXISTS payment_events (
  id          text        PRIMARY KEY,  -- the provider's event id, so a repeated delivery is stored once
  type        text        NOT NULL,     -- no CHECK or enum: the provider may add types
  created_at  timestamptz NOT NULL,     -- when it happened at the provider
  received_at timestamptz NOT NULL DEFAULT now(),  -- for support: how late did it reach us?
  -- Null only for a type this service does not know, whose data may have another shape.
  payment_id  text,
  amount      bigint,                   -- halalas; integer would stop at 21,474,836.47 SAR
  currency    text
);

CREATE INDEX IF NOT EXISTS payment_events_payment_id_idx ON payment_events (payment_id);
