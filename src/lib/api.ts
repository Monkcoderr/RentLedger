export interface AuthStatus {
  pinConfigured: boolean
  authenticated: boolean
}

export interface Tenant {
  id: number
  flat_id: number | null
  name: string
  phone: string
  security_deposit: number
  move_in_date: string
  agreement_end_date: string | null
  drive_doc_link: string | null
  is_active: boolean
  move_out_date: string | null
  created_at?: string
}

export interface Flat {
  id: number
  building: string
  flat_number: string
  base_rent: number
  water_charge: number
  maintenance_charge: number
  last_meter_reading: number
  status: 'OCCUPIED' | 'VACANT'
  created_at: string
  active_tenant: Tenant | null
}

export interface FlatListResponse {
  flats: Flat[]
  summary: {
    totalFlats: number
    occupiedCount: number
    vacantCount: number
    buildings: string[]
  }
}

export interface Bill {
  id: number
  flat_id: number
  tenant_id: number
  billing_month: string
  prev_reading: number
  curr_reading: number
  unit_rate: number
  electricity_amount: number
  base_rent: number
  fixed_charges: number
  extra_charges: number
  extra_charges_note: string | null
  arrears: number
  total_amount: number
  paid_amount: number
  status: 'UNPAID' | 'PARTIAL' | 'PAID'
  created_at: string
  live_prior_arrears?: number
  grand_payable?: number
}

export interface RecentBill {
  id: number
  billing_month: string
  prev_reading: number
  curr_reading: number
  electricity_amount: number
  total_amount: number
  paid_amount: number
  arrears: number
  status: 'UNPAID' | 'PARTIAL' | 'PAID'
}

export interface BillingSheetItem {
  flat_id: number
  building: string
  flat_number: string
  base_rent: number
  water_charge: number
  maintenance_charge: number
  last_meter_reading: number
  tenant_id: number
  tenant_name: string
  tenant_phone: string
  move_in_date: string
  due_date: string
  prev_reading: number
  live_prior_arrears: number
  grand_payable: number
  existing_bill: Bill | null
}

export interface BillingSheetResponse {
  month: string
  default_unit_rate: number
  summary: {
    occupied_flats: number
    billed_count: number
    pending_generation_count: number
    total_billed_amount: number
    total_electricity_amount: number
  }
  items: BillingSheetItem[]
}

export interface Payment {
  id: number
  bill_id: number
  amount: number
  mode: 'UPI' | 'CASH' | 'BANK'
  paid_at: string
  note: string | null
  created_at: string
}

export interface PaymentSettings {
  landlord_name: string
  upi_id: string
}

export interface PaymentLedgerItem extends Bill {
  balance_due: number
  live_prior_arrears: number
  grand_payable: number
  building: string
  flat_number: string
  water_charge: number
  maintenance_charge: number
  tenant_name: string
  tenant_phone: string
  tenant_move_in_date: string
  payments: Payment[]
}

export interface PaymentsResponse {
  month: string
  settings: PaymentSettings
  summary: {
    expected_amount: number
    collected_amount: number
    pending_amount: number
    total_bills: number
    paid_count: number
    partial_count: number
    unpaid_count: number
  }
  items: PaymentLedgerItem[]
}

export interface DashboardBuilding {
  building: string
  total_flats: number
  occupied_flats: number
  expected_amount: number
  collected_amount: number
  pending_amount: number
  collection_percent: number
}

export interface DashboardActionableBill {
  id: number
  flat_id: number
  building: string
  flat_number: string
  tenant_name: string
  tenant_phone: string
  total_amount: number
  paid_amount: number
  balance_due: number
  status: 'UNPAID' | 'PARTIAL' | 'PAID'
  prev_reading: number
  curr_reading: number
  unit_rate: number
  electricity_amount: number
  base_rent: number
  fixed_charges: number
  extra_charges: number
  extra_charges_note: string | null
  live_prior_arrears: number
  billing_month: string
}

export interface DashboardResponse {
  month: string
  landlord_name: string
  upi_id: string
  buildings: string[]
  hero: {
    expected_amount: number
    collected_amount: number
    pending_amount: number
    collection_percent: number
    electricity_amount: number
    billed_flats_count: number
    occupied_flats_count: number
    total_flats_count: number
    prior_arrears_total: number
  }
  alerts: {
    pending_billing_count: number
    unpaid_bills_count: number
    partial_bills_count: number
    expiring_leases_count: number
  }
  by_building: DashboardBuilding[]
  actionable_bills: DashboardActionableBill[]
}

export interface BillGenerationEntry {
  flat_id: number
  curr_reading: number
  extra_charges?: number
  extra_charges_note?: string
}

export interface FlatDetailResponse {
  flat: Flat
  past_tenants: Tenant[]
  recent_bills: RecentBill[]
}

export interface FlatInput {
  building: string
  flat_number: string
  base_rent: number
  water_charge: number
  maintenance_charge: number
  last_meter_reading: number
}

export interface HistoricalMonthInput {
  billing_month: string
  status: 'PAID' | 'UNPAID' | 'PARTIAL'
  paid_amount?: number
  rent_amount?: number
}

export interface TenantInput {
  name: string
  phone: string
  security_deposit: number
  move_in_date: string
  agreement_end_date: string | null
  drive_doc_link: string
  historical_months?: HistoricalMonthInput[]
}

export interface TenantUpdateInput {
  name?: string
  phone?: string
  security_deposit?: number
  agreement_end_date?: string | null
  drive_doc_link?: string
}

export interface MoveOutInput {
  move_out_date: string
  final_meter_reading: number
  unit_rate: number
  prorated_rent: number
  deductions: number
  notes?: string
}

export interface Settlement {
  flat_id: number
  tenant_id: number
  tenant_name: string
  tenant_phone: string
  move_out_date: string
  previous_meter_reading: number
  final_meter_reading: number
  units_consumed: number
  unit_rate: number
  electricity_cost: number
  prorated_rent: number
  deductions: number
  total_dues: number
  security_deposit: number
  net_settlement: number
  refund_amount: number
  balance_owed: number
  notes: string
}

export interface NotificationPreferences {
  notify_enabled: 0 | 1
  notify_days_before: 0 | 1 | 2
  notify_overdue_days: string
  notify_lease_expiry: 0 | 1
  notify_backup_day: number
}

export interface NotificationStatus {
  vapidConfigured: boolean
  vapidPublicKey: string | null
  subscribedCount: number
  prefs: NotificationPreferences
}

export interface CustomReminder {
  id: number
  title: string
  due_date: string
  repeat_monthly: boolean
  flat_id: number | null
  is_done: boolean
  created_at: string
  building: string | null
  flat_number: string | null
}

export interface AppSettings {
  landlord_name: string
  upi_id: string
  default_unit_rate: number
  updated_at: string
}

export interface FlatLedgerBackup {
  schema_version: 1
  exported_at: string
  settings: { landlord_name: string; upi_id: string; default_unit_rate: number }
  flats: Array<Record<string, unknown>>
  tenants: Array<Record<string, unknown>>
  bills: Array<Record<string, unknown>>
  payments: Array<Record<string, unknown>>
}

export interface DownloadResult {
  blob: Blob
  filename: string
}

interface ApiErrorBody {
  error?: string | {
    code?: string
    message?: string
  }
  errors?: string[]
  retry_after_seconds?: number
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code = 'API_ERROR',
    public readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })

  const body = (await response.json().catch(() => ({}))) as T & ApiErrorBody
  if (!response.ok) {
    const error = body.error
    throw new ApiError(
      typeof error === 'string' ? error : error?.message ?? body.errors?.[0] ?? 'The request could not be completed.',
      response.status,
      typeof error === 'string' ? 'API_ERROR' : error?.code,
      body.retry_after_seconds,
    )
  }
  return body
}

async function downloadRequest(path: string): Promise<DownloadResult> {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody
    const error = body.error
    throw new ApiError(
      typeof error === 'string' ? error : error?.message ?? 'The download could not be completed.',
      response.status,
      typeof error === 'string' ? 'API_ERROR' : error?.code,
      body.retry_after_seconds,
    )
  }
  const disposition = response.headers.get('content-disposition') ?? ''
  const match = /filename="?([^";]+)"?/i.exec(disposition)
  return { blob: await response.blob(), filename: match?.[1] ?? 'flatledger-download' }
}

function json(method: string, body?: unknown): RequestInit {
  return { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }
}

export const api = {
  authStatus: () => request<AuthStatus>('/api/auth/status'),
  setupPin: (pin: string) => request<{ ok: true }>('/api/auth/setup', json('POST', { pin })),
  login: (pin: string) => request<{ ok: true }>('/api/auth/login', json('POST', { pin })),
  changePin: (currentPin: string, newPin: string) =>
    request<{ ok: true }>('/api/auth/change-pin', json('POST', { current_pin: currentPin, new_pin: newPin })),
  logout: (all = false) => request<{ ok: true }>(`/api/auth/logout${all ? '?all=true' : ''}`, json('POST')),

  dashboard: (month: string, building = 'ALL', status: 'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID' = 'ALL') =>
    request<DashboardResponse>(`/api/dashboard?month=${encodeURIComponent(month)}&building=${encodeURIComponent(building)}&status=${status}`),

  listFlats: () => request<FlatListResponse>('/api/flats'),
  getFlat: (id: number) => request<FlatDetailResponse>(`/api/flats/${id}`),
  createFlat: (input: FlatInput) => request<{ flat: Flat }>('/api/flats', json('POST', input)),
  updateFlat: (id: number, input: Partial<FlatInput>) =>
    request<{ flat: Flat }>(`/api/flats/${id}`, json('PATCH', input)),
  deleteFlat: (id: number) => request<{ ok: true }>(`/api/flats/${id}`, json('DELETE')),
  onboardTenant: (flatId: number, input: TenantInput) =>
    request<{ tenant: Tenant; historical_bills: RecentBill[] }>(`/api/flats/${flatId}/tenants`, json('POST', input)),
  updateTenant: (tenantId: number, input: TenantUpdateInput) =>
    request<{ tenant: Tenant }>(`/api/tenants/${tenantId}`, json('PATCH', input)),
  moveOut: (flatId: number, input: MoveOutInput) =>
    request<{ settlement: Settlement }>(`/api/flats/${flatId}/move-out`, json('POST', input)),

  billingSheet: (month: string) =>
    request<BillingSheetResponse>(`/api/billing/sheet?month=${encodeURIComponent(month)}`),
  generateBills: (input: { billing_month: string; unit_rate?: number; entries: BillGenerationEntry[] }) =>
    request<{ generated_count: number; bills: Bill[] }>('/api/billing/generate', json('POST', input)),
  deleteBill: (billId: number) =>
    request<{ ok: true; restored_meter_reading: number | null }>(`/api/billing/${billId}`, json('DELETE')),

  listPayments: (month: string, status: 'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID' = 'ALL') =>
    request<PaymentsResponse>(`/api/payments?month=${encodeURIComponent(month)}&status=${status}`),
  recordPayment: (input: { bill_id: number; amount: number; mode: 'UPI' | 'CASH' | 'BANK'; paid_at: string; note?: string }) =>
    request<{ payment: Payment; bill: { id: number; total_amount: number; paid_amount: number; balance_due: number; status: Bill['status'] } }>('/api/payments', json('POST', input)),
  deletePayment: (paymentId: number) =>
    request<{ ok: true; bill: { id: number; total_amount: number; paid_amount: number; balance_due: number; status: Bill['status'] } }>(`/api/payments/${paymentId}`, json('DELETE')),

  notificationStatus: () => request<NotificationStatus>('/api/notifications/status'),
  subscribeNotifications: (input: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ subscribed: true; subscribedCount: number }>('/api/notifications/subscribe', json('POST', input)),
  unsubscribeNotifications: (endpoint: string) =>
    request<{ ok: true; removed: boolean }>('/api/notifications/subscribe', json('DELETE', { endpoint })),
  updateNotificationPreferences: (input: Partial<NotificationPreferences>) =>
    request<{ prefs: NotificationPreferences }>('/api/notifications/prefs', json('PATCH', input)),
  testNotification: () => request<{ delivered: number; failed: number; removed: number; errors: string[] }>('/api/notifications/test', json('POST')),

  listReminders: () => request<{ reminders: CustomReminder[] }>('/api/reminders'),
  createReminder: (input: { title: string; due_date: string; repeat_monthly: boolean; flat_id?: number | null }) =>
    request<{ reminder: CustomReminder }>('/api/reminders', json('POST', input)),
  updateReminder: (id: number, input: Partial<Pick<CustomReminder, 'title' | 'due_date' | 'repeat_monthly' | 'flat_id' | 'is_done'>>) =>
    request<{ reminder: CustomReminder }>(`/api/reminders/${id}`, json('PATCH', input)),
  deleteReminder: (id: number) => request<{ ok: true }>(`/api/reminders/${id}`, json('DELETE')),

  settings: () => request<AppSettings>('/api/settings'),
  updateSettings: (input: Partial<Pick<AppSettings, 'landlord_name' | 'upi_id' | 'default_unit_rate'>>) =>
    request<AppSettings>('/api/settings', json('PATCH', input)),
  exportCsv: (year?: string) => downloadRequest(`/api/export/csv${year ? `?year=${encodeURIComponent(year)}` : ''}`),
  exportJson: () => downloadRequest('/api/export/json'),
  restoreBackup: (currentPin: string, backup: FlatLedgerBackup) =>
    request<{ restored: { flats: number; tenants: number; bills: number; payments: number } }>('/api/export/restore', json('POST', { current_pin: currentPin, backup })),
}
