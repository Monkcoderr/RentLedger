CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_one_active_per_flat
ON tenants(flat_id)
WHERE is_active = 1 AND flat_id IS NOT NULL;
