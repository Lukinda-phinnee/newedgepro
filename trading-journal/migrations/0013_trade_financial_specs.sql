ALTER TABLE trading_accounts
  ADD COLUMN IF NOT EXISTS trade_submission_version BIGINT NOT NULL DEFAULT 0;

ALTER TABLE trades
  ADD COLUMN IF NOT EXISTS fees NUMERIC(18, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS contract_size NUMERIC(18, 6) NOT NULL DEFAULT 100000,
  ADD COLUMN IF NOT EXISTS quote_to_account_rate NUMERIC(24, 12);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_fees_nonnegative_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_fees_nonnegative_check CHECK (fees >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trades_contract_size_positive_check' AND conrelid = 'trades'::regclass) THEN
    ALTER TABLE trades ADD CONSTRAINT trades_contract_size_positive_check CHECK (contract_size > 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION invalidate_trade_submissions_for_rule_set()
RETURNS TRIGGER AS $$
DECLARE
  affected_user TEXT;
  affected_rule_set UUID;
BEGIN
  IF TG_TABLE_NAME = 'rules' THEN
    affected_rule_set := COALESCE(NEW.rule_set_id, OLD.rule_set_id);
    UPDATE rule_sets
    SET version = version + 1, updated_at = clock_timestamp()
    WHERE id = affected_rule_set
    RETURNING user_id INTO affected_user;
  ELSE
    affected_user := COALESCE(NEW.user_id, OLD.user_id);
  END IF;

  UPDATE trading_accounts
  SET trade_submission_version = trade_submission_version + 1,
      updated_at = clock_timestamp()
  WHERE user_id = affected_user;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS rules_invalidate_trade_submissions ON rules;
CREATE TRIGGER rules_invalidate_trade_submissions
AFTER INSERT OR UPDATE OR DELETE ON rules
FOR EACH ROW EXECUTE FUNCTION invalidate_trade_submissions_for_rule_set();

DROP TRIGGER IF EXISTS rule_sets_invalidate_trade_submissions ON rule_sets;
CREATE TRIGGER rule_sets_invalidate_trade_submissions
AFTER INSERT OR UPDATE OR DELETE ON rule_sets
FOR EACH ROW EXECUTE FUNCTION invalidate_trade_submissions_for_rule_set();
