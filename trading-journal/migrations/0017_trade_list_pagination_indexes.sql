-- Supports deterministic, bounded trade-list pagination ordered by opened_at
-- with id as the unique tie-breaker.
CREATE INDEX IF NOT EXISTS idx_trades_user_opened_at_id
  ON trades (user_id, opened_at DESC, id DESC);
