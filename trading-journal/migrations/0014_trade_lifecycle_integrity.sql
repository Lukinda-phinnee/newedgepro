ALTER TABLE trades ADD COLUMN IF NOT EXISTS calculation_version TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS account_currency CHAR(3);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS calculation_inputs JSONB;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS conversion_source TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS conversion_timestamp TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS blocked_trade_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  attempted_trade JSONB NOT NULL,
  rule_evaluation JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, account_id, idempotency_key)
);

ALTER TABLE rule_violations ADD COLUMN IF NOT EXISTS blocked_attempt_id UUID;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'rule_violations_blocked_attempt_fk'
      AND conrelid = 'rule_violations'::regclass
  ) THEN
    ALTER TABLE rule_violations
      ADD CONSTRAINT rule_violations_blocked_attempt_fk
      FOREIGN KEY (blocked_attempt_id) REFERENCES blocked_trade_attempts(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS blocked_trade_attempts_user_created_idx ON blocked_trade_attempts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS blocked_trade_attempts_account_created_idx ON blocked_trade_attempts (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS trade_idempotency (
  user_id TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
  operation VARCHAR(12) NOT NULL CHECK (operation IN ('CREATE', 'CLOSE')),
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  claim_token UUID NOT NULL,
  response_status SMALLINT,
  response_body JSONB,
  trade_id UUID REFERENCES trades(id) ON DELETE SET NULL,
  blocked_attempt_id UUID REFERENCES blocked_trade_attempts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, account_id, operation, idempotency_key),
  CHECK ((response_status IS NULL) = (response_body IS NULL)),
  CHECK (response_status IS NULL OR response_status BETWEEN 200 AND 499)
);
CREATE INDEX IF NOT EXISTS trade_idempotency_created_idx ON trade_idempotency (created_at);

CREATE TABLE IF NOT EXISTS trade_lifecycle_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
  trade_id UUID NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('CREATED', 'OPENED', 'CLOSED')),
  idempotency_key VARCHAR(128),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS trade_lifecycle_events_trade_created_idx ON trade_lifecycle_events (trade_id, created_at);
