ALTER TABLE plans ADD COLUMN deleted_at TEXT;
ALTER TABLE tasks ADD COLUMN doing INTEGER NOT NULL DEFAULT 0 CHECK(doing IN (0,1));
ALTER TABLE tasks ADD COLUMN series_id INTEGER REFERENCES tasks(id);
ALTER TABLE tasks ADD COLUMN repeat_rule TEXT CHECK(repeat_rule IN ('daily','weekly','monthly'));
ALTER TABLE tasks ADD COLUMN repeat_until TEXT;
ALTER TABLE execution_logs ADD COLUMN focus_seconds INTEGER CHECK(focus_seconds>0);
