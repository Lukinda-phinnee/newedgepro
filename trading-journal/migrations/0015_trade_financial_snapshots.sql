-- Persist the verified financial snapshot so the trade table, detail view,
-- rule engine and analytics all read the same values instead of recomputing.
ALTER TABLE trades ADD COLUMN IF NOT EXISTS risk_amount NUMERIC(18, 2);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS risk_percent NUMERIC(10, 4);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS risk_reward NUMERIC(10, 3);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS realized_r NUMERIC(10, 2);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS financial_status VARCHAR(30);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS financial_reason TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS account_balance_at_entry NUMERIC(18, 2);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS is_planned BOOLEAN NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_risk_amount_nonnegative_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_risk_amount_nonnegative_check CHECK (risk_amount IS NULL OR risk_amount >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_risk_percent_nonnegative_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_risk_percent_nonnegative_check CHECK (risk_percent IS NULL OR risk_percent >= 0);
  END IF;
END $$;
