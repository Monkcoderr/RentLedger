CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  sent_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  due_date TEXT NOT NULL CHECK (
    length(due_date) = 10
    AND substr(due_date, 5, 1) = '-'
    AND substr(due_date, 8, 1) = '-'
  ),
  repeat_monthly INTEGER NOT NULL DEFAULT 0 CHECK (repeat_monthly IN (0, 1)),
  flat_id INTEGER REFERENCES flats(id) ON DELETE SET NULL,
  is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
  created_at TEXT NOT NULL
);

ALTER TABLE settings ADD COLUMN notify_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notify_enabled IN (0, 1));
ALTER TABLE settings ADD COLUMN notify_days_before INTEGER NOT NULL DEFAULT 1 CHECK (notify_days_before IN (0, 1, 2));
ALTER TABLE settings ADD COLUMN notify_overdue_days TEXT NOT NULL DEFAULT '3,7';
ALTER TABLE settings ADD COLUMN notify_lease_expiry INTEGER NOT NULL DEFAULT 1 CHECK (notify_lease_expiry IN (0, 1));
ALTER TABLE settings ADD COLUMN notify_backup_day INTEGER NOT NULL DEFAULT 10 CHECK (notify_backup_day BETWEEN 0 AND 28);

CREATE INDEX IF NOT EXISTS idx_custom_reminders_active_due
ON custom_reminders(is_done, due_date);
