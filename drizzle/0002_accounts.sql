-- T06's shared tables remain untouched. No implicit transfer to a new account.
CREATE TABLE hg_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL CHECK(iterations IN (100000,600000)),
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  observation TEXT CHECK(observation IS NULL OR json_valid(observation))
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_sessions (
  digest TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
--> statement-breakpoint
CREATE INDEX hg_sessions_owner ON hg_sessions(user_id);
--> statement-breakpoint
CREATE INDEX hg_sessions_expiration ON hg_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE hg_plans (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  target_date TEXT NOT NULL CHECK(target_date >= start_date),
  priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 3),
  purpose TEXT NOT NULL,
  expected_minutes INTEGER NOT NULL CHECK(expected_minutes >= 0),
  source_review_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY(user_id,id),
  UNIQUE(user_id,source_review_id),
  FOREIGN KEY(user_id,source_review_id) REFERENCES hg_reviews(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_plan_versions (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  target_date TEXT NOT NULL CHECK(target_date >= start_date),
  priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 3),
  purpose TEXT NOT NULL,
  expected_minutes INTEGER NOT NULL CHECK(expected_minutes >= 0),
  source_review_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT NOT NULL,
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,plan_id) REFERENCES hg_plans(user_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(user_id,source_review_id) REFERENCES hg_reviews(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_tasks (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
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
  series_id INTEGER,
  repeat_rule TEXT CHECK(repeat_rule IN ('daily','weekly','monthly')),
  repeat_until TEXT,
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,plan_id) REFERENCES hg_plans(user_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(user_id,series_id) REFERENCES hg_tasks(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_completions (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  reopened_at TEXT,
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,task_id) REFERENCES hg_tasks(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX hg_one_active_completion ON hg_completions(user_id,task_id) WHERE reopened_at IS NULL;
--> statement-breakpoint
CREATE TABLE hg_execution_logs (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  actual_minutes INTEGER NOT NULL CHECK(actual_minutes > 0),
  note TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  focus_seconds INTEGER CHECK(focus_seconds>0),
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,task_id) REFERENCES hg_tasks(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX hg_one_active_start ON hg_execution_logs(user_id,task_id,started_at) WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE TABLE hg_reviews (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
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
  created_at TEXT NOT NULL,
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,plan_id) REFERENCES hg_plans(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_journal (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL,
  day TEXT NOT NULL,
  mood INTEGER NOT NULL CHECK(mood BETWEEN 1 AND 5),
  line TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,id),
  UNIQUE(user_id,day)
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_focus (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  id INTEGER NOT NULL CHECK(id=1),
  task_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  running_since TEXT,
  elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,task_id) REFERENCES hg_tasks(user_id,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE TABLE hg_restore_copy (
  user_id INTEGER NOT NULL REFERENCES hg_users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  old_id INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(user_id,kind,old_id)
) STRICT;
