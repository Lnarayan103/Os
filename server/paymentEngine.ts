import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'payments-state.json');

const MIN_AMOUNT_PAISE = 100; // ₹1.00
const MAX_AMOUNT_PAISE = 50_00_00_000; // ₹50,00,000.00
const UPI_ID_RE = /^[a-zA-Z0-9._-]{2,80}@[a-zA-Z0-9.-]{2,40}$/;
const UTR_RE = /^[a-zA-Z0-9]{8,24}$/;
const RECEIPT_RE = /^NSS-PAY-\d{4,10}$/;
const RZP_ORDER_RE = /^order_[a-zA-Z0-9]{8,40}$/;
const RZP_PAY_RE = /^pay_[a-zA-Z0-9]{8,40}$/;
const DOMAIN_RE = /^(?=.{3,120}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const EMAIL_RE = /^[^\s@<>"'`,;:\\/[\]()]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const MAX_TOTAL_RECORDS = 1000;

export type PaymentMethod = 'razorpay' | 'upi_manual';
export type PaymentStatus =
  | 'created'
  | 'pending_verification'
  | 'captured'
  | 'failed'
  | 'rejected'
  | 'refunded';

export interface PaymentConfig {
  upiId: string;
  payeeName: string;
  allowManualUpi: boolean;
  autoEmailReceipt: boolean;
  gstNote: string;
  bankEmailSyncEnabled: boolean;
  bankEmailAutoVerify: boolean;
  trustedBankDomains: string[];
}

export interface BankEmailMatchInfo {
  uid: number;
  from: string;
  domain: string;
  subject: string;
  date: string;
  matchedAmountINR: number;
  matchedAt: string;
}

export interface PaymentRecord {
  id: string;
  receipt: string;
  source: 'link' | 'checkout' | 'inquiry';
  purpose: string;
  invoiceRef: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  amountPaise: number;
  amountINR: number;
  currency: 'INR';
  method: PaymentMethod;
  status: PaymentStatus;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpayRefundId?: string;
  refundAmountINR?: number;
  refundNote?: string;
  upiUri?: string;
  utrRef?: string;
  bankEmailMatch?: BankEmailMatchInfo;
  adminNote?: string;
  createdBy: string;
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAuditEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

interface PersistedPaymentsState {
  config: PaymentConfig;
  seq: number;
  payments: PaymentRecord[];
  processedWebhookKeys: string[];
  auditLog: PaymentAuditEvent[];
}

function sanitizeDomains(input: unknown): string[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\s,;]+/)
      : [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().toLowerCase().replace(/^@/, '').replace(/^\.+/, '');
    if (clean && DOMAIN_RE.test(clean) && !out.includes(clean)) {
      out.push(clean);
    }
    if (out.length >= 20) break;
  }
  return out;
}

function defaultConfig(): PaymentConfig {
  return {
    upiId: '',
    payeeName: 'Narayan Smart Showroom',
    allowManualUpi: true,
    autoEmailReceipt: true,
    gstNote: 'All payments are accounted against GST Tax Invoices.',
    bankEmailSyncEnabled: false,
    bankEmailAutoVerify: false,
    trustedBankDomains: [],
  };
}

function emptyState(): PersistedPaymentsState {
  return {
    config: defaultConfig(),
    seq: 1,
    payments: [],
    processedWebhookKeys: [],
    auditLog: [],
  };
}

function loadState(): PersistedPaymentsState {
  try {
    if (!fs.existsSync(STATE_FILE)) return emptyState();
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedPaymentsState>;
    const baseCfg = defaultConfig();
    const domains = sanitizeDomains(raw.config?.trustedBankDomains);
    return {
      config: {
        upiId: typeof raw.config?.upiId === 'string' ? raw.config.upiId.trim().slice(0, 120) : baseCfg.upiId,
        payeeName:
          typeof raw.config?.payeeName === 'string' && raw.config.payeeName.trim()
            ? raw.config.payeeName.trim().slice(0, 80)
            : baseCfg.payeeName,
        allowManualUpi: raw.config?.allowManualUpi !== false,
        autoEmailReceipt: raw.config?.autoEmailReceipt !== false,
        gstNote: typeof raw.config?.gstNote === 'string' ? raw.config.gstNote.trim().slice(0, 180) : baseCfg.gstNote,
        bankEmailSyncEnabled: Boolean(raw.config?.bankEmailSyncEnabled),
        bankEmailAutoVerify: Boolean(raw.config?.bankEmailAutoVerify && domains.length > 0),
        trustedBankDomains: domains,
      },
      seq: typeof raw.seq === 'number' && Number.isInteger(raw.seq) && raw.seq >= 1 ? raw.seq : 1,
      payments: Array.isArray(raw.payments) ? raw.payments : [],
      processedWebhookKeys: Array.isArray(raw.processedWebhookKeys) ? raw.processedWebhookKeys.slice(-200) : [],
      auditLog: Array.isArray(raw.auditLog) ? raw.auditLog.slice(0, 150) : [],
    };
  } catch {
    return emptyState();
  }
}

let state: PersistedPaymentsState = loadState();

function persist(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpFile = `${STATE_FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(DATA_DIR, 0o700);
    fs.chmodSync(tmpFile, 0o600);
  } catch {
    // Ignore chmod error if unsupported
  }
  fs.renameSync(tmpFile, STATE_FILE);
}

function prunePaymentRecords(): void {
  if (state.payments.length <= MAX_TOTAL_RECORDS) return;
  // Never evict finalized or awaiting-review financial records; only prune oldest abandoned intents.
  const keep: PaymentRecord[] = [];
  const disposable: PaymentRecord[] = [];
  for (const p of state.payments) {
    if (p.status === 'captured' || p.status === 'pending_verification' || p.status === 'refunded') {
      keep.push(p);
    } else {
      disposable.push(p);
    }
  }
  const remainingSlots = Math.max(0, MAX_TOTAL_RECORDS - keep.length);
  const keptDisposable = new Set(disposable.slice(0, remainingSlots).map((p) => p.id));
  state.payments = state.payments.filter(
    (p) =>
      p.status === 'captured' ||
      p.status === 'pending_verification' ||
      p.status === 'refunded' ||
      keptDisposable.has(p.id)
  );
}

function validateOptionalEmail(raw: string): string {
  const clean = safeStr(raw, 160);
  if (!clean) return '';
  if (!EMAIL_RE.test(clean)) {
    throw new Error('Enter a valid email address.');
  }
  return clean;
}

function maskUtr(utr: string | undefined): string {
  if (!utr) return '';
  if (utr.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, utr.length - 4))}${utr.slice(-4)}`;
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\0]+/g, ' ').trim().slice(0, maxLen);
}

function pushAudit(actor: string, action: string, detail: string): void {
  state.auditLog.unshift({
    id: `paud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    at: new Date().toISOString(),
    actor: safeStr(actor, 100) || 'system',
    action: safeStr(action, 60),
    detail: safeStr(detail, 260),
  });
  if (state.auditLog.length > 150) state.auditLog = state.auditLog.slice(0, 150);
}

function nextReceipt(): string {
  const num = state.seq;
  state.seq += 1;
  return `NSS-PAY-${String(num).padStart(4, '0')}`;
}

function timingSafeHexMatch(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function getRazorpayEnv() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  return { keyId, keySecret, webhookSecret };
}

export function isRazorpayConfigured(): boolean {
  const { keyId, keySecret } = getRazorpayEnv();
  return Boolean(keyId && keySecret);
}

function getRazorpayAuthHeader(): string {
  const { keyId, keySecret } = getRazorpayEnv();
  if (!keyId || !keySecret) {
    throw new Error('Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server secrets.');
  }
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
}

function maskKeyId(keyId: string): string {
  if (!keyId) return '';
  if (keyId.length <= 10) return '****';
  return `${keyId.slice(0, 10)}...${keyId.slice(-4)}`;
}

export function parseAmountToPaise(rawAmountINR: unknown): number {
  const num = Number(rawAmountINR);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Enter a valid positive payment amount in INR.');
  }
  const paise = Math.round(num * 100);
  if (paise < MIN_AMOUNT_PAISE) {
    throw new Error('Minimum payment amount is ₹1.00.');
  }
  if (paise > MAX_AMOUNT_PAISE) {
    throw new Error('Maximum single online payment amount is ₹50,00,000.00.');
  }
  return paise;
}

export function resolveEffectiveUpiId(fallbackUpiId?: string): string {
  const candidate = (state.config.upiId || fallbackUpiId || '').trim();
  return UPI_ID_RE.test(candidate) ? candidate : '';
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountINR: number;
  note: string;
  receipt: string;
}): string {
  const sp = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName.slice(0, 50),
    am: params.amountINR.toFixed(2),
    cu: 'INR',
    tn: `${params.receipt} ${params.note}`.trim().slice(0, 50),
    tr: params.receipt,
  });
  return `upi://pay?${sp.toString()}`;
}

function maskCustomerName(name: string): string {
  const clean = name.trim();
  if (!clean) return 'Valued Customer';
  return clean.split(/\s+/)[0].slice(0, 24);
}

export function getPublicPaymentConfig(fallbackUpiId?: string, fallbackBusinessName?: string) {
  const { keyId } = getRazorpayEnv();
  const razorpayEnabled = isRazorpayConfigured();
  const upiId = resolveEffectiveUpiId(fallbackUpiId);
  const upiEnabled = Boolean(state.config.allowManualUpi && upiId);
  return {
    razorpayEnabled,
    keyId: razorpayEnabled ? keyId : '',
    upiEnabled,
    upiId: upiEnabled ? upiId : '',
    payeeName: state.config.payeeName || fallbackBusinessName || 'Narayan Smart Showroom',
    gstNote: state.config.gstNote,
    currency: 'INR' as const,
    minAmountINR: 1,
    maxAmountINR: 5000000,
  };
}

export function updatePaymentConfig(input: Record<string, unknown>, actor: string): PaymentConfig {
  const rawUpi = safeStr(input.upiId, 120);
  if (rawUpi && !UPI_ID_RE.test(rawUpi)) {
    throw new Error('Enter a valid UPI ID (for example: showroom@okaxis).');
  }
  const payeeName = safeStr(input.payeeName, 80) || state.config.payeeName || 'Narayan Smart Showroom';
  const gstNote = safeStr(input.gstNote, 180);
  const trustedBankDomains =
    input.trustedBankDomains !== undefined
      ? sanitizeDomains(input.trustedBankDomains)
      : state.config.trustedBankDomains;
  const bankEmailSyncEnabled =
    input.bankEmailSyncEnabled !== undefined
      ? Boolean(input.bankEmailSyncEnabled)
      : state.config.bankEmailSyncEnabled;
  const requestedAutoVerify =
    input.bankEmailAutoVerify !== undefined
      ? Boolean(input.bankEmailAutoVerify)
      : state.config.bankEmailAutoVerify;
  if (requestedAutoVerify && trustedBankDomains.length === 0) {
    throw new Error('Add at least one trusted bank sender domain (e.g. hdfcbank.net) before enabling auto-verify.');
  }

  state.config = {
    upiId: rawUpi,
    payeeName,
    allowManualUpi: input.allowManualUpi !== false,
    autoEmailReceipt: input.autoEmailReceipt !== false,
    gstNote: gstNote || defaultConfig().gstNote,
    bankEmailSyncEnabled,
    bankEmailAutoVerify: requestedAutoVerify && trustedBankDomains.length > 0,
    trustedBankDomains,
  };
  pushAudit(
    actor,
    'config.updated',
    `Updated payment settings (UPI: ${rawUpi || 'not set'}, bankEmailSync: ${bankEmailSyncEnabled}, autoVerify: ${state.config.bankEmailAutoVerify})`
  );
  persist();
  return state.config;
}

export function getPublicPaymentRequest(receipt: string, fallbackUpiId?: string) {
  const clean = receipt.trim().toUpperCase();
  if (!RECEIPT_RE.test(clean)) return null;
  const rec = state.payments.find((p) => p.receipt === clean);
  if (!rec) return null;
  const effectiveUpi = resolveEffectiveUpiId(fallbackUpiId);
  const upiUri =
    effectiveUpi && state.config.allowManualUpi
      ? rec.upiUri ||
        buildUpiUri({
          upiId: effectiveUpi,
          payeeName: state.config.payeeName,
          amountINR: rec.amountINR,
          note: rec.purpose,
          receipt: rec.receipt,
        })
      : '';
  return {
    receipt: rec.receipt,
    purpose: rec.purpose,
    invoiceRef: rec.invoiceRef,
    customerFirstName: maskCustomerName(rec.customerName),
    amountINR: rec.amountINR,
    amountPaise: rec.amountPaise,
    currency: rec.currency,
    status: rec.status,
    method: rec.method,
    razorpayOrderId: '',
    upiUri,
    upiId: upiUri ? effectiveUpi : '',
    utrRef: maskUtr(rec.utrRef),
    createdAt: rec.createdAt,
  };
}

// ── Razorpay REST Helpers ───────────────────────────────────────────────────
async function razorpayFetch<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`https://api.razorpay.com/v1${endpoint}`, {
      ...init,
      headers: {
        Authorization: getRazorpayAuthHeader(),
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Unexpected Razorpay response (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      const errDesc =
        (data as { error?: { description?: string } })?.error?.description ||
        `Razorpay API error (HTTP ${res.status}).`;
      throw new Error(errDesc);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function testRazorpayConnection(): Promise<{
  ok: boolean;
  mode: 'live' | 'test';
  keyPreview: string;
}> {
  const { keyId } = getRazorpayEnv();
  if (!isRazorpayConfigured()) {
    throw new Error('Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server environment secrets first.');
  }
  await razorpayFetch<{ entity?: string }>('/orders?count=1');
  return {
    ok: true,
    mode: keyId.startsWith('rzp_live_') ? 'live' : 'test',
    keyPreview: maskKeyId(keyId),
  };
}

async function createRemoteRazorpayOrder(params: {
  amountPaise: number;
  receipt: string;
  purpose: string;
  invoiceRef: string;
  customerEmail: string;
}): Promise<string> {
  const res = await razorpayFetch<{ id: string }>('/orders', {
    method: 'POST',
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      notes: {
        purpose: params.purpose.slice(0, 120),
        invoiceRef: params.invoiceRef.slice(0, 60),
        customerEmail: params.customerEmail.slice(0, 120),
      },
    }),
  });
  if (!res.id || !RZP_ORDER_RE.test(res.id)) {
    throw new Error('Razorpay did not return a valid order ID.');
  }
  return res.id;
}

// ── Create Shareable Payment Link (Admin / Staff) ───────────────────────────
export async function createAdminPaymentLink(
  input: Record<string, unknown>,
  actor: string,
  fallbackUpiId?: string
): Promise<PaymentRecord> {
  const amountPaise = parseAmountToPaise(input.amountINR);
  const amountINR = Number((amountPaise / 100).toFixed(2));
  const purpose = safeStr(input.purpose, 140) || 'Showroom Order Payment';
  const invoiceRef = safeStr(input.invoiceRef, 60);
  const customerName = safeStr(input.customerName, 100);
  const customerEmail = validateOptionalEmail(typeof input.customerEmail === 'string' ? input.customerEmail : '');
  const customerPhone = safeStr(input.customerPhone, 24);
  const requestedMethod: PaymentMethod = input.method === 'razorpay' ? 'razorpay' : 'upi_manual';
  const effectiveUpi = resolveEffectiveUpiId(fallbackUpiId);
  const method: PaymentMethod =
    requestedMethod === 'razorpay' && isRazorpayConfigured()
      ? 'razorpay'
      : isRazorpayConfigured() && !effectiveUpi
        ? 'razorpay'
        : 'upi_manual';

  const receipt = nextReceipt();
  const now = new Date().toISOString();
  let razorpayOrderId: string | undefined;
  if (isRazorpayConfigured()) {
    try {
      razorpayOrderId = await createRemoteRazorpayOrder({
        amountPaise,
        receipt,
        purpose,
        invoiceRef,
        customerEmail,
      });
    } catch {
      if (method === 'razorpay') {
        throw new Error('Failed to create Razorpay order. Verify API keys in Payment Gateway settings.');
      }
    }
  }

  const upiUri =
    effectiveUpi && state.config.allowManualUpi
      ? buildUpiUri({
          upiId: effectiveUpi,
          payeeName: state.config.payeeName,
          amountINR,
          note: purpose,
          receipt,
        })
      : undefined;

  const record: PaymentRecord = {
    id: `pay_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    receipt,
    source: 'link',
    purpose,
    invoiceRef,
    customerName,
    customerEmail,
    customerPhone,
    amountPaise,
    amountINR,
    currency: 'INR',
    method,
    status: 'created',
    razorpayOrderId,
    upiUri,
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
  };

  state.payments.unshift(record);
  prunePaymentRecords();
  pushAudit(actor, 'link.created', `Created payment link ${receipt} for ₹${amountINR.toFixed(2)}`);
  persist();
  return record;
}

// ── Customer Checkout: Create Order / Payment Intent ────────────────────────
export async function createCheckoutOrder(
  input: Record<string, unknown>,
  fallbackUpiId?: string
): Promise<{
  mode: PaymentMethod;
  payment: PaymentRecord;
  keyId: string;
  upiId: string;
  payeeName: string;
}> {
  const { keyId } = getRazorpayEnv();
  const requestedMethod: PaymentMethod = input.method === 'upi_manual' ? 'upi_manual' : 'razorpay';
  const existingReceipt = safeStr(input.receipt, 32).toUpperCase();
  const effectiveUpi = resolveEffectiveUpiId(fallbackUpiId);

  // If paying an existing server-created payment link, strictly reuse its server-stored amount!
  if (existingReceipt) {
    if (!RECEIPT_RE.test(existingReceipt)) {
      throw new Error('Invalid payment receipt reference.');
    }
    const existing = state.payments.find((p) => p.receipt === existingReceipt);
    if (!existing) {
      throw new Error('Payment link not found.');
    }
    if (
      existing.status === 'captured' ||
      existing.status === 'refunded' ||
      existing.status === 'pending_verification'
    ) {
      throw new Error(`This payment (${existing.receipt}) is already ${existing.status.replace('_', ' ')}.`);
    }
    if (requestedMethod === 'razorpay') {
      if (!isRazorpayConfigured()) {
        throw new Error('Online Razorpay checkout is not enabled yet. Please use UPI QR payment.');
      }
      if (!existing.razorpayOrderId) {
        existing.razorpayOrderId = await createRemoteRazorpayOrder({
          amountPaise: existing.amountPaise,
          receipt: existing.receipt,
          purpose: existing.purpose,
          invoiceRef: existing.invoiceRef,
          customerEmail: existing.customerEmail,
        });
      }
      existing.method = 'razorpay';
      existing.updatedAt = new Date().toISOString();
      persist();
      return {
        mode: 'razorpay',
        payment: existing,
        keyId,
        upiId: effectiveUpi,
        payeeName: state.config.payeeName,
      };
    }

    if (!effectiveUpi || !state.config.allowManualUpi) {
      throw new Error('Direct UPI QR payment is not configured yet. Please contact the showroom.');
    }
    if (!existing.upiUri) {
      existing.upiUri = buildUpiUri({
        upiId: effectiveUpi,
        payeeName: state.config.payeeName,
        amountINR: existing.amountINR,
        note: existing.purpose,
        receipt: existing.receipt,
      });
    }
    existing.method = 'upi_manual';
    existing.updatedAt = new Date().toISOString();
    persist();
    return {
      mode: 'upi_manual',
      payment: existing,
      keyId: '',
      upiId: effectiveUpi,
      payeeName: state.config.payeeName,
    };
  }

  // Brand new customer checkout intent
  const amountPaise = parseAmountToPaise(input.amountINR);
  const amountINR = Number((amountPaise / 100).toFixed(2));
  const purpose = safeStr(input.purpose, 140) || 'Showroom Payment';
  const invoiceRef = safeStr(input.invoiceRef, 60);
  const customerName = safeStr(input.customerName, 100);
  const customerEmail = validateOptionalEmail(typeof input.customerEmail === 'string' ? input.customerEmail : '');
  const customerPhone = safeStr(input.customerPhone, 24);
  if (!customerName) {
    throw new Error('Please enter your name.');
  }

  if (requestedMethod === 'razorpay' && !isRazorpayConfigured()) {
    throw new Error('Razorpay checkout is not configured yet. Choose UPI QR or ask the showroom owner to enable Razorpay.');
  }
  if (requestedMethod === 'upi_manual' && (!effectiveUpi || !state.config.allowManualUpi)) {
    throw new Error('Direct UPI QR is not configured yet. Set a UPI ID in Admin ERP -> Payment Gateway.');
  }

  const receipt = nextReceipt();
  const now = new Date().toISOString();
  let razorpayOrderId: string | undefined;
  let upiUri: string | undefined;

  if (requestedMethod === 'razorpay') {
    razorpayOrderId = await createRemoteRazorpayOrder({
      amountPaise,
      receipt,
      purpose,
      invoiceRef,
      customerEmail,
    });
  } else {
    upiUri = buildUpiUri({
      upiId: effectiveUpi,
      payeeName: state.config.payeeName,
      amountINR,
      note: purpose,
      receipt,
    });
  }

  const record: PaymentRecord = {
    id: `pay_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    receipt,
    source: 'checkout',
    purpose,
    invoiceRef,
    customerName,
    customerEmail,
    customerPhone,
    amountPaise,
    amountINR,
    currency: 'INR',
    method: requestedMethod,
    status: 'created',
    razorpayOrderId,
    upiUri,
    createdBy: customerEmail || 'customer',
    createdAt: now,
    updatedAt: now,
  };

  state.payments.unshift(record);
  prunePaymentRecords();
  pushAudit(record.createdBy, 'checkout.created', `Started ${requestedMethod} payment ${receipt} (₹${amountINR.toFixed(2)})`);
  persist();

  return {
    mode: requestedMethod,
    payment: record,
    keyId: requestedMethod === 'razorpay' ? keyId : '',
    upiId: requestedMethod === 'upi_manual' ? effectiveUpi : '',
    payeeName: state.config.payeeName,
  };
}

// ── Verify Razorpay Payment (HMAC-SHA256 + Authoritative Server Fetch) ──────
export async function verifyRazorpayPayment(input: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<PaymentRecord> {
  const { keySecret } = getRazorpayEnv();
  if (!keySecret) {
    throw new Error('Razorpay secret is not configured on the server.');
  }
  const orderId = safeStr(input.razorpay_order_id, 60);
  const paymentId = safeStr(input.razorpay_payment_id, 60);
  const signature = safeStr(input.razorpay_signature, 128).toLowerCase();

  if (!RZP_ORDER_RE.test(orderId) || !RZP_PAY_RE.test(paymentId) || !/^[0-9a-f]{64}$/.test(signature)) {
    throw new Error('Invalid Razorpay verification parameters.');
  }

  const record = state.payments.find((p) => p.razorpayOrderId === orderId);
  if (!record) {
    throw new Error('Matching payment order not found.');
  }
  if (record.status === 'captured') {
    if (record.razorpayPaymentId === paymentId) return record;
    throw new Error('This order has already been paid with a different transaction.');
  }
  if (record.status === 'refunded') {
    throw new Error('This payment has already been refunded.');
  }

  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`, 'utf8')
    .digest('hex');

  if (!timingSafeHexMatch(signature, expectedSig)) {
    pushAudit('razorpay-verify', 'payment.sig_mismatch', `Signature mismatch for ${record.receipt}`);
    persist();
    throw new Error('Payment signature verification failed.');
  }

  // Authoritative server-side confirmation from Razorpay REST API
  const remote = await razorpayFetch<{
    id: string;
    order_id: string;
    amount: number;
    currency: string;
    status: string;
  }>(`/payments/${encodeURIComponent(paymentId)}`);

  if (remote.order_id !== orderId || remote.currency !== 'INR' || remote.amount !== record.amountPaise) {
    throw new Error('Razorpay payment amount or order does not match.');
  }
  if (remote.status !== 'captured' && remote.status !== 'authorized') {
    record.status = remote.status === 'failed' ? 'failed' : 'pending_verification';
    record.updatedAt = new Date().toISOString();
    persist();
    throw new Error(`Payment status is "${remote.status}". Please wait or contact support.`);
  }

  record.status = 'captured';
  record.razorpayPaymentId = paymentId;
  record.verifiedBy = 'razorpay_hmac_api';
  record.verifiedAt = new Date().toISOString();
  record.updatedAt = record.verifiedAt;
  pushAudit('razorpay', 'payment.captured', `Verified ${record.receipt} (${paymentId}) for ₹${record.amountINR.toFixed(2)}`);
  persist();
  return record;
}

// ── Submit Manual UPI UTR (strictly enters pending_verification) ────────────
export function submitUpiReference(input: {
  receipt: string;
  utrRef: string;
  customerEmail?: string;
}): PaymentRecord {
  const receipt = safeStr(input.receipt, 32).toUpperCase();
  const utrRef = safeStr(input.utrRef, 32).toUpperCase();
  if (!RECEIPT_RE.test(receipt)) {
    throw new Error('Invalid payment receipt number.');
  }
  if (!UTR_RE.test(utrRef)) {
    throw new Error('Enter a valid 8–24 character UPI UTR / transaction reference number.');
  }
  const record = state.payments.find((p) => p.receipt === receipt);
  if (!record) {
    throw new Error('Payment request not found.');
  }
  if (
    record.status === 'captured' ||
    record.status === 'refunded' ||
    record.status === 'pending_verification'
  ) {
    throw new Error(`Payment ${receipt} is already ${record.status.replace('_', ' ')}.`);
  }
  const duplicateUtr = state.payments.find(
    (p) => p.id !== record.id && p.utrRef === utrRef && p.status !== 'rejected'
  );
  if (duplicateUtr) {
    throw new Error('This UTR reference has already been submitted for another payment.');
  }

  record.utrRef = utrRef;
  if (input.customerEmail && !record.customerEmail) {
    record.customerEmail = validateOptionalEmail(input.customerEmail);
  }
  record.status = 'pending_verification';
  record.updatedAt = new Date().toISOString();
  pushAudit(record.customerEmail || 'customer', 'upi.utr_submitted', `${record.receipt} UTR ${utrRef} awaiting Owner verification`);
  persist();
  return record;
}

// ── Owner Manual Verification / Rejection ───────────────────────────────────
export function verifyManualPayment(
  id: string,
  decision: 'captured' | 'rejected',
  actor: string,
  note?: string
): PaymentRecord {
  const record = state.payments.find((p) => p.id === id);
  if (!record) throw new Error('Payment record not found.');
  if (record.status === 'captured' || record.status === 'refunded') {
    throw new Error(`Cannot change payment that is already ${record.status}.`);
  }
  if (decision === 'captured' && record.status !== 'pending_verification' && !safeStr(note, 260)) {
    throw new Error('Add a verification note when manually confirming a payment without a submitted UTR.');
  }
  record.status = decision;
  record.adminNote = safeStr(note, 260) || (decision === 'captured' ? 'Confirmed in bank/UPI statement' : 'Rejected by Owner');
  record.verifiedBy = actor;
  record.verifiedAt = new Date().toISOString();
  record.updatedAt = record.verifiedAt;
  pushAudit(actor, `manual.${decision}`, `${record.receipt} (₹${record.amountINR.toFixed(2)}) — ${record.adminNote}`);
  persist();
  return record;
}

// ── Owner Refund (Real Razorpay Refund API or Manual Status Update) ─────────
export async function issuePaymentRefund(
  id: string,
  amountINR: number | undefined,
  note: string,
  actor: string
): Promise<PaymentRecord> {
  const record = state.payments.find((p) => p.id === id);
  if (!record) throw new Error('Payment record not found.');
  if (record.status !== 'captured') {
    throw new Error('Only captured/verified payments can be refunded.');
  }
  const refundPaise =
    amountINR !== undefined && Number(amountINR) > 0 ? parseAmountToPaise(amountINR) : record.amountPaise;
  if (refundPaise > record.amountPaise) {
    throw new Error('Refund amount cannot exceed the original payment amount.');
  }
  const cleanNote = safeStr(note, 200) || 'Customer refund issued by Owner';

  if (record.method === 'razorpay' && record.razorpayPaymentId) {
    const res = await razorpayFetch<{ id: string }>(`/payments/${encodeURIComponent(record.razorpayPaymentId)}/refund`, {
      method: 'POST',
      body: JSON.stringify({
        amount: refundPaise,
        notes: { receipt: record.receipt, reason: cleanNote, issuedBy: actor },
      }),
    });
    record.razorpayRefundId = res.id;
  }

  record.status = 'refunded';
  record.refundAmountINR = Number((refundPaise / 100).toFixed(2));
  record.refundNote = cleanNote;
  record.updatedAt = new Date().toISOString();
  pushAudit(actor, 'payment.refunded', `${record.receipt} refunded ₹${record.refundAmountINR.toFixed(2)} — ${cleanNote}`);
  persist();
  return record;
}

// ── Razorpay Webhook Handler (Raw Body HMAC-SHA256) ─────────────────────────
export function handleRazorpayWebhook(rawBody: Buffer, signatureHeader: string | undefined): {
  ok: boolean;
  ignored?: boolean;
  event?: string;
} {
  const { webhookSecret } = getRazorpayEnv();
  if (!webhookSecret) {
    throw new Error('RAZORPAY_WEBHOOK_SECRET is not configured.');
  }
  const sig = (signatureHeader || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sig)) {
    throw new Error('Missing or invalid webhook signature header.');
  }
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  if (!timingSafeHexMatch(sig, expected)) {
    throw new Error('Webhook signature verification failed.');
  }

  const payload = JSON.parse(rawBody.toString('utf8')) as {
    event?: string;
    payload?: {
      payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } };
      refund?: { entity?: { id?: string; payment_id?: string; amount?: number } };
    };
  };

  const event = String(payload.event || '');
  const payEntity = payload.payload?.payment?.entity;
  const refundEntity = payload.payload?.refund?.entity;
  const dedupeKey = `${event}:${payEntity?.id || refundEntity?.id || ''}:${payEntity?.status || ''}`;
  if (state.processedWebhookKeys.includes(dedupeKey)) {
    return { ok: true, ignored: true, event };
  }

  if (payEntity?.order_id) {
    const rec = state.payments.find((p) => p.razorpayOrderId === payEntity.order_id);
    if (rec && payEntity.currency === 'INR' && payEntity.amount === rec.amountPaise) {
      if (event === 'payment.captured' || event === 'order.paid') {
        if (rec.status !== 'captured' && rec.status !== 'refunded') {
          rec.status = 'captured';
          rec.razorpayPaymentId = payEntity.id || rec.razorpayPaymentId;
          rec.verifiedBy = 'razorpay_webhook';
          rec.verifiedAt = new Date().toISOString();
          rec.updatedAt = rec.verifiedAt;
          pushAudit('webhook', event, `${rec.receipt} confirmed captured via webhook`);
        }
      } else if (event === 'payment.failed' && rec.status !== 'captured' && rec.status !== 'refunded') {
        rec.status = 'failed';
        rec.updatedAt = new Date().toISOString();
        pushAudit('webhook', event, `${rec.receipt} marked failed via webhook`);
      }
    }
  }

  if (event === 'refund.processed' && refundEntity?.payment_id) {
    const rec = state.payments.find((p) => p.razorpayPaymentId === refundEntity.payment_id);
    if (rec && rec.status !== 'refunded') {
      const refPaise =
        typeof refundEntity.amount === 'number' && Number.isFinite(refundEntity.amount) && refundEntity.amount > 0
          ? Math.min(rec.amountPaise, Math.round(refundEntity.amount))
          : rec.amountPaise;
      rec.status = 'refunded';
      rec.razorpayRefundId = refundEntity.id || rec.razorpayRefundId;
      rec.refundAmountINR = Number((refPaise / 100).toFixed(2));
      rec.updatedAt = new Date().toISOString();
      pushAudit('webhook', event, `${rec.receipt} refund confirmed via webhook`);
    }
  }

  state.processedWebhookKeys.push(dedupeKey);
  if (state.processedWebhookKeys.length > 200) {
    state.processedWebhookKeys = state.processedWebhookKeys.slice(-200);
  }
  persist();
  return { ok: true, event };
}

export function shouldAutoEmailReceipt(): boolean {
  return state.config.autoEmailReceipt;
}

// ── IMAP Bank Credit Alert Reconciliation (Strict 5-Point Match) ────────────
function domainMatchesAllowlist(fromDomain: string, allowlist: string[]): boolean {
  const clean = fromDomain.trim().toLowerCase();
  if (!clean) return false;
  return allowlist.some((allowed) => clean === allowed || clean.endsWith(`.${allowed}`));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractAmountsPaise(text: string): number[] {
  const found: number[] = [];
  const re = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi;
  const balancePrefixRe = /(?:avl|avail|available|closing|opening|clear|bal|balance|limit)\s*(?:bal|balance|amt|amount)?\s*[:\-]?\s*$/i;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    // Ignore available/closing balance figures so they can never match a smaller credit payment
    const prefix = text.slice(Math.max(0, match.index - 28), match.index);
    if (balancePrefixRe.test(prefix)) continue;
    const cleaned = match[1].replace(/,/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0 && num <= 50_00_000) {
      found.push(Math.round(num * 100));
    }
  }
  return found;
}

export function reconcilePendingPaymentsWithEmails(
  emails: Array<{
    uid: number;
    fromAddress: string;
    fromDomain: string;
    subject: string;
    date: string;
    text: string;
  }>,
  actor: string
): {
  scannedEmails: number;
  autoVerified: PaymentRecord[];
  suggested: PaymentRecord[];
  checkedAt: string;
} {
  const allowlist = state.config.trustedBankDomains;
  if (allowlist.length === 0) {
    throw new Error(
      'Add at least one trusted bank sender domain (e.g. hdfcbank.net, icicibank.com) in Gateway Setup before scanning emails.'
    );
  }

  const autoVerify = Boolean(state.config.bankEmailAutoVerify && allowlist.length > 0);
  const pending = state.payments.filter((p) => p.status === 'pending_verification' && Boolean(p.utrRef));
  const autoVerified: PaymentRecord[] = [];
  const suggested: PaymentRecord[] = [];
  const usedUids = new Set<number>();
  const now = new Date().toISOString();

  const creditRe = /\b(credited|credit alert|has been credited|payment received|amount received|deposited)\b/i;
  const rejectRe =
    /\b(debited|failed|reversed|declined|unsuccessful|refunded|cancelled|not received|yet to receive|pending)\b/i;

  for (const payment of pending) {
    const utr = String(payment.utrRef || '').trim();
    if (!utr) continue;
    const utrWordRe = new RegExp(`(?<![A-Z0-9])${escapeRegExp(utr)}(?![A-Z0-9])`, 'i');
    const createdMs = Date.parse(payment.createdAt) || 0;

    for (const email of emails) {
      if (usedUids.has(email.uid)) continue;
      // 1. Strict sender domain allowlist check
      if (!domainMatchesAllowlist(email.fromDomain, allowlist)) continue;
      // 2. Require parseable timestamp not predating payment creation by more than 5 minutes
      const emailMs = Date.parse(email.date);
      if (!Number.isFinite(emailMs) || emailMs <= 0) continue;
      if (createdMs > 0 && emailMs < createdMs - 5 * 60_000) continue;

      const haystack = `${email.subject} ${email.text}`;
      // 3. Credit intent only (ignore debit / failure / reversal / not-received alerts)
      if (!creditRe.test(haystack) || rejectRe.test(haystack)) continue;
      // 4. Exact UTR reference match
      if (!utrWordRe.test(haystack)) continue;
      // 5. Exact integer paise amount match (excluding balance figures)
      const amounts = extractAmountsPaise(haystack);
      if (!amounts.includes(payment.amountPaise)) continue;

      usedUids.add(email.uid);
      payment.bankEmailMatch = {
        uid: email.uid,
        from: safeStr(email.fromAddress, 160),
        domain: safeStr(email.fromDomain, 100),
        subject: safeStr(email.subject, 180),
        date: email.date,
        matchedAmountINR: payment.amountINR,
        matchedAt: now,
      };
      payment.updatedAt = now;

      if (autoVerify) {
        payment.status = 'captured';
        payment.verifiedBy = 'imap_bank_alert';
        payment.verifiedAt = now;
        payment.adminNote = `Auto-verified via bank email from ${email.fromDomain}`;
        pushAudit(
          actor,
          'imap.auto_verified',
          `${payment.receipt} (UTR ${utr}, ₹${payment.amountINR.toFixed(2)}) matched bank email from ${email.fromDomain}`
        );
        autoVerified.push(payment);
      } else {
        pushAudit(
          actor,
          'imap.match_suggested',
          `${payment.receipt} (UTR ${utr}) matched bank email from ${email.fromDomain} — awaiting 1-click confirm`
        );
        suggested.push(payment);
      }
      break;
    }
  }

  if (autoVerified.length > 0 || suggested.length > 0) {
    persist();
  }

  return {
    scannedEmails: emails.length,
    autoVerified,
    suggested,
    checkedAt: now,
  };
}

export function getAdminPaymentsOverview(fallbackUpiId?: string) {
  const { keyId, keySecret, webhookSecret } = getRazorpayEnv();
  const todayStr = new Date().toISOString().slice(0, 10);

  let capturedTotalINR = 0;
  let capturedTodayINR = 0;
  let pendingCount = 0;
  let refundedTotalINR = 0;
  let failedCount = 0;

  for (const p of state.payments) {
    if (p.status === 'captured') {
      capturedTotalINR += p.amountINR;
      if ((p.verifiedAt || p.createdAt).startsWith(todayStr)) {
        capturedTodayINR += p.amountINR;
      }
    } else if (p.status === 'pending_verification') {
      pendingCount += 1;
    } else if (p.status === 'refunded') {
      refundedTotalINR += p.refundAmountINR ?? p.amountINR;
    } else if (p.status === 'failed' || p.status === 'rejected') {
      failedCount += 1;
    }
  }

  return {
    summary: {
      capturedTotalINR: Number(capturedTotalINR.toFixed(2)),
      capturedTodayINR: Number(capturedTodayINR.toFixed(2)),
      pendingCount,
      refundedTotalINR: Number(refundedTotalINR.toFixed(2)),
      failedCount,
      totalCount: state.payments.length,
    },
    envStatus: {
      razorpayConfigured: Boolean(keyId && keySecret),
      razorpayMode: keyId.startsWith('rzp_live_') ? 'live' : keyId ? 'test' : 'unconfigured',
      keyIdPreview: maskKeyId(keyId),
      webhookConfigured: Boolean(webhookSecret),
      missingVars: [
        !keyId ? 'RAZORPAY_KEY_ID' : '',
        !keySecret ? 'RAZORPAY_KEY_SECRET' : '',
        !webhookSecret ? 'RAZORPAY_WEBHOOK_SECRET' : '',
      ].filter(Boolean),
    },
    config: state.config,
    effectiveUpiId: resolveEffectiveUpiId(fallbackUpiId),
    payments: state.payments.slice(0, 200),
    auditLog: state.auditLog.slice(0, 50),
  };
}
