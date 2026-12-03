ALTER TABLE settings ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN locked_until TEXT;
ALTER TABLE settings ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_bills_status_month_flat_tenant
ON bills(status, billing_month, flat_id, tenant_id);

CREATE INDEX IF NOT EXISTS idx_payments_bill_paid_at
ON payments(bill_id, paid_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tenants_active_agreement
ON tenants(is_active, agreement_end_date);
