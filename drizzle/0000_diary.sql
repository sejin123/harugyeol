CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  target_date TEXT NOT NULL CHECK(target_date >= start_date),
  priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 3),
  purpose TEXT NOT NULL,
  expected_minutes INTEGER NOT NULL CHECK(expected_minutes >= 0),
  source_review_id INTEGER UNIQUE REFERENCES reviews(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS plan_versions (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id),
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  target_date TEXT NOT NULL,
  priority INTEGER NOT NULL,
  purpose TEXT NOT NULL,
  expected_minutes INTEGER NOT NULL,
  source_review_id INTEGER REFERENCES reviews(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id),
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 3),
  tag TEXT NOT NULL,
  expected_minutes INTEGER NOT NULL CHECK(expected_minutes >= 0),
  status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','done')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  doing INTEGER NOT NULL DEFAULT 0 CHECK(doing IN (0,1)),
  series_id INTEGER REFERENCES tasks(id),
  repeat_rule TEXT CHECK(repeat_rule IN ('daily','weekly','monthly')),
  repeat_until TEXT
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS completions (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  completed_at TEXT NOT NULL,
  reopened_at TEXT
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS one_active_completion ON completions(task_id) WHERE reopened_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS execution_logs (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  actual_minutes INTEGER NOT NULL CHECK(actual_minutes > 0),
  note TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  focus_seconds INTEGER CHECK(focus_seconds>0)
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS one_active_start ON execution_logs(task_id, started_at) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id),
  start_date TEXT,
  end_date TEXT,
  as_of TEXT NOT NULL,
  task_count INTEGER NOT NULL,
  done_count INTEGER NOT NULL,
  late_count INTEGER NOT NULL,
  blocked_count INTEGER NOT NULL,
  expected_minutes INTEGER NOT NULL,
  actual_minutes INTEGER NOT NULL,
  note TEXT NOT NULL,
  improvement TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS journal (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL UNIQUE,
  mood INTEGER NOT NULL CHECK(mood BETWEEN 1 AND 5),
  line TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS focus (
  id INTEGER PRIMARY KEY CHECK(id=1),
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  started_at TEXT NOT NULL,
  running_since TEXT,
  elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0)
) STRICT;
--> statement-breakpoint
CREATE TABLE pds_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>0));
