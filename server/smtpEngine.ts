import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const PREFS_FILE = path.join(DATA_DIR, 'smtp-prefs.json');

const DEFAULT_OWNER_EMAIL = 'laxminarayan34939@gmail.com';
const EMAIL_RE = /^[^\s@<>"'`,;:\\/[\]()]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const MAX_LOGS = 50;

export interface SmtpPreferences {
  notifyOnNewInquiry: boolean;
  notifyCustomerOnReply: boolean;
  adminNotifyEmail: string;
  fromName: string;
  replyTo: string;
}

export interface SmtpDeliveryLog {
  id: string;
  at: string;
  to: string;
  subject: string;
  category: 'test' | 'inquiry_alert' | 'inquiry_receipt' | 'inquiry_reply' | 'direct';
  status: 'sent' | 'failed';
  detail: string;
}

interface PersistedSmtpState {
  prefs: SmtpPreferences;
  logs: SmtpDeliveryLog[];
}

interface EnvSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  adminEmail: string;
}

function defaultPrefs(): SmtpPreferences {
  return {
    notifyOnNewInquiry: true,
    notifyCustomerOnReply: true,
    adminNotifyEmail: process.env.SMTP_ADMIN_EMAIL?.trim() || DEFAULT_OWNER_EMAIL,
    fromName: 'Narayan Smart Showroom',
    replyTo: '',
  };
}

function readPersisted(): PersistedSmtpState {
  try {
    if (!fs.existsSync(PREFS_FILE)) {
      return { prefs: defaultPrefs(), logs: [] };
    }
    const raw = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')) as Partial<PersistedSmtpState>;
    const base = defaultPrefs();
    return {
      prefs: {
        notifyOnNewInquiry: raw.prefs?.notifyOnNewInquiry !== false,
        notifyCustomerOnReply: raw.prefs?.notifyCustomerOnReply !== false,
        adminNotifyEmail:
          typeof raw.prefs?.adminNotifyEmail === 'string' && raw.prefs.adminNotifyEmail.trim()
            ? raw.prefs.adminNotifyEmail.trim().slice(0, 160)
            : base.adminNotifyEmail,
        fromName:
          typeof raw.prefs?.fromName === 'string' && raw.prefs.fromName.trim()
            ? raw.prefs.fromName.trim().slice(0, 100)
            : base.fromName,
        replyTo: typeof raw.prefs?.replyTo === 'string' ? raw.prefs.replyTo.trim().slice(0, 160) : '',
      },
      logs: Array.isArray(raw.logs) ? raw.logs.slice(0, MAX_LOGS) : [],
    };
  } catch {
    return { prefs: defaultPrefs(), logs: [] };
  }
}

function savePersisted(state: PersistedSmtpState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpFile = `${PREFS_FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(DATA_DIR, 0o700);
    fs.chmodSync(tmpFile, 0o600);
  } catch {
    // Ignore chmod error if unsupported
  }
  fs.renameSync(tmpFile, PREFS_FILE);
}

let state: PersistedSmtpState = readPersisted();

function getEnvConfig(): EnvSmtpConfig {
  const host = (process.env.SMTP_HOST || '').trim();
  const parsedPort = Number(process.env.SMTP_PORT || '587');
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' || secureEnv === '1' || (secureEnv === '' && port === 465);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const from = (process.env.SMTP_FROM || '').trim();
  const adminEmail = (process.env.SMTP_ADMIN_EMAIL || '').trim();
  return { host, port, secure, user, pass, from, adminEmail };
}

export function isSmtpConfigured(): boolean {
  const cfg = getEnvConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export function stripHeaderBreaks(val: string, maxLen: number): string {
  return val.replace(/[\r\n\0]+/g, ' ').trim().slice(0, maxLen);
}

export function isValidEmail(val: string): boolean {
  const clean = val.trim();
  if (!clean || clean.length > 254 || /[\r\n\0]/.test(clean)) return false;
  return EMAIL_RE.test(clean);
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmailOrUser(raw: string): string {
  if (!raw) return '';
  const atIdx = raw.indexOf('@');
  if (atIdx > 0) {
    const local = raw.slice(0, atIdx);
    const domain = raw.slice(atIdx);
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}***${domain}`;
  }
  if (raw.length <= 4) return '****';
  return `${raw.slice(0, 2)}***${raw.slice(-1)}`;
}

function buildFromHeader(cfg: EnvSmtpConfig, prefs: SmtpPreferences): string {
  const rawFrom = cfg.from || cfg.user;
  const safeName = stripHeaderBreaks(prefs.fromName || 'Narayan Smart Showroom', 80).replace(/["<>]/g, '');
  if (!rawFrom) return safeName;
  if (rawFrom.includes('<') && rawFrom.includes('>')) {
    return stripHeaderBreaks(rawFrom, 200);
  }
  if (isValidEmail(rawFrom)) {
    return `"${safeName}" <${rawFrom}>`;
  }
  return stripHeaderBreaks(rawFrom, 200);
}

function createTransporter(): { transporter: Transporter; cfg: EnvSmtpConfig } {
  const cfg = getEnvConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error(
      'SMTP is not configured yet. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in server environment secrets.'
    );
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
  return { transporter, cfg };
}

function appendLog(entry: Omit<SmtpDeliveryLog, 'id' | 'at'>): void {
  const log: SmtpDeliveryLog = {
    id: `mail_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    at: new Date().toISOString(),
    ...entry,
  };
  state.logs = [log, ...state.logs].slice(0, MAX_LOGS);
  savePersisted(state);
}

function buildEmailLayout(params: {
  businessName: string;
  heading: string;
  intro: string;
  rows?: Array<{ label: string; value: string }>;
  bodyText?: string;
  footerNote?: string;
}): { html: string; text: string } {
  const safeBiz = escapeHtml(params.businessName);
  const safeHeading = escapeHtml(params.heading);
  const safeIntro = escapeHtml(params.intro);
  const rowsHtml = (params.rows || [])
    .filter((r) => r.value.trim().length > 0)
    .map(
      (r) =>
        `<tr>
          <td style="padding:8px 12px;border-bottom:1px solid #2a211b;color:#a69b90;font-size:13px;width:140px;vertical-align:top;">${escapeHtml(r.label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #2a211b;color:#f5efe8;font-size:13px;">${escapeHtml(r.value)}</td>
        </tr>`
    )
    .join('');

  const bodyHtml = params.bodyText
    ? `<div style="margin-top:16px;padding:14px;background:#1b1612;border:1px solid #322820;border-radius:6px;color:#e8ddd1;font-size:14px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(params.bodyText)}</div>`
    : '';

  const footerHtml = params.footerNote
    ? `<p style="margin:20px 0 0;color:#8c8177;font-size:12px;">${escapeHtml(params.footerNote)}</p>`
    : '';

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#0c0a09;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f5efe8;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#14100d;border:1px solid #2a211b;border-radius:10px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#1b1612;border-bottom:1px solid #2e251e;">
        <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#d99b58;">${safeBiz}</p>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;color:#f5efe8;">${safeHeading}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#c5b9ad;">${safeIntro}</p>
        ${rowsHtml ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #2a211b;border-radius:6px;">${rowsHtml}</table>` : ''}
        ${bodyHtml}
        ${footerHtml}
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    params.businessName,
    params.heading,
    '',
    params.intro,
    ...(params.rows || []).filter((r) => r.value.trim().length > 0).map((r) => `${r.label}: ${r.value}`),
    ...(params.bodyText ? ['', params.bodyText] : []),
    ...(params.footerNote ? ['', params.footerNote] : []),
  ];
  return { html, text: textParts.join('\n') };
}

export function getSmtpStatus() {
  const cfg = getEnvConfig();
  return {
    configured: Boolean(cfg.host && cfg.user && cfg.pass),
    host: cfg.host || '',
    port: cfg.port,
    secure: cfg.secure,
    userMasked: maskEmailOrUser(cfg.user),
    fromConfigured: Boolean(cfg.from || cfg.user),
    fromPreview: cfg.from ? stripHeaderBreaks(cfg.from, 160) : maskEmailOrUser(cfg.user),
    envAdminEmail: cfg.adminEmail ? maskEmailOrUser(cfg.adminEmail) : '',
    missingVars: [
      !cfg.host ? 'SMTP_HOST' : '',
      !cfg.user ? 'SMTP_USER' : '',
      !cfg.pass ? 'SMTP_PASS' : '',
    ].filter(Boolean),
    prefs: state.prefs,
    recentLogs: state.logs.slice(0, 20),
  };
}

export function updateSmtpPrefs(input: Record<string, unknown>): SmtpPreferences {
  const adminNotifyEmailRaw =
    typeof input.adminNotifyEmail === 'string' ? input.adminNotifyEmail.trim() : state.prefs.adminNotifyEmail;
  if (adminNotifyEmailRaw && !isValidEmail(adminNotifyEmailRaw)) {
    throw new Error('Admin alert email address is invalid.');
  }
  const replyToRaw = typeof input.replyTo === 'string' ? input.replyTo.trim() : state.prefs.replyTo;
  if (replyToRaw && !isValidEmail(replyToRaw)) {
    throw new Error('Reply-To email address is invalid.');
  }
  const fromName =
    typeof input.fromName === 'string' && input.fromName.trim()
      ? stripHeaderBreaks(input.fromName, 80)
      : state.prefs.fromName;

  state.prefs = {
    notifyOnNewInquiry:
      typeof input.notifyOnNewInquiry === 'boolean' ? input.notifyOnNewInquiry : state.prefs.notifyOnNewInquiry,
    notifyCustomerOnReply:
      typeof input.notifyCustomerOnReply === 'boolean'
        ? input.notifyCustomerOnReply
        : state.prefs.notifyCustomerOnReply,
    adminNotifyEmail: adminNotifyEmailRaw,
    fromName,
    replyTo: replyToRaw,
  };
  savePersisted(state);
  return state.prefs;
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; host: string; port: number; secure: boolean }> {
  const { transporter, cfg } = createTransporter();
  await transporter.verify();
  return { ok: true, host: cfg.host, port: cfg.port, secure: cfg.secure };
}

export async function sendSmtpEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  category: SmtpDeliveryLog['category'];
  replyTo?: string;
}): Promise<{ messageId: string }> {
  const to = stripHeaderBreaks(params.to, 254);
  if (!isValidEmail(to)) {
    throw new Error('Recipient email address is invalid.');
  }
  const subject = stripHeaderBreaks(params.subject, 180) || 'Message from Showroom';
  const { transporter, cfg } = createTransporter();

  const replyToCandidate = stripHeaderBreaks(params.replyTo || state.prefs.replyTo || '', 254);
  const safeReplyTo = replyToCandidate && isValidEmail(replyToCandidate) ? replyToCandidate : undefined;

  try {
    const info = await transporter.sendMail({
      from: buildFromHeader(cfg, state.prefs),
      to,
      replyTo: safeReplyTo,
      subject,
      text: params.text,
      html: params.html,
    });
    appendLog({
      to: maskEmailOrUser(to),
      subject,
      category: params.category,
      status: 'sent',
      detail: info.messageId ? `Accepted (${info.messageId.slice(0, 48)})` : 'Accepted by SMTP relay',
    });
    return { messageId: info.messageId || '' };
  } catch (err) {
    const msg = (err as Error).message || 'SMTP send failed.';
    appendLog({
      to: maskEmailOrUser(to),
      subject,
      category: params.category,
      status: 'failed',
      detail: msg.slice(0, 180),
    });
    throw err;
  }
}

export async function sendTestSmtpEmail(to: string, requestedBy: string): Promise<{ messageId: string }> {
  const layout = buildEmailLayout({
    businessName: state.prefs.fromName || 'Narayan Smart Showroom',
    heading: 'SMTP Configuration Verified',
    intro: 'This is a test email sent from your Admin ERP SMTP settings to confirm live email delivery.',
    rows: [
      { label: 'Requested By', value: requestedBy },
      { label: 'Sent At', value: new Date().toISOString() },
    ],
    footerNote: 'No action is needed. Your showroom notifications are ready to send.',
  });
  return sendSmtpEmail({
    to,
    subject: `${state.prefs.fromName || 'Narayan Smart Showroom'} — SMTP Test Successful`,
    text: layout.text,
    html: layout.html,
    category: 'test',
  });
}

export async function sendDirectShowroomEmail(params: {
  to: string;
  subject: string;
  message: string;
  senderName: string;
  replyTo?: string;
}): Promise<{ messageId: string }> {
  const cleanMsg = params.message.trim().slice(0, 4000);
  if (!cleanMsg) throw new Error('Email message body cannot be empty.');
  const layout = buildEmailLayout({
    businessName: state.prefs.fromName || 'Narayan Smart Showroom',
    heading: stripHeaderBreaks(params.subject, 120),
    intro: `Hello, you have a new message from ${params.senderName} at ${state.prefs.fromName || 'Narayan Smart Showroom'}.`,
    bodyText: cleanMsg,
    footerNote: 'Reply directly to this email if you need any further assistance.',
  });
  return sendSmtpEmail({
    to: params.to,
    subject: params.subject,
    text: layout.text,
    html: layout.html,
    category: 'direct',
    replyTo: params.replyTo,
  });
}

export async function sendNewInquiryEmails(inquiry: {
  inquiryNo: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  subject: string;
  message: string;
  itemCount: number;
}): Promise<void> {
  if (!isSmtpConfigured() || !state.prefs.notifyOnNewInquiry) return;

  const cfg = getEnvConfig();
  const adminTarget = state.prefs.adminNotifyEmail || cfg.adminEmail || DEFAULT_OWNER_EMAIL;
  const bizName = state.prefs.fromName || 'Narayan Smart Showroom';

  if (isValidEmail(adminTarget)) {
    const adminLayout = buildEmailLayout({
      businessName: bizName,
      heading: `New Inquiry: ${inquiry.inquiryNo}`,
      intro: 'A customer submitted a new quote or service inquiry from the Customer Website.',
      rows: [
        { label: 'Inquiry No', value: inquiry.inquiryNo },
        { label: 'Customer', value: inquiry.customerName },
        { label: 'Email', value: inquiry.customerEmail || 'Not provided' },
        { label: 'Phone', value: inquiry.phone || 'Not provided' },
        { label: 'Subject', value: inquiry.subject },
        { label: 'Basket Items', value: String(inquiry.itemCount) },
      ],
      bodyText: inquiry.message || undefined,
      footerNote: 'Open Admin ERP → Customers → Portal Inquiries to respond or convert to a customer.',
    });
    try {
      await sendSmtpEmail({
        to: adminTarget,
        subject: `[${inquiry.inquiryNo}] ${inquiry.subject}`,
        text: adminLayout.text,
        html: adminLayout.html,
        category: 'inquiry_alert',
        replyTo: isValidEmail(inquiry.customerEmail) ? inquiry.customerEmail : undefined,
      });
    } catch {
      // Logged inside sendSmtpEmail; do not fail inquiry creation
    }
  }

  if (isValidEmail(inquiry.customerEmail)) {
    const custLayout = buildEmailLayout({
      businessName: bizName,
      heading: `We received your request (${inquiry.inquiryNo})`,
      intro: `Hello ${inquiry.customerName}, thank you for contacting ${bizName}. Our team has received your inquiry and will reply shortly.`,
      rows: [
        { label: 'Reference', value: inquiry.inquiryNo },
        { label: 'Subject', value: inquiry.subject },
        { label: 'Items Included', value: String(inquiry.itemCount) },
      ],
      bodyText: inquiry.message || undefined,
      footerNote: 'You can track updates anytime inside My Inquiries on our website.',
    });
    try {
      await sendSmtpEmail({
        to: inquiry.customerEmail,
        subject: `Request Received: ${inquiry.inquiryNo} — ${bizName}`,
        text: custLayout.text,
        html: custLayout.html,
        category: 'inquiry_receipt',
      });
    } catch {
      // Logged inside sendSmtpEmail; do not fail inquiry creation
    }
  }
}

export async function sendInquiryReplyEmail(params: {
  inquiryNo: string;
  customerName: string;
  customerEmail: string;
  subject: string;
  status: string;
  adminNote?: string;
}): Promise<void> {
  if (!isSmtpConfigured() || !state.prefs.notifyCustomerOnReply) return;
  if (!isValidEmail(params.customerEmail)) return;

  const bizName = state.prefs.fromName || 'Narayan Smart Showroom';
  const statusLabel = params.status.charAt(0).toUpperCase() + params.status.slice(1);
  const layout = buildEmailLayout({
    businessName: bizName,
    heading: `Update on your inquiry (${params.inquiryNo})`,
    intro: `Hello ${params.customerName}, there is a new update regarding "${params.subject}".`,
    rows: [
      { label: 'Reference', value: params.inquiryNo },
      { label: 'Status', value: statusLabel },
    ],
    bodyText: params.adminNote || undefined,
    footerNote: `Thank you for choosing ${bizName}.`,
  });

  try {
    await sendSmtpEmail({
      to: params.customerEmail,
      subject: `Update on ${params.inquiryNo}: ${statusLabel} — ${bizName}`,
      text: layout.text,
      html: layout.html,
      category: 'inquiry_reply',
    });
  } catch {
    // Logged inside sendSmtpEmail; do not fail status update
  }
}

export async function sendPaymentReceiptEmail(params: {
  receipt: string;
  customerName: string;
  customerEmail: string;
  amountINR: number;
  purpose: string;
  methodLabel: string;
  statusLabel: string;
  referenceId?: string;
}): Promise<void> {
  if (!isSmtpConfigured() || !isValidEmail(params.customerEmail)) return;
  const bizName = state.prefs.fromName || 'Narayan Smart Showroom';
  const rows = [
    { label: 'Receipt No.', value: params.receipt },
    { label: 'Amount', value: `INR ${params.amountINR.toFixed(2)}` },
    { label: 'Method', value: params.methodLabel },
    { label: 'Status', value: params.statusLabel },
    { label: 'Purpose', value: params.purpose },
  ];
  if (params.referenceId) {
    rows.push({ label: 'Reference', value: params.referenceId });
  }
  const layout = buildEmailLayout({
    businessName: bizName,
    heading: `Payment ${params.statusLabel}: ${params.receipt}`,
    intro: `Hello ${params.customerName || 'Customer'}, here is your payment summary from ${bizName}.`,
    rows,
    footerNote: 'Thank you for your business. Save this email for your records.',
  });
  try {
    await sendSmtpEmail({
      to: params.customerEmail,
      subject: `Payment ${params.statusLabel}: ${params.receipt} — ${bizName}`,
      text: layout.text,
      html: layout.html,
      category: 'direct',
    });
  } catch {
    // Do not fail payment flow if email delivery fails
  }
}

