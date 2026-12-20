import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import 'dotenv/config';
import {
  buildOpenApiSpec,
  createAccessToken,
  createApprovalRequest,
  deleteService,
  getAdminMcpState,
  getAllServices,
  getApprovalById,
  getPublicShowroomData,
  getSnapshot,
  handleMcpRpc,
  hasScope,
  resolveApproval,
  revokeAccessToken,
  sanitizeScopes,
  updateLiveSnapshot,
  updatePublicProfile,
  upsertService,
  verifyAccessToken,
  type AuthenticatedTokenCaller,
  type McpScope,
} from './server/mcpEngine.ts';
import {
  getSmtpStatus,
  isSmtpConfigured,
  isValidEmail,
  sendDirectShowroomEmail,
  sendInquiryReplyEmail,
  sendNewInquiryEmails,
  sendPaymentReceiptEmail,
  sendTestSmtpEmail,
  updateSmtpPrefs,
  verifySmtpConnection,
} from './server/smtpEngine.ts';
import {
  createAdminPaymentLink,
  createCheckoutOrder,
  getAdminPaymentsOverview,
  getPublicPaymentConfig,
  getPublicPaymentRequest,
  handleRazorpayWebhook,
  issuePaymentRefund,
  reconcilePendingPaymentsWithEmails,
  shouldAutoEmailReceipt,
  submitUpiReference,
  testRazorpayConnection,
  updatePaymentConfig,
  verifyManualPayment,
  verifyRazorpayPayment,
} from './server/paymentEngine.ts';
import {
  connectMqttBroker,
  disconnectMqttBroker,
  fetchBankCreditAlertCandidates,
  fetchRecentImapMessages,
  getImapStatus,
  getMqttStatus,
  initMqttIfConfigured,
  onMqttEvent,
  publishMqttCommand,
  verifyImapConnection,
} from './server/imapMqttEngine.ts';
import {
  checkNtpSync,
  getAllowedNtpServers,
  inspectTlsEndpoint,
  runDnsLookup,
} from './server/netDiagEngine.ts';
import {
  createGatewayToken,
  createInfraTask,
  decideInfraTask,
  getApprovedTasksForGateway,
  getInfraState,
  recordGatewayHeartbeat,
  reportGatewayTaskResult,
  revokeGatewayToken,
  verifyGatewayToken,
  type InfraTaskAction,
} from './server/infraGatewayEngine.ts';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
  authDomain?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  token: string;
  role: 'owner' | 'manager' | 'cashier' | 'customer';
  active: boolean;
}

const verifiedUsers = new WeakMap<Request, VerifiedUser>();

function getReqUser(req: Request): VerifiedUser {
  const user = verifiedUsers.get(req);
  if (!user) throw new Error('Authenticated user missing from request context.');
  return user;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const BOOTSTRAPPED_OWNER_EMAIL = 'laxminarayan34939@gmail.com';
const VALID_INQUIRY_STATUSES = new Set(['new', 'contacted', 'quoted', 'closed']);

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
if (!fs.existsSync(configPath)) {
  throw new Error('Missing firebase-applet-config.json. Complete Firebase setup before starting the server.');
}
const fbConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  fbConfig.projectId
)}/databases/${encodeURIComponent(fbConfig.firestoreDatabaseId)}/documents`;
const AUTH_LOOKUP_URL = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
  fbConfig.apiKey
)}`;

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function makeDocId(prefix: string): string {
  const rand = crypto.randomBytes(5).toString('hex');
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function decodeFirestoreValue(value: Record<string, unknown> | undefined): unknown {
  if (!value) return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    const arr = (value.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return arr.map((v) => decodeFirestoreValue(v));
  }
  if ('mapValue' in value) {
    const fields = (value.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeDocument(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (doc.name) {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFields(obj: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const fields: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = encodeFirestoreValue(v);
  }
  return fields;
}

async function firestoreGet(docPath: string, token: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore read failed (${res.status}): ${body.slice(0, 200)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return decodeDocument((await res.json()) as { name?: string; fields?: Record<string, Record<string, unknown>> });
}

async function firestoreList(collectionId: string, token: string, pageSize = 200): Promise<Array<Record<string, unknown>>> {
  const safeSize = Math.min(300, Math.max(1, pageSize));
  const res = await fetch(`${FIRESTORE_BASE}/${encodeURIComponent(collectionId)}?pageSize=${safeSize}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore list failed (${res.status}): ${body.slice(0, 200)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as { documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }> };
  return (data.documents || []).map((d) => decodeDocument(d));
}

async function firestoreQuery(structuredQuery: Record<string, unknown>, token: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore query failed (${res.status}): ${body.slice(0, 200)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, Record<string, unknown>> } }>;
  return rows.filter((r) => Boolean(r.document)).map((r) => decodeDocument(r.document!));
}

async function firestoreCreateWithTimestamps(
  docPath: string,
  data: Record<string, unknown>,
  token: string,
  includeCreatedAt = true
): Promise<void> {
  const fullName = `projects/${fbConfig.projectId}/databases/${fbConfig.firestoreDatabaseId}/documents/${docPath}`;
  const fieldTransforms = includeCreatedAt
    ? [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ]
    : [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];

  const res = await fetch(`${FIRESTORE_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: fullName, fields: encodeFields(data) },
          currentDocument: { exists: false },
          updateTransforms: fieldTransforms,
        },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore create failed (${res.status}): ${body.slice(0, 240)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
}

async function firestorePatchWithTimestamp(
  docPath: string,
  data: Record<string, unknown>,
  fieldPaths: string[],
  token: string
): Promise<void> {
  const fullName = `projects/${fbConfig.projectId}/databases/${fbConfig.firestoreDatabaseId}/documents/${docPath}`;
  const res = await fetch(`${FIRESTORE_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: fullName, fields: encodeFields(data) },
          updateMask: { fieldPaths },
          currentDocument: { exists: true },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore update failed (${res.status}): ${body.slice(0, 240)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
}

async function firestoreDelete(docPath: string, token: string): Promise<void> {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Firestore delete failed (${res.status}): ${body.slice(0, 200)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
}

async function verifyFirebaseTokenString(token: string): Promise<VerifiedUser | null> {
  const lookupRes = await fetch(AUTH_LOOKUP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: token }),
  });
  if (!lookupRes.ok) return null;
  const data = (await lookupRes.json()) as {
    users?: Array<{
      localId: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
    }>;
  };
  const fbUser = data.users?.[0];
  if (!fbUser || !fbUser.localId || !fbUser.emailVerified) return null;

  const email = fbUser.email || '';
  const isBootstrap = email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();
  let role: VerifiedUser['role'] = isBootstrap ? 'owner' : 'customer';
  let active = true;
  let displayName = fbUser.displayName || email.split('@')[0] || 'User';

  try {
    const userDoc = await firestoreGet(`users/${fbUser.localId}`, token);
    if (userDoc) {
      const docRole = String(userDoc.role || 'customer');
      role =
        docRole === 'owner' || docRole === 'manager' || docRole === 'cashier' || docRole === 'customer'
          ? docRole
          : 'customer';
      active = userDoc.active !== false;
      if (typeof userDoc.displayName === 'string' && userDoc.displayName.trim()) {
        displayName = userDoc.displayName.trim();
      }
    }
  } catch (err) {
    // Fail closed on Firestore lookup errors instead of granting fallback privileges or ignoring suspensions
    const wrapped = new Error(
      `Unable to verify account status: ${(err as Error).message}`
    ) as Error & { status?: number };
    wrapped.status = 503;
    throw wrapped;
  }

  return {
    uid: fbUser.localId,
    email,
    emailVerified: true,
    displayName,
    token,
    role,
    active,
  };
}

async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid Bearer token.' });
    return;
  }

  try {
    const verified = await verifyFirebaseTokenString(token);
    if (!verified) {
      res.status(401).json({ error: 'Session expired, invalid token, or unverified email.' });
      return;
    }
    if (!verified.active) {
      res.status(403).json({ error: 'This account has been suspended by the showroom administrator.' });
      return;
    }
    verifiedUsers.set(req, verified);
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    const code = (err as { status?: number })?.status === 503 ? 503 : 502;
    res.status(code).json({ error: 'Unable to verify authentication right now.' });
  }
}

function isStaffRole(role: VerifiedUser['role']): boolean {
  return role === 'owner' || role === 'manager' || role === 'cashier';
}

function isManagerOrOwnerRole(role: VerifiedUser['role']): boolean {
  return role === 'owner' || role === 'manager';
}

function requireStaff(req: Request, res: Response, next: NextFunction): void {
  const user = verifiedUsers.get(req);
  if (!user || !isStaffRole(user.role)) {
    res.status(403).json({ error: 'Staff or Admin access is required for this endpoint.' });
    return;
  }
  next();
}

function requireManagerOrOwner(req: Request, res: Response, next: NextFunction): void {
  const user = verifiedUsers.get(req);
  if (!user || !isManagerOrOwnerRole(user.role)) {
    res.status(403).json({ error: 'Manager or Owner access is required for this endpoint.' });
    return;
  }
  next();
}

function requireOwner(req: Request, res: Response, next: NextFunction): void {
  const user = verifiedUsers.get(req);
  if (!user || user.role !== 'owner') {
    res.status(403).json({ error: 'Owner access is required for this endpoint.' });
    return;
  }
  next();
}

const VALID_HOST_RE = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
const AUTH_FAILURE_WINDOW_MS = 5 * 60_000;
const AUTH_FAILURE_MAX = 15;
const EMAIL_SEND_WINDOW_MS = 10 * 60_000;
const EMAIL_SEND_MAX = 10;

const authFailureBuckets = new Map<string, number[]>();
const emailSendBuckets = new Map<string, number[]>();

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function pruneWindow(bucket: Map<string, number[]>, key: string, windowMs: number): number[] {
  const now = Date.now();
  const kept = (bucket.get(key) || []).filter((ts) => now - ts < windowMs);
  if (kept.length === 0) bucket.delete(key);
  else bucket.set(key, kept);
  if (bucket.size > 500) {
    const firstKey = bucket.keys().next().value;
    if (firstKey) bucket.delete(firstKey);
  }
  return kept;
}

function isAuthRateLimited(req: Request): boolean {
  return pruneWindow(authFailureBuckets, getClientIp(req), AUTH_FAILURE_WINDOW_MS).length >= AUTH_FAILURE_MAX;
}

function recordAuthFailure(req: Request): void {
  const ip = getClientIp(req);
  const kept = pruneWindow(authFailureBuckets, ip, AUTH_FAILURE_WINDOW_MS);
  kept.push(Date.now());
  authFailureBuckets.set(ip, kept);
}

function checkEmailRateLimit(key: string): boolean {
  const kept = pruneWindow(emailSendBuckets, key, EMAIL_SEND_WINDOW_MS);
  if (kept.length >= EMAIL_SEND_MAX) return false;
  kept.push(Date.now());
  emailSendBuckets.set(key, kept);
  return true;
}

function getSafeRequestBaseUrl(req: Request): string {
  const envAppUrl = (process.env.APP_URL || '').trim();
  if (envAppUrl) {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed APP_URL and fall through
    }
  }
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const directHost = String(req.headers.host || '').split(',')[0].trim();
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const candidate = fwdHost || directHost;
  const isProduction = process.env.NODE_ENV === 'production';
  const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(candidate);
  const isTrustedHost =
    candidate &&
    VALID_HOST_RE.test(candidate) &&
    ((directHost && candidate === directHost && (!fwdHost || fwdHost === directHost)) ||
      candidate.toLowerCase().endsWith('.run.app') ||
      (!isProduction && isLocalHost));
  if (isTrustedHost) {
    return `${proto}://${candidate}`;
  }
  if (directHost && VALID_HOST_RE.test(directHost)) {
    return `${proto}://${directHost}`;
  }
  return `http://localhost:${PORT}`;
}

function isAllowedCorsOrigin(origin: string, host: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const envAppUrl = (process.env.APP_URL || '').trim();
    if (envAppUrl) {
      try {
        if (parsed.origin === new URL(envAppUrl).origin) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }
    if (host && VALID_HOST_RE.test(host) && parsed.host === host) return true;
    const isProduction = process.env.NODE_ENV === 'production';
    if (!isProduction && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const rawWebhookBodies = new WeakMap<Request, Buffer>();
  const paymentActionBuckets = new Map<string, number[]>();
  const checkPaymentRateLimit = (req: Request, maxPerWindow = 25): boolean => {
    const kept = pruneWindow(paymentActionBuckets, `pay:${getClientIp(req)}`, 10 * 60_000);
    if (kept.length >= maxPerWindow) return false;
    kept.push(Date.now());
    paymentActionBuckets.set(`pay:${getClientIp(req)}`, kept);
    return true;
  };

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        const expressReq = req as Request;
        if (expressReq.originalUrl?.startsWith('/api/payments/webhook/')) {
          rawWebhookBodies.set(expressReq, Buffer.from(buf));
        }
      },
    })
  );

  // Baseline security headers (intentionally omits X-Frame-Options so iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
    next();
  });

  // Scoped CORS for same-origin and local dev clients only
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && isAllowedCorsOrigin(origin, req.headers.host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // ── Public Health & API Manifest ───────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Narayan Smart Showroom OS API',
      version: '1.0.0',
      projectId: fbConfig.projectId,
      databaseId: fbConfig.firestoreDatabaseId,
      endpoints: [
        'GET /api/health',
        'GET /api/auth/me',
        'GET /api/store',
        'GET /api/categories',
        'GET /api/products',
        'GET /api/products/:id',
        'GET /api/inquiries',
        'POST /api/inquiries',
        'GET /api/admin/summary',
        'PATCH /api/admin/inquiries/:id',
        'DELETE /api/admin/inquiries/:id',
        'POST /api/admin/customers/from-inquiry/:id',
        'GET /api/admin/customers',
        'GET /api/admin/invoices',
        'POST /api/admin/products',
      ],
    });
  });

  // ── Verified Session Info ──────────────────────────────────────────────────
  app.get('/api/auth/me', requireAuth, (req, res) => {
    const u = getReqUser(req);
    res.json({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      active: u.active,
      permissions: {
        isStaff: isStaffRole(u.role),
        isManagerOrOwner: isManagerOrOwnerRole(u.role),
        isOwner: u.role === 'owner',
      },
    });
  });

  // ── Store Profile (Shared Customer + Admin) ────────────────────────────────
  app.get('/api/store', requireAuth, async (req, res) => {
    try {
      const u = getReqUser(req);
      const doc = await firestoreGet('settings/company', u.token);
      if (!doc) {
        res.json({
          businessName: 'Narayan Smart Showroom',
          stateName: 'Maharashtra',
          stateCode: '27',
          gstin: '',
          address: '',
          phone: '',
          email: '',
          upiId: '',
          taxSlabs: [0, 5, 12, 18, 28],
          configured: false,
        });
        return;
      }

      const base = {
        businessName: doc.businessName || 'Narayan Smart Showroom',
        legalName: doc.legalName || '',
        gstin: doc.gstin || '',
        stateName: doc.stateName || 'Maharashtra',
        stateCode: doc.stateCode || '27',
        address: doc.address || '',
        phone: doc.phone || '',
        email: doc.email || '',
        upiId: doc.upiId || '',
        invoiceTerms: doc.invoiceTerms || '',
        taxSlabs: Array.isArray(doc.taxSlabs) ? doc.taxSlabs : [0, 5, 12, 18, 28],
        configured: true,
      };

      if (isStaffRole(u.role)) {
        res.json({
          ...base,
          invoicePrefix: doc.invoicePrefix || 'NSS',
          quotationPrefix: doc.quotationPrefix || 'QTN',
          poPrefix: doc.poPrefix || 'PO',
          woPrefix: doc.woPrefix || 'WO',
          bankName: doc.bankName || '',
          accountNumber: doc.accountNumber || '',
          ifscCode: doc.ifscCode || '',
        });
        return;
      }
      res.json(base);
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // ── Shared Categories API ──────────────────────────────────────────────────
  app.get('/api/categories', requireAuth, async (req, res) => {
    try {
      const rows = await firestoreList('categories', getReqUser(req).token, 100);
      rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      res.json({ count: rows.length, items: rows });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // ── Shared Products Catalog API ────────────────────────────────────────────
  app.get('/api/products', requireAuth, async (req, res) => {
    try {
      const u = getReqUser(req);
      const staff = isStaffRole(u.role);
      const includeInactive = staff && req.query.includeInactive === 'true';
      const categoryId = safeStr(req.query.categoryId, 128);
      const q = safeStr(req.query.q, 120).toLowerCase();
      const inStockOnly = req.query.inStock === 'true';

      let rows: Array<Record<string, unknown>>;
      if (staff && includeInactive) {
        rows = await firestoreList('products', u.token, 300);
      } else {
        rows = await firestoreQuery(
          {
            from: [{ collectionId: 'products' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'active' },
                op: 'EQUAL',
                value: { booleanValue: true },
              },
            },
            limit: 300,
          },
          u.token
        );
      }

      const items = rows
        .filter((p) => {
          if (categoryId && p.categoryId !== categoryId) return false;
          if (inStockOnly && safeNum(p.totalStock) <= 0) return false;
          if (q) {
            const hay = `${p.name || ''} ${p.sku || ''} ${p.hsnCode || ''} ${p.categoryName || ''} ${p.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((p) => {
          const salePrice = safeNum(p.salePrice);
          const gstRate = safeNum(p.gstRate);
          const gstAmount = round2((salePrice * gstRate) / 100);
          const totalStock = safeNum(p.totalStock);
          const reorderLevel = safeNum(p.reorderLevel);
          const base = {
            id: p.id,
            sku: p.sku || '',
            name: p.name || '',
            categoryId: p.categoryId || '',
            categoryName: p.categoryName || '',
            hsnCode: p.hsnCode || '',
            unit: p.unit || 'Pcs',
            gstRate,
            salePrice,
            gstAmount,
            priceInclGst: round2(salePrice + gstAmount),
            mrp: safeNum(p.mrp),
            availability: totalStock <= 0 ? 'on_order' : totalStock <= reorderLevel ? 'low_stock' : 'in_stock',
            attributes: p.attributes || {},
            description: p.description || '',
            active: p.active !== false,
          };
          if (staff) {
            return {
              ...base,
              costPrice: safeNum(p.costPrice),
              totalStock,
              reorderLevel,
              stockByWarehouse: p.stockByWarehouse || {},
              barcode: p.barcode || '',
            };
          }
          return base;
        })
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));

      res.json({ count: items.length, items });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/products/:id', requireAuth, async (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    try {
      const p = await firestoreGet(`products/${id}`, getReqUser(req).token);
      if (!p) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const staff = isStaffRole(getReqUser(req).role);
      const salePrice = safeNum(p.salePrice);
      const gstRate = safeNum(p.gstRate);
      const gstAmount = round2((salePrice * gstRate) / 100);
      if (!staff) {
        delete p.costPrice;
        delete p.stockByWarehouse;
        delete p.reorderLevel;
      }
      res.json({ ...p, gstAmount, priceInclGst: round2(salePrice + gstAmount) });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // ── Shared Inquiries API (Customer creates/views own, Admin views/manages all)
  app.get('/api/inquiries', requireAuth, async (req, res) => {
    try {
      const u = getReqUser(req);
      const staff = isStaffRole(u.role);
      const rows = staff
        ? await firestoreList('inquiries', u.token, 200)
        : await firestoreQuery(
            {
              from: [{ collectionId: 'inquiries' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'createdBy' },
                  op: 'EQUAL',
                  value: { stringValue: u.uid },
                },
              },
              limit: 100,
            },
            u.token
          );

      rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      res.json({ count: rows.length, items: rows });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/inquiries', requireAuth, async (req, res) => {
    const u = getReqUser(req);
    const body = req.body as Record<string, unknown>;
    const customerName = safeStr(body?.customerName, 120) || u.displayName;
    const customerEmail = safeStr(body?.customerEmail, 160) || u.email;
    const phone = safeStr(body?.phone, 25);
    const subject = safeStr(body?.subject, 140);
    const message = safeStr(body?.message, 600);
    const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];

    if (!customerName || !subject) {
      res.status(400).json({ error: 'Customer name and subject are required.' });
      return;
    }

    const items = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        productId: safeStr(item.productId, 128),
        sku: safeStr(item.sku, 48),
        name: safeStr(item.name, 160) || 'Product',
        quantity: Math.max(1, Math.min(10000, safeNum(item.quantity, 1))),
        unit: safeStr(item.unit, 20) || 'Pcs',
        salePrice: Math.max(0, safeNum(item.salePrice, 0)),
        gstRate: Math.max(0, Math.min(100, safeNum(item.gstRate, 0))),
      }));

    const id = makeDocId('inq');
    const inquiryNo = safeStr(body?.inquiryNo, 48) || `INQ-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;

    const payload: Record<string, unknown> = {
      inquiryNo,
      customerName,
      customerEmail,
      phone,
      subject,
      message,
      items,
      status: 'new',
      createdBy: u.uid,
    };

    try {
      await firestoreCreateWithTimestamps(`inquiries/${id}`, payload, u.token, true);
      void sendNewInquiryEmails({
        inquiryNo,
        customerName,
        customerEmail,
        phone,
        subject,
        message,
        itemCount: items.length,
      });
      res.status(201).json({ id, ...payload });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // ── Admin API Endpoints (Staff / Manager / Owner only) ─────────────────────
  app.get('/api/admin/summary', requireAuth, requireStaff, async (req, res) => {
    try {
      const token = getReqUser(req).token;
      const [products, categories, customers, invoices, workOrders, inquiries] = await Promise.all([
        firestoreList('products', token, 300),
        firestoreList('categories', token, 100),
        firestoreList('customers', token, 300),
        firestoreList('invoices', token, 300),
        firestoreList('workOrders', token, 200),
        firestoreList('inquiries', token, 200),
      ]);

      const activeInvoices = invoices.filter((i) => i.status !== 'cancelled');
      const totalSales = round2(activeInvoices.reduce((s, i) => s + safeNum(i.grandTotal), 0));
      const totalReceivables = round2(customers.reduce((s, c) => s + Math.max(0, safeNum(c.balanceDue)), 0));
      const gstCollected = round2(
        activeInvoices.reduce((s, i) => s + safeNum(i.cgstTotal) + safeNum(i.sgstTotal) + safeNum(i.igstTotal), 0)
      );
      const lowStockCount = products.filter((p) => safeNum(p.totalStock) <= safeNum(p.reorderLevel)).length;
      const openWorkOrders = workOrders.filter((w) => w.status === 'open' || w.status === 'in_progress').length;
      const newInquiries = inquiries.filter((inq) => inq.status === 'new').length;

      inquiries.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      res.json({
        totalProducts: products.length,
        lowStockCount,
        categoryCount: categories.length,
        customerCount: customers.length,
        invoiceCount: activeInvoices.length,
        openWorkOrders,
        inquiryCount: inquiries.length,
        newInquiries,
        totalSales,
        totalReceivables,
        gstCollected,
        recentInquiries: inquiries.slice(0, 5),
      });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/admin/inquiries/:id', requireAuth, requireStaff, async (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid inquiry ID.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const statusVal = safeStr(body?.status, 20);
    if (!VALID_INQUIRY_STATUSES.has(statusVal)) {
      res.status(400).json({ error: 'Status must be one of: new, contacted, quoted, closed.' });
      return;
    }
    const hasNote = typeof body?.adminNote === 'string';
    const patch: Record<string, unknown> = { status: statusVal };
    const fieldPaths = ['status'];
    if (hasNote) {
      patch.adminNote = safeStr(body.adminNote, 400);
      fieldPaths.push('adminNote');
    }

    try {
      const token = getReqUser(req).token;
      await firestorePatchWithTimestamp(`inquiries/${id}`, patch, fieldPaths, token);
      if (isSmtpConfigured()) {
        void (async () => {
          try {
            const doc = await firestoreGet(`inquiries/${id}`, token);
            if (doc && typeof doc.customerEmail === 'string') {
              await sendInquiryReplyEmail({
                inquiryNo: safeStr(doc.inquiryNo, 48) || id,
                customerName: safeStr(doc.customerName, 120) || 'Customer',
                customerEmail: safeStr(doc.customerEmail, 160),
                subject: safeStr(doc.subject, 140) || 'Showroom Inquiry',
                status: statusVal,
                adminNote: hasNote ? safeStr(body.adminNote, 400) : undefined,
              });
            }
          } catch {
            // Non-blocking notification failure
          }
        })();
      }
      res.json({ id, ...patch });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/inquiries/:id', requireAuth, requireOwner, async (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid inquiry ID.' });
      return;
    }
    try {
      await firestoreDelete(`inquiries/${id}`, getReqUser(req).token);
      res.json({ deleted: true, id });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/customers/from-inquiry/:id', requireAuth, requireStaff, async (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid inquiry ID.' });
      return;
    }
    try {
      const token = getReqUser(req).token;
      const inq = await firestoreGet(`inquiries/${id}`, token);
      if (!inq) {
        res.status(404).json({ error: 'Inquiry not found.' });
        return;
      }
      const settings = await firestoreGet('settings/company', token);
      const stateCode = safeStr(settings?.stateCode, 2) || '27';
      const stateName = safeStr(settings?.stateName, 60) || 'Maharashtra';

      const customerId = makeDocId('cus');
      const customerPayload: Record<string, unknown> = {
        name: safeStr(inq.customerName, 120) || 'Customer',
        phone: safeStr(inq.phone, 25),
        email: safeStr(inq.customerEmail, 120),
        address: '',
        city: '',
        state: stateName,
        stateCode,
        gstin: '',
        creditLimit: 0,
        balanceDue: 0,
        notes: safeStr(`Added from Portal Inquiry ${inq.inquiryNo || ''}: ${inq.subject || ''}`, 300),
        createdBy: getReqUser(req).uid,
      };

      await firestoreCreateWithTimestamps(`customers/${customerId}`, customerPayload, token, true);
      await firestorePatchWithTimestamp(
        `inquiries/${id}`,
        { status: 'contacted', adminNote: `Converted to CRM customer (${customerId})` },
        ['status', 'adminNote'],
        token
      );
      res.status(201).json({ customerId, customer: customerPayload });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/customers', requireAuth, requireStaff, async (req, res) => {
    try {
      const rows = await firestoreList('customers', getReqUser(req).token, 300);
      rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      res.json({ count: rows.length, items: rows });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/invoices', requireAuth, requireStaff, async (req, res) => {
    try {
      const rows = await firestoreList('invoices', getReqUser(req).token, 300);
      rows.sort((a, b) => String(b.invoiceDate || '').localeCompare(String(a.invoiceDate || '')));
      res.json({ count: rows.length, items: rows });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/products', requireAuth, requireManagerOrOwner, async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const sku = safeStr(body?.sku, 48);
    const name = safeStr(body?.name, 160);
    const unit = safeStr(body?.unit, 20) || 'Pcs';
    if (!sku || !name) {
      res.status(400).json({ error: 'SKU and product name are required.' });
      return;
    }

    const id = makeDocId('prd');
    const stockMap =
      body?.stockByWarehouse && typeof body.stockByWarehouse === 'object' && !Array.isArray(body.stockByWarehouse)
        ? (body.stockByWarehouse as Record<string, unknown>)
        : {};
    const cleanStockMap: Record<string, number> = {};
    let totalStock = 0;
    for (const [k, v] of Object.entries(stockMap)) {
      if (VALID_ID_RE.test(k)) {
        const qty = safeNum(v, 0);
        cleanStockMap[k] = qty;
        totalStock = round2(totalStock + qty);
      }
    }

    const payload: Record<string, unknown> = {
      sku,
      barcode: safeStr(body?.barcode, 64),
      name,
      categoryId: safeStr(body?.categoryId, 128),
      categoryName: safeStr(body?.categoryName, 80),
      hsnCode: safeStr(body?.hsnCode, 12),
      unit,
      gstRate: Math.max(0, Math.min(100, safeNum(body?.gstRate, 18))),
      costPrice: Math.max(0, safeNum(body?.costPrice, 0)),
      salePrice: Math.max(0, safeNum(body?.salePrice, 0)),
      mrp: Math.max(0, safeNum(body?.mrp, 0)),
      reorderLevel: Math.max(0, safeNum(body?.reorderLevel, 0)),
      totalStock: Object.keys(cleanStockMap).length ? totalStock : safeNum(body?.totalStock, 0),
      stockByWarehouse: cleanStockMap,
      attributes: (() => {
        const cleanAttrs: Record<string, string | number | boolean> = {};
        if (body?.attributes && typeof body.attributes === 'object' && !Array.isArray(body.attributes)) {
          for (const [k, v] of Object.entries(body.attributes as Record<string, unknown>).slice(0, 25)) {
            const cleanKey = k.trim().slice(0, 40);
            if (!cleanKey) continue;
            if (typeof v === 'string') cleanAttrs[cleanKey] = v.trim().slice(0, 120);
            else if (typeof v === 'number' && Number.isFinite(v)) cleanAttrs[cleanKey] = v;
            else if (typeof v === 'boolean') cleanAttrs[cleanKey] = v;
          }
        }
        return cleanAttrs;
      })(),
      description: safeStr(body?.description, 400),
      active: body?.active !== false,
      createdBy: getReqUser(req).uid,
    };

    try {
      await firestoreCreateWithTimestamps(`products/${id}`, payload, getReqUser(req).token, true);
      res.status(201).json({ id, ...payload });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // ── Public Storefront Profile & Business Services (No Admin Data Exposed) ──
  app.get('/api/public/showroom', (_req, res) => {
    res.json(getPublicShowroomData());
  });

  // ── Token-Based Authentication Middleware for MCP & External Admin API ─────
  const verifiedTokenCallers = new WeakMap<Request, AuthenticatedTokenCaller>();
  const requireAccessToken = (req: Request, res: Response, next: NextFunction): void => {
    if (isAuthRateLimited(req)) {
      res.status(429).json({ error: 'Too many failed token attempts. Please wait a few minutes and try again.' });
      return;
    }
    const caller = verifyAccessToken(req.headers.authorization);
    if (!caller) {
      recordAuthFailure(req);
      res.status(401).json({
        error: 'Valid Bearer access token required. Generate one inside Admin ERP -> MCP & Approvals.',
      });
      return;
    }
    verifiedTokenCallers.set(req, caller);
    next();
  };

  // ── ChatGPT / MCP Connector (Streamable HTTP JSON-RPC 2.0) ────────────────
  app.get('/api/mcp/openapi.json', (req, res) => {
    res.json(buildOpenApiSpec(getSafeRequestBaseUrl(req)));
  });

  app.get('/api/mcp/info', (_req, res) => {
    res.json({
      name: 'narayan-smart-showroom-os',
      protocol: 'MCP Streamable HTTP (JSON-RPC 2.0)',
      protocolVersion: '2025-03-26',
      auth: 'Bearer Access Token (generate in Admin ERP -> MCP & Approvals)',
      endpoint: '/api/mcp',
      openapi: '/api/mcp/openapi.json',
      approvalPolicy: 'All write actions (propose_*) wait for explicit Owner approval before changing live data.',
    });
  });

  app.post('/api/mcp', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const result = handleMcpRpc(body, caller);
    if (result.status === 202 || !result.payload) {
      res.status(202).end();
      return;
    }
    res.status(result.status).json(result.payload);
  });

  // ── Secure Scoped Admin Token REST API (/api/v1/admin/*) ──────────────────
  app.get('/api/v1/admin/overview', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    if (!hasScope(caller, 'read:analytics')) {
      res.status(403).json({ error: 'Token missing scope: read:analytics' });
      return;
    }
    const snap = getSnapshot();
    res.json({ syncedAt: snap.syncedAt, ...snap.summary });
  });

  app.get('/api/v1/admin/products', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    if (!hasScope(caller, 'read:catalog')) {
      res.status(403).json({ error: 'Token missing scope: read:catalog' });
      return;
    }
    const snap = getSnapshot();
    res.json({ count: snap.products.length, syncedAt: snap.syncedAt, items: snap.products });
  });

  app.get('/api/v1/admin/services', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    if (!hasScope(caller, 'read:store')) {
      res.status(403).json({ error: 'Token missing scope: read:store' });
      return;
    }
    const items = getAllServices();
    res.json({ count: items.length, items });
  });

  app.get('/api/v1/admin/inquiries', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    if (!hasScope(caller, 'read:inquiries')) {
      res.status(403).json({ error: 'Token missing scope: read:inquiries' });
      return;
    }
    const snap = getSnapshot();
    res.json({ count: snap.inquiries.length, syncedAt: snap.syncedAt, items: snap.inquiries });
  });

  app.get('/api/v1/admin/customers', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    if (!hasScope(caller, 'read:customers')) {
      res.status(403).json({ error: 'Token missing scope: read:customers' });
      return;
    }
    const snap = getSnapshot();
    res.json({ count: snap.customers.length, syncedAt: snap.syncedAt, items: snap.customers });
  });

  app.post('/api/v1/admin/proposals', requireAccessToken, (req, res) => {
    const caller = verifiedTokenCallers.get(req)!;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = safeStr(body.action, 40);
    const scopeByAction: Record<string, McpScope> = {
      create_product: 'propose:products',
      create_service: 'propose:services',
      update_inquiry: 'propose:inquiries',
      create_customer: 'propose:customers',
    };
    const requiredScope = scopeByAction[action];
    if (!requiredScope) {
      res.status(400).json({ error: 'action must be create_product, create_service, update_inquiry, or create_customer.' });
      return;
    }
    if (!hasScope(caller, requiredScope)) {
      res.status(403).json({ error: `Token missing required scope: ${requiredScope}` });
      return;
    }
    const title = safeStr(body.title, 140);
    const payload = (body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload
      : {}) as Record<string, unknown>;
    if (!title) {
      res.status(400).json({ error: 'title is required.' });
      return;
    }
    const apr = createApprovalRequest({
      action: action as 'create_product' | 'create_service' | 'update_inquiry' | 'create_customer',
      title,
      summary: safeStr(body.summary, 300) || `Proposed via Admin Token API (${caller.tokenName})`,
      payload,
      source: 'admin_api',
      caller,
    });
    res.status(202).json({
      approvalRequired: true,
      approval: apr,
      message: 'Queued for Owner approval inside Admin ERP -> MCP & Approvals.',
    });
  });

  // ── Owner MCP / Token / Approval / Services Management Routes ─────────────
  app.get('/api/admin/mcp/state', requireAuth, requireOwner, (_req, res) => {
    res.json(getAdminMcpState());
  });

  app.post('/api/admin/mcp/tokens', requireAuth, requireOwner, (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = safeStr(body.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Token name is required.' });
      return;
    }
    const scopes = sanitizeScopes(body.scopes);
    const expiresInDays = body.expiresInDays !== undefined && body.expiresInDays !== null ? Number(body.expiresInDays) : null;
    const created = createAccessToken({
      name,
      scopes,
      expiresInDays: Number.isFinite(expiresInDays) ? expiresInDays : null,
      createdBy: getReqUser(req).email,
    });
    res.status(201).json(created);
  });

  app.delete('/api/admin/mcp/tokens/:id', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid token ID.' });
      return;
    }
    const ok = revokeAccessToken(req.params.id, getReqUser(req).email);
    if (!ok) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.json({ revoked: true, id: req.params.id });
  });

  app.post('/api/admin/mcp/sync-snapshot', requireAuth, requireOwner, (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const snap = updateLiveSnapshot(body, getReqUser(req).email);
    res.json({ syncedAt: snap.syncedAt, summary: snap.summary });
  });

  app.post('/api/admin/mcp/storefront', requireAuth, requireOwner, (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const profile = updatePublicProfile(body, getReqUser(req).email);
    res.json(profile);
  });

  app.get('/api/admin/services', requireAuth, requireOwner, (_req, res) => {
    res.json({ items: getAllServices() });
  });

  app.post('/api/admin/services', requireAuth, requireOwner, (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const existingId = safeStr(body.id, 128) || undefined;
      const item = upsertService(body, getReqUser(req).email, existingId);
      res.status(existingId ? 200 : 201).json(item);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/services/:id', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid service ID.' });
      return;
    }
    const ok = deleteService(req.params.id, getReqUser(req).email);
    if (!ok) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  });

  app.post('/api/admin/mcp/approvals/:id/approve', requireAuth, requireOwner, async (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid approval ID.' });
      return;
    }
    const item = getApprovalById(id);
    if (!item) {
      res.status(404).json({ error: 'Approval request not found.' });
      return;
    }
    if (item.status !== 'pending') {
      res.status(409).json({ error: `Request is already ${item.status}.` });
      return;
    }
    const owner = getReqUser(req);
    const note = safeStr((req.body as Record<string, unknown>)?.decisionNote, 300);

    try {
      if (item.action === 'create_service') {
        upsertService(item.payload, owner.email);
      } else if (item.action === 'create_product') {
        const p = item.payload;
        const pid = makeDocId('prd');
        const payload = {
          sku: safeStr(p.sku, 48),
          barcode: '',
          name: safeStr(p.name, 160),
          categoryId: safeStr(p.categoryId, 128),
          categoryName: safeStr(p.categoryName, 80),
          hsnCode: safeStr(p.hsnCode, 12),
          unit: safeStr(p.unit, 20) || 'Pcs',
          gstRate: Math.max(0, Math.min(100, safeNum(p.gstRate, 18))),
          costPrice: Math.max(0, safeNum(p.costPrice, 0)),
          salePrice: Math.max(0, safeNum(p.salePrice, 0)),
          mrp: Math.max(0, safeNum(p.mrp, 0)),
          reorderLevel: Math.max(0, safeNum(p.reorderLevel, 0)),
          totalStock: 0,
          stockByWarehouse: {},
          attributes: {},
          description: safeStr(p.description, 400),
          active: true,
          createdBy: owner.uid,
        };
        await firestoreCreateWithTimestamps(`products/${pid}`, payload, owner.token, true);
      } else if (item.action === 'update_inquiry') {
        const inqId = safeStr(item.payload.inquiryId, 128);
        const st = safeStr(item.payload.status, 20);
        if (!VALID_ID_RE.test(inqId) || !VALID_INQUIRY_STATUSES.has(st)) {
          throw new Error('Invalid inquiryId or status in proposal payload.');
        }
        const patch: Record<string, unknown> = { status: st };
        const fields = ['status'];
        if (typeof item.payload.adminNote === 'string') {
          patch.adminNote = safeStr(item.payload.adminNote, 400);
          fields.push('adminNote');
        }
        await firestorePatchWithTimestamp(`inquiries/${inqId}`, patch, fields, owner.token);
      } else if (item.action === 'create_customer') {
        const c = item.payload;
        const cid = makeDocId('cus');
        const payload = {
          name: safeStr(c.name, 120),
          phone: safeStr(c.phone, 25),
          email: safeStr(c.email, 120),
          address: safeStr(c.address, 300),
          city: safeStr(c.city, 60),
          state: safeStr(c.state, 60) || 'Maharashtra',
          stateCode: safeStr(c.stateCode, 2) || '27',
          gstin: safeStr(c.gstin, 15).toUpperCase(),
          creditLimit: 0,
          balanceDue: 0,
          notes: safeStr(c.notes, 300),
          createdBy: owner.uid,
        };
        await firestoreCreateWithTimestamps(`customers/${cid}`, payload, owner.token, true);
      }
      const updated = resolveApproval(id, 'approved', owner.email, note || 'Approved and applied');
      res.json({ approval: updated });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to apply approved action.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/mcp/approvals/:id/reject', requireAuth, requireOwner, (req, res) => {
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid approval ID.' });
      return;
    }
    const item = getApprovalById(id);
    if (!item) {
      res.status(404).json({ error: 'Approval request not found.' });
      return;
    }
    if (item.status !== 'pending') {
      res.status(409).json({ error: `Request is already ${item.status}.` });
      return;
    }
    const note = safeStr((req.body as Record<string, unknown>)?.decisionNote, 300) || 'Rejected by Owner';
    const updated = resolveApproval(id, 'rejected', getReqUser(req).email, note);
    res.json({ approval: updated });
  });

  // ── SMTP Email Service Routes (Credentials stay strictly in process.env) ──
  app.get('/api/admin/smtp/status', requireAuth, requireOwner, (_req, res) => {
    res.json(getSmtpStatus());
  });

  app.post('/api/admin/smtp/prefs', requireAuth, requireOwner, (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const prefs = updateSmtpPrefs(body);
      res.json({ prefs });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/smtp/verify', requireAuth, requireOwner, async (_req, res) => {
    try {
      const result = await verifySmtpConnection();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/smtp/test', requireAuth, requireOwner, async (req, res) => {
    if (!checkEmailRateLimit(`smtp:${getReqUser(req).uid}`)) {
      res.status(429).json({ error: 'Email rate limit reached. Please wait a few minutes before sending more emails.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const to = safeStr(body.to, 254) || getReqUser(req).email;
    if (!isValidEmail(to)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }
    try {
      const result = await sendTestSmtpEmail(to, getReqUser(req).email);
      res.json({ sent: true, to, ...result });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/smtp/send', requireAuth, requireStaff, async (req, res) => {
    if (!checkEmailRateLimit(`smtp:${getReqUser(req).uid}`)) {
      res.status(429).json({ error: 'Email rate limit reached. Please wait a few minutes before sending more emails.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const to = safeStr(body.to, 254);
    const subject = safeStr(body.subject, 180);
    const message = typeof body.message === 'string' ? body.message.slice(0, 4000) : '';
    if (!isValidEmail(to) || !subject || !message.trim()) {
      res.status(400).json({ error: 'Valid recipient email, subject, and message are required.' });
      return;
    }
    try {
      const user = getReqUser(req);
      const result = await sendDirectShowroomEmail({
        to,
        subject,
        message,
        senderName: user.displayName,
        replyTo: isValidEmail(user.email) ? user.email : undefined,
      });
      res.json({ sent: true, to, ...result });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Live Broadcast Helper (WebSocket /api/ws) ──────────────────────────────
  interface WsPeerMeta {
    uid: string;
    email: string;
    role: VerifiedUser['role'];
    displayName: string;
    room: string;
  }
  const authedSockets = new Map<WebSocket, WsPeerMeta>();

  const broadcastToStaff = (eventType: string, payload: unknown): void => {
    const packet = JSON.stringify({ type: eventType, at: new Date().toISOString(), payload });
    for (const [sock, meta] of authedSockets.entries()) {
      if (sock.readyState === WebSocket.OPEN && isStaffRole(meta.role)) {
        sock.send(packet);
      }
    }
  };

  onMqttEvent((event) => {
    broadcastToStaff('mqtt:event', event);
  });

  // ── IMAP Inbox Routes (Owner-only, env-only credentials) ───────────────────
  app.get('/api/admin/imap/status', requireAuth, requireOwner, (_req, res) => {
    res.json(getImapStatus());
  });

  app.post('/api/admin/imap/verify', requireAuth, requireOwner, async (_req, res) => {
    try {
      res.json(await verifyImapConnection());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/imap/messages', requireAuth, requireOwner, async (req, res) => {
    try {
      const limit = Math.min(30, Math.max(1, Number(req.query.limit || 15)));
      const items = await fetchRecentImapMessages(limit);
      res.json({ count: items.length, items });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── MQTT Smart Showroom IoT Routes (Owner-only, env-only credentials) ──────
  app.get('/api/admin/mqtt/status', requireAuth, requireOwner, (_req, res) => {
    res.json(getMqttStatus());
  });

  app.post('/api/admin/mqtt/connect', requireAuth, requireOwner, async (_req, res) => {
    try {
      res.json(await connectMqttBroker());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/mqtt/disconnect', requireAuth, requireOwner, (_req, res) => {
    disconnectMqttBroker();
    res.json({ connected: false });
  });

  app.post('/api/admin/mqtt/publish', requireAuth, requireOwner, async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const topic = safeStr(body.topic, 120);
    const payload = typeof body.payload === 'string' ? body.payload : JSON.stringify(body.payload ?? '');
    if (!topic) {
      res.status(400).json({ error: 'MQTT topic is required.' });
      return;
    }
    try {
      const event = await publishMqttCommand(topic, payload);
      res.json({ published: true, event });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Network Diagnostics: DNS/DoH, NTP, TLS 1.3, HTTP/3 Edge Info ───────────
  app.get('/api/admin/net/edge', requireAuth, requireOwner, (req, res) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const altSvc = String(req.headers['alt-svc'] || '');
    res.json({
      edgeProtocol: proto,
      containerHttpVersion: req.httpVersion,
      altSvcHeaderPresent: Boolean(altSvc),
      httpsEnforced: proto === 'https',
      http3Note:
        proto === 'https'
          ? 'HTTPS/TLS 1.3 and HTTP/3 (QUIC) are terminated automatically by the cloud edge proxy / CDN in front of Node.js.'
          : 'HTTP/3 (QUIC) activates automatically on HTTPS behind Cloud Run or Cloudflare CDN.',
      allowedNtpServers: getAllowedNtpServers(),
      wsEndpoint: '/api/ws',
      wsConnectedStaff: authedSockets.size,
      serverUtc: new Date().toISOString(),
    });
  });

  app.post('/api/admin/net/dns', requireAuth, requireOwner, async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      const result = await runDnsLookup({
        domain: safeStr(body.domain, 253),
        type: safeStr(body.type, 10) || 'A',
        mode: body.mode === 'system' ? 'system' : 'doh',
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/net/ntp', requireAuth, requireOwner, async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      res.json(await checkNtpSync(safeStr(body.server, 80)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/net/tls', requireAuth, requireOwner, async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      res.json(await inspectTlsEndpoint(safeStr(body.domain, 253)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Option 3 LAN Gateway Agent Routes (Token-Authenticated, Zero Raw Shell) ─
  const verifiedGateways = new WeakMap<Request, { id: string; name: string }>();
  const requireGatewayToken = (req: Request, res: Response, next: NextFunction): void => {
    if (isAuthRateLimited(req)) {
      res.status(429).json({ error: 'Too many failed gateway authentication attempts. Please wait and retry.' });
      return;
    }
    const gw = verifyGatewayToken(req.headers.authorization);
    if (!gw) {
      recordAuthFailure(req);
      res.status(401).json({ error: 'Valid LAN Gateway Bearer token (nss_gw_...) required.' });
      return;
    }
    verifiedGateways.set(req, gw);
    next();
  };

  app.post('/api/gateway/heartbeat', requireGatewayToken, (req, res) => {
    const gw = verifiedGateways.get(req)!;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const snap = recordGatewayHeartbeat(body, gw);
    broadcastToStaff('gateway:heartbeat', { nodeId: snap.nodeId, nodeName: snap.nodeName, at: snap.lastHeartbeatAt });
    res.json({ ok: true, nodeId: snap.nodeId, receivedAt: snap.lastHeartbeatAt });
  });

  app.get('/api/gateway/tasks', requireGatewayToken, (req, res) => {
    const gw = verifiedGateways.get(req)!;
    // Strictly fetch tasks assigned to this authenticated gateway token ID (never trust query nodeId)
    const tasks = getApprovedTasksForGateway(gw.id);
    res.json({ count: tasks.length, items: tasks });
  });

  app.post('/api/gateway/tasks/:id/report', requireGatewayToken, (req, res) => {
    const gw = verifiedGateways.get(req)!;
    const id = req.params.id;
    if (!VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const st = body.status === 'failed' ? 'failed' : 'completed';
    try {
      const updated = reportGatewayTaskResult(id, st, safeStr(body.resultNote, 400), gw.name, gw.id);
      broadcastToStaff('infra:task', updated);
      res.json({ task: updated });
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
    }
  });

  // ── Owner Infrastructure Control Plane (Strict RBAC + Mandatory Approval) ──
  app.get('/api/admin/infra/state', requireAuth, requireOwner, (_req, res) => {
    res.json(getInfraState());
  });

  app.post('/api/admin/infra/tokens', requireAuth, requireOwner, (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = safeStr(body.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Gateway node name is required.' });
      return;
    }
    res.status(201).json(createGatewayToken(name, getReqUser(req).email));
  });

  app.delete('/api/admin/infra/tokens/:id', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid token ID.' });
      return;
    }
    if (!revokeGatewayToken(req.params.id, getReqUser(req).email)) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.json({ revoked: true, id: req.params.id });
  });

  app.post('/api/admin/infra/tasks', requireAuth, requireOwner, (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = safeStr(body.action, 40) as InfraTaskAction;
    const validActions = new Set<InfraTaskAction>([
      'dhcp_reservation',
      'ssh_command',
      'sftp_transfer',
      'wireguard_peer',
      'snmp_poll',
    ]);
    if (!validActions.has(action)) {
      res.status(400).json({ error: 'Invalid infrastructure action type.' });
      return;
    }
    const payload = (body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload
      : {}) as Record<string, unknown>;
    try {
      const task = createInfraTask({
        action,
        title: safeStr(body.title, 120) || action,
        targetNodeId: safeStr(body.targetNodeId, 64) || 'any',
        summary: safeStr(body.summary, 300),
        payload,
        requestedBy: getReqUser(req).email,
      });
      broadcastToStaff('infra:task', task);
      res.status(201).json({ task });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/infra/tasks/:id/approve', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const note = safeStr((req.body as Record<string, unknown>)?.decisionNote, 260);
    try {
      const task = decideInfraTask(req.params.id, 'approved', getReqUser(req).email, note);
      broadcastToStaff('infra:task', task);
      res.json({ task });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/infra/tasks/:id/reject', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const note = safeStr((req.body as Record<string, unknown>)?.decisionNote, 260);
    try {
      const task = decideInfraTask(req.params.id, 'rejected', getReqUser(req).email, note);
      broadcastToStaff('infra:task', task);
      res.json({ task });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Payment Gateway: Razorpay + Direct UPI QR (Server-Verified Only) ──────
  app.get('/api/payments/public-config', (_req, res) => {
    const pub = getPublicShowroomData();
    res.json(getPublicPaymentConfig(pub.profile.upiId, pub.profile.businessName));
  });

  app.get('/api/payments/request/:receipt', (req, res) => {
    if (!checkPaymentRateLimit(req, 40)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    const pub = getPublicShowroomData();
    const item = getPublicPaymentRequest(req.params.receipt, pub.profile.upiId);
    if (!item) {
      res.status(404).json({ error: 'Payment request not found.' });
      return;
    }
    res.json(item);
  });

  app.post('/api/payments/create-order', async (req, res) => {
    if (!checkPaymentRateLimit(req, 20)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a few minutes.' });
      return;
    }
    try {
      const pub = getPublicShowroomData();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await createCheckoutOrder(body, pub.profile.upiId);
      // Do not echo full customer contact details on unauthenticated checkout responses
      res.status(201).json({
        mode: result.mode,
        keyId: result.keyId,
        upiId: result.upiId,
        payeeName: result.payeeName,
        payment: {
          receipt: result.payment.receipt,
          purpose: result.payment.purpose,
          amountINR: result.payment.amountINR,
          amountPaise: result.payment.amountPaise,
          currency: result.payment.currency,
          method: result.payment.method,
          status: result.payment.status,
          razorpayOrderId: result.payment.razorpayOrderId,
          upiUri: result.payment.upiUri,
          customerName: result.payment.customerName,
        },
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/payments/verify', async (req, res) => {
    if (!checkPaymentRateLimit(req, 25)) {
      res.status(429).json({ error: 'Too many verification attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const record = await verifyRazorpayPayment({
        razorpay_order_id: safeStr(body.razorpay_order_id, 60),
        razorpay_payment_id: safeStr(body.razorpay_payment_id, 60),
        razorpay_signature: safeStr(body.razorpay_signature, 128),
      });
      broadcastToStaff('payment:updated', { id: record.id, receipt: record.receipt, status: record.status });
      if (shouldAutoEmailReceipt() && record.customerEmail && checkEmailRateLimit(`receipt:${record.receipt}`)) {
        void sendPaymentReceiptEmail({
          receipt: record.receipt,
          customerName: record.customerName,
          customerEmail: record.customerEmail,
          amountINR: record.amountINR,
          purpose: record.purpose,
          methodLabel: 'Razorpay Online',
          statusLabel: 'Verified & Received',
          referenceId: record.razorpayPaymentId,
        });
      }
      res.json({
        verified: true,
        payment: {
          receipt: record.receipt,
          amountINR: record.amountINR,
          status: record.status,
          razorpayPaymentId: record.razorpayPaymentId,
        },
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/payments/upi-submit', (req, res) => {
    if (!checkPaymentRateLimit(req, 20)) {
      res.status(429).json({ error: 'Too many submissions. Please wait a few minutes.' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const record = submitUpiReference({
        receipt: safeStr(body.receipt, 32),
        utrRef: safeStr(body.utrRef, 32),
        customerEmail: safeStr(body.customerEmail, 160),
      });
      broadcastToStaff('payment:updated', { id: record.id, receipt: record.receipt, status: record.status });
      if (shouldAutoEmailReceipt() && record.customerEmail && checkEmailRateLimit(`receipt:${record.receipt}`)) {
        void sendPaymentReceiptEmail({
          receipt: record.receipt,
          customerName: record.customerName,
          customerEmail: record.customerEmail,
          amountINR: record.amountINR,
          purpose: record.purpose,
          methodLabel: 'Direct UPI',
          statusLabel: 'Submitted (Pending Verification)',
          referenceId: record.utrRef,
        });
      }
      res.json({ submitted: true, status: record.status, receipt: record.receipt, utrRef: record.utrRef });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/payments/webhook/razorpay', (req, res) => {
    const raw = rawWebhookBodies.get(req);
    if (!raw) {
      res.status(400).json({ error: 'Missing raw webhook payload.' });
      return;
    }
    try {
      const sigHeader = req.headers['x-razorpay-signature'];
      const result = handleRazorpayWebhook(raw, typeof sigHeader === 'string' ? sigHeader : undefined);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Admin / Owner Payment Gateway Control Routes ───────────────────────────
  app.get('/api/admin/payments/overview', requireAuth, requireManagerOrOwner, (_req, res) => {
    const pub = getPublicShowroomData();
    const overview = getAdminPaymentsOverview(pub.profile.upiId);
    const imap = getImapStatus();
    res.json({
      ...overview,
      imapStatus: {
        configured: imap.configured,
        host: imap.host,
        userMasked: imap.userMasked,
      },
    });
  });

  app.post('/api/admin/payments/reconcile-imap', requireAuth, requireOwner, async (req, res) => {
    const imap = getImapStatus();
    if (!imap.configured) {
      res.status(400).json({
        error: 'IMAP is not configured yet. Add IMAP_HOST, IMAP_PORT, IMAP_USER, and IMAP_PASS in Settings → Secrets.',
      });
      return;
    }
    try {
      const emails = await fetchBankCreditAlertCandidates(40);
      const result = reconcilePendingPaymentsWithEmails(emails, getReqUser(req).email);
      for (const payment of result.autoVerified) {
        broadcastToStaff('payment:updated', { id: payment.id, receipt: payment.receipt, status: payment.status });
        if (shouldAutoEmailReceipt() && payment.customerEmail) {
          void sendPaymentReceiptEmail({
            receipt: payment.receipt,
            customerName: payment.customerName,
            customerEmail: payment.customerEmail,
            amountINR: payment.amountINR,
            purpose: payment.purpose,
            methodLabel: 'Direct UPI (Bank Alert Matched)',
            statusLabel: 'Verified & Received',
            referenceId: payment.utrRef,
          });
        }
      }
      for (const payment of result.suggested) {
        broadcastToStaff('payment:updated', { id: payment.id, receipt: payment.receipt, status: payment.status });
      }
      res.json({
        scannedEmails: result.scannedEmails,
        autoVerifiedCount: result.autoVerified.length,
        suggestedCount: result.suggested.length,
        checkedAt: result.checkedAt,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/payments/config', requireAuth, requireOwner, (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const config = updatePaymentConfig(body, getReqUser(req).email);
      res.json({ config });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/payments/test-connection', requireAuth, requireOwner, async (_req, res) => {
    try {
      res.json(await testRazorpayConnection());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/payments/links', requireAuth, requireStaff, async (req, res) => {
    try {
      const pub = getPublicShowroomData();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const payment = await createAdminPaymentLink(body, getReqUser(req).email, pub.profile.upiId);
      const baseUrl = getSafeRequestBaseUrl(req);
      const payUrl = `${baseUrl}/?portal=customer&pay=${encodeURIComponent(payment.receipt)}`;
      broadcastToStaff('payment:updated', { id: payment.id, receipt: payment.receipt, status: payment.status });
      res.status(201).json({ payment, payUrl });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/payments/:id/verify-manual', requireAuth, requireOwner, (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const decision = body.decision === 'rejected' ? 'rejected' : 'captured';
    try {
      const payment = verifyManualPayment(
        req.params.id,
        decision,
        getReqUser(req).email,
        safeStr(body.note, 260)
      );
      broadcastToStaff('payment:updated', { id: payment.id, receipt: payment.receipt, status: payment.status });
      if (shouldAutoEmailReceipt() && payment.customerEmail) {
        void sendPaymentReceiptEmail({
          receipt: payment.receipt,
          customerName: payment.customerName,
          customerEmail: payment.customerEmail,
          amountINR: payment.amountINR,
          purpose: payment.purpose,
          methodLabel: 'Direct UPI / Bank',
          statusLabel: decision === 'captured' ? 'Verified & Received' : 'Verification Rejected',
          referenceId: payment.utrRef,
        });
      }
      res.json({ payment });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/payments/:id/refund', requireAuth, requireOwner, async (req, res) => {
    if (!VALID_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawAmt = body.amountINR;
    const amountINR = rawAmt !== undefined && rawAmt !== '' ? Number(rawAmt) : undefined;
    try {
      const payment = await issuePaymentRefund(
        req.params.id,
        amountINR,
        safeStr(body.note, 200),
        getReqUser(req).email
      );
      broadcastToStaff('payment:updated', { id: payment.id, receipt: payment.receipt, status: payment.status });
      if (shouldAutoEmailReceipt() && payment.customerEmail) {
        void sendPaymentReceiptEmail({
          receipt: payment.receipt,
          customerName: payment.customerName,
          customerEmail: payment.customerEmail,
          amountINR: payment.refundAmountINR ?? payment.amountINR,
          purpose: payment.purpose,
          methodLabel: payment.method === 'razorpay' ? 'Razorpay Refund' : 'Manual Refund',
          statusLabel: 'Refunded',
          referenceId: payment.razorpayRefundId || payment.utrRef,
        });
      }
      res.json({ payment });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Unknown API routes return JSON 404
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe JSON error handler prevents malformed request bodies from returning HTML stack traces
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError || err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      console.error('Unhandled API error:', err.message);
      res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
        error: 'Internal server error.',
      });
      return;
    }
    next(err);
  });

  // Mount Vite middleware in development or static dist in production
  if (!isProduction) {
    // Respect AI Studio's DISABLE_HMR flag before vite.config.ts evaluates hmr/watch
    // and serve a clean no-HMR /@vite/client module so Vite 8 never attempts an
    // unreachable WebSocket connection to port 24678.
    process.env.DISABLE_HMR = 'true';
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (typeof url !== 'string' || (url[0] !== '.' && url[0] !== '/')) return url;
  const hashIdx = url.indexOf('#');
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const noHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const qIdx = noHash.indexOf('?');
  const pathname = qIdx >= 0 ? noHash.slice(0, qIdx) : noHash;
  const search = qIdx >= 0 ? noHash.slice(qIdx + 1) : '';
  return pathname + '?' + queryToInject + (search ? '&' + search : '') + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Create HTTP server + Authenticated WebSocket / WebRTC Signaling Hub (/api/ws)
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/api/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const origin = req.headers.origin;
      if (typeof origin === 'string' && !isAllowedCorsOrigin(origin, req.headers.host)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const authTimer = setTimeout(() => {
      if (!authedSockets.has(ws)) {
        ws.close(4401, 'Auth timeout');
      }
    }, 8000);

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!authedSockets.has(ws)) {
        if (msg.type !== 'auth' || typeof msg.token !== 'string') {
          ws.close(4401, 'Auth frame required');
          return;
        }
        try {
          const verified = await verifyFirebaseTokenString(msg.token);
          if (!verified || !verified.active || !isStaffRole(verified.role)) {
            ws.close(4403, 'Staff/Owner access required');
            return;
          }
          clearTimeout(authTimer);
          authedSockets.set(ws, {
            uid: verified.uid,
            email: verified.email,
            role: verified.role,
            displayName: verified.displayName,
            room: 'showroom-ops',
          });
          ws.send(
            JSON.stringify({
              type: 'auth:ok',
              role: verified.role,
              peers: authedSockets.size,
              at: new Date().toISOString(),
            })
          );
        } catch (err) {
          const code = (err as { status?: number })?.status === 503 ? 1011 : 4401;
          ws.close(code, code === 1011 ? 'Auth service unavailable' : 'Invalid token');
        }
        return;
      }

      const meta = authedSockets.get(ws)!;
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', at: new Date().toISOString() }));
        return;
      }
      // WebRTC signaling relay (offer / answer / ice-candidate) within authenticated room
      if (
        msg.type === 'webrtc:offer' ||
        msg.type === 'webrtc:answer' ||
        msg.type === 'webrtc:ice' ||
        msg.type === 'webrtc:join'
      ) {
        const relay = JSON.stringify({
          type: msg.type,
          fromUid: meta.uid,
          fromName: meta.displayName,
          room: safeStr(msg.room, 48) || meta.room,
          signal: msg.signal ?? null,
          at: new Date().toISOString(),
        });
        for (const [peer, peerMeta] of authedSockets.entries()) {
          if (peer !== ws && peer.readyState === WebSocket.OPEN && isStaffRole(peerMeta.role)) {
            peer.send(relay);
          }
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      authedSockets.delete(ws);
    });
  });

  // Start MQTT auto-connect quietly if configured via server secrets
  initMqttIfConfigured();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Narayan Smart Showroom OS listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
