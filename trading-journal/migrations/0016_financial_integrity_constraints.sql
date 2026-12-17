-- Financial integrity follow-up: account-return snapshot + explicit value
-- constraints so a mis-computed metric can never be stored as a valid-looking
-- number. Additive and idempotent; existing historical rows are untouched.
ALTER TABLE trades ADD COLUMN IF NOT EXISTS return_on_account_percent NUMERIC(12, 4);
ALTER TABLE trades ADD COLUMN IF NOT EXISTS notional_exposure_percent NUMERIC(12, 4);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_financial_status_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_financial_status_check
      CHECK (financial_status IS NULL OR financial_status IN (
        'VALID', 'MISSING_DATA', 'INVALID_INPUT', 'UNSUPPORTED_INSTRUMENT', 'MISSING_CONVERSION_RATE'
      ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_risk_reward_nonnegative_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_risk_reward_nonnegative_check
      CHECK (risk_reward IS NULL OR risk_reward >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_account_balance_snapshot_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_account_balance_snapshot_check
      CHECK (account_balance_at_entry IS NULL OR account_balance_at_entry > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_conversion_rate_positive_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_conversion_rate_positive_check
      CHECK (quote_to_account_rate IS NULL OR quote_to_account_rate > 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_trades_financial_status
  ON trades (account_id, financial_status)
  WHERE financial_status IS NOT NULL;
