PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  landlord_name TEXT NOT NULL DEFAULT 'Landlord',
  upi_id TEXT DEFAULT '',
  default_unit_rate REAL NOT NULL DEFAULT 8.0,
  pin_hash TEXT,
  pin_salt TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  building TEXT NOT NULL,
  flat_number TEXT NOT NULL,
  base_rent INTEGER NOT NULL,
  water_charge INTEGER NOT NULL DEFAULT 0,
  maintenance_charge INTEGER NOT NULL DEFAULT 0,
  last_meter_reading REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'VACANT' CHECK (status IN ('OCCUPIED', 'VACANT')),
  created_at TEXT NOT NULL,
  UNIQUE (building, flat_number)
);

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flat_id INTEGER REFERENCES flats(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  security_deposit INTEGER NOT NULL DEFAULT 0,
  move_in_date TEXT NOT NULL,
  agreement_end_date TEXT,
  drive_doc_link TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  move_out_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flat_id INTEGER NOT NULL REFERENCES flats(id),
  tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  billing_month TEXT NOT NULL CHECK (
    length(billing_month) = 7
    AND substr(billing_month, 5, 1) = '-'
    AND CAST(substr(billing_month, 1, 4) AS INTEGER) BETWEEN 1 AND 9999
    AND CAST(substr(billing_month, 6, 2) AS INTEGER) BETWEEN 1 AND 12
  ),
  prev_reading REAL NOT NULL,
  curr_reading REAL NOT NULL,
  unit_rate REAL NOT NULL,
  electricity_amount INTEGER NOT NULL,
  base_rent INTEGER NOT NULL,
  fixed_charges INTEGER NOT NULL DEFAULT 0,
  extra_charges INTEGER NOT NULL DEFAULT 0,
  extra_charges_note TEXT,
  arrears INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')),
  created_at TEXT NOT NULL,
  UNIQUE (flat_id, billing_month)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('UPI', 'CASH', 'BANK')),
  paid_at TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tenants_flat_active ON tenants(flat_id, is_active);
CREATE INDEX IF NOT EXISTS idx_bills_month_status ON bills(billing_month, status);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON payments(bill_id);

INSERT OR IGNORE INTO settings (id, updated_at)
VALUES (1, datetime('now'));
