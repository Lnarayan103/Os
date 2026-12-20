import { auth } from './firebase';
import type {
  ApprovalRequest,
  AuditLogEvent,
  Category,
  CustomerInquiry,
  InquiryItem,
  InquiryStatus,
  McpScope,
  McpTokenMeta,
  Product,
  ServiceOffering,
} from '../types/erp';

export interface ApiHealth {
  status: string;
  service: string;
  version: string;
  projectId: string;
  databaseId: string;
  endpoints: string[];
}

export interface ApiStoreProfile {
  businessName: string;
  legalName?: string;
  gstin?: string;
  stateName?: string;
  stateCode: string;
  address?: string;
  phone?: string;
  email?: string;
  upiId?: string;
  invoiceTerms?: string;
  taxSlabs: number[];
  configured: boolean;
}

export interface ApiCatalogProduct extends Omit<Product, 'costPrice' | 'reorderLevel' | 'totalStock' | 'stockByWarehouse' | 'createdBy'> {
  gstAmount: number;
  priceInclGst: number;
  availability: 'in_stock' | 'low_stock' | 'on_order';
  costPrice?: number;
  totalStock?: number;
}

export interface ApiAdminSummary {
  totalProducts: number;
  lowStockCount: number;
  categoryCount: number;
  customerCount: number;
  invoiceCount: number;
  openWorkOrders: number;
  inquiryCount: number;
  newInquiries: number;
  totalSales: number;
  totalReceivables: number;
  gstCollected: number;
  recentInquiries: CustomerInquiry[];
}

export interface PublicBusinessProfile {
  businessName: string;
  legalName: string;
  tagline: string;
  description: string;
  gstin: string;
  stateName: string;
  stateCode: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  hours: string;
  upiId: string;
}

export interface PublicShowroomPayload {
  profile: PublicBusinessProfile;
  services: ServiceOffering[];
  categories: Array<{ id: string; name: string; description: string; defaultGstRate: number }>;
  catalogCount: number;
  updatedAt: string | null;
}

export interface AdminMcpStatePayload {
  tokens: McpTokenMeta[];
  approvals: ApprovalRequest[];
  services: ServiceOffering[];
  publicProfile: PublicBusinessProfile;
  snapshotSyncedAt: string | null;
  snapshotSyncedBy: string;
  auditLog: AuditLogEvent[];
  envMasterConfigured: boolean;
  allScopes: McpScope[];
}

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

export interface SmtpStatusPayload {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  userMasked: string;
  fromConfigured: boolean;
  fromPreview: string;
  envAdminEmail: string;
  missingVars: string[];
  prefs: SmtpPreferences;
  recentLogs: SmtpDeliveryLog[];
}

export interface ImapStatusPayload {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  userMasked: string;
  missingVars: string[];
}

export interface ImapMessageItem {
  uid: number;
  subject: string;
  from: string;
  date: string;
  seen: boolean;
  snippet: string;
}

export interface MqttStatusPayload {
  configured: boolean;
  connected: boolean;
  brokerDisplay: string;
  userMasked: string;
  topicPrefix: string;
  subscribedTopic: string;
  lastMessageAt: string | null;
  lastError: string;
  latestTopics: Array<{ topic: string; value: string; at: string }>;
  recentEvents: Array<{ id: string; at: string; topic: string; payload: string; direction: 'in' | 'out' }>;
  missingVars: string[];
}

export interface NetEdgeInfo {
  edgeProtocol: string;
  containerHttpVersion: string;
  altSvcHeaderPresent: boolean;
  httpsEnforced: boolean;
  http3Note: string;
  allowedNtpServers: string[];
  wsEndpoint: string;
  wsConnectedStaff: number;
  serverUtc: string;
}

export interface InfraGatewayTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  createdBy: string;
  createdAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
}

export interface InfraNodeSnapshot {
  nodeId: string;
  nodeName: string;
  version: string;
  lastHeartbeatAt: string;
  localIp: string;
  dhcpLeases: Array<{ ip: string; mac: string; hostname: string; expiresAt: string; reserved?: boolean }>;
  snmpDevices: Array<{
    name: string;
    host: string;
    status: 'online' | 'degraded' | 'offline';
    uptime: string;
    cpuPercent?: number;
    memoryPercent?: number;
    notes?: string;
  }>;
  sshHosts: Array<{ alias: string; host: string; port: number; status: 'reachable' | 'unreachable'; lastCheckAt: string }>;
  sftpEndpoints: Array<{ alias: string; host: string; remotePath: string; status: 'ready' | 'offline'; lastTransferAt?: string }>;
  wireGuardPeers: Array<{
    name: string;
    publicKeyFingerprint: string;
    allowedIps: string;
    latestHandshake: string;
    transferRx: string;
    transferTx: string;
    status: 'active' | 'idle' | 'disabled';
  }>;
}

export type InfraTaskAction = 'dhcp_reservation' | 'ssh_command' | 'sftp_transfer' | 'wireguard_peer' | 'snmp_poll';

export interface InfraTaskItem {
  id: string;
  taskNo: string;
  action: InfraTaskAction;
  title: string;
  targetNodeId: string;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending_approval' | 'approved' | 'rejected' | 'completed' | 'failed';
  requestedBy: string;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  resultNote?: string;
  completedAt?: string;
}

export interface InfraStatePayload {
  tokens: InfraGatewayTokenMeta[];
  nodes: InfraNodeSnapshot[];
  tasks: InfraTaskItem[];
  auditLog: AuditLogEvent[];
  allowedSshTemplates: string[];
}

export type PaymentMethod = 'razorpay' | 'upi_manual';
export type PaymentStatus = 'created' | 'pending_verification' | 'captured' | 'failed' | 'rejected' | 'refunded';

export interface PublicPaymentConfig {
  razorpayEnabled: boolean;
  keyId: string;
  upiEnabled: boolean;
  upiId: string;
  payeeName: string;
  gstNote: string;
  currency: 'INR';
  minAmountINR: number;
  maxAmountINR: number;
}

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

export interface PublicPaymentRequest {
  receipt: string;
  purpose: string;
  invoiceRef: string;
  customerFirstName: string;
  amountINR: number;
  amountPaise: number;
  currency: 'INR';
  status: PaymentStatus;
  method: PaymentMethod;
  razorpayOrderId: string;
  upiUri: string;
  upiId: string;
  utrRef: string;
  createdAt: string;
}

export interface AdminPaymentsOverviewPayload {
  summary: {
    capturedTotalINR: number;
    capturedTodayINR: number;
    pendingCount: number;
    refundedTotalINR: number;
    failedCount: number;
    totalCount: number;
  };
  envStatus: {
    razorpayConfigured: boolean;
    razorpayMode: 'live' | 'test' | 'unconfigured';
    keyIdPreview: string;
    webhookConfigured: boolean;
    missingVars: string[];
  };
  config: PaymentConfig;
  effectiveUpiId: string;
  imapStatus?: {
    configured: boolean;
    host: string;
    userMasked: string;
  };
  payments: PaymentRecord[];
  auditLog: AuditLogEvent[];
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to connect to the showroom API.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Unexpected response from API (${res.status}).`);
  }
  if (!res.ok) {
    const msg = (data as { error?: string })?.error || `Request failed (${res.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

export const showroomApi = {
  health: () => requestJson<ApiHealth>('/api/health'),

  getStore: async () =>
    requestJson<ApiStoreProfile>('/api/store', {
      headers: await getBearerHeaders(),
    }),

  getCategories: async () =>
    requestJson<{ count: number; items: Category[] }>('/api/categories', {
      headers: await getBearerHeaders(),
    }),

  getProducts: async (params?: { categoryId?: string; q?: string; inStock?: boolean; includeInactive?: boolean }) => {
    const sp = new URLSearchParams();
    if (params?.categoryId) sp.set('categoryId', params.categoryId);
    if (params?.q) sp.set('q', params.q);
    if (params?.inStock) sp.set('inStock', 'true');
    if (params?.includeInactive) sp.set('includeInactive', 'true');
    const qs = sp.toString();
    return requestJson<{ count: number; items: ApiCatalogProduct[] }>(`/api/products${qs ? `?${qs}` : ''}`, {
      headers: await getBearerHeaders(),
    });
  },

  getInquiries: async () =>
    requestJson<{ count: number; items: CustomerInquiry[] }>('/api/inquiries', {
      headers: await getBearerHeaders(),
    }),

  createInquiry: async (payload: {
    inquiryNo?: string;
    customerName: string;
    customerEmail: string;
    phone: string;
    subject: string;
    message?: string;
    items: InquiryItem[];
  }) =>
    requestJson<{ id: string } & CustomerInquiry>('/api/inquiries', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  getAdminSummary: async () =>
    requestJson<ApiAdminSummary>('/api/admin/summary', {
      headers: await getBearerHeaders(),
    }),

  updateInquiryStatus: async (id: string, status: InquiryStatus, adminNote?: string) =>
    requestJson<{ id: string; status: InquiryStatus; adminNote?: string }>(
      `/api/admin/inquiries/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: await getBearerHeaders(),
        body: JSON.stringify(adminNote !== undefined ? { status, adminNote } : { status }),
      }
    ),

  deleteInquiry: async (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/admin/inquiries/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: await getBearerHeaders(),
    }),

  convertInquiryToCustomer: async (id: string) =>
    requestJson<{ customerId: string }>(`/api/admin/customers/from-inquiry/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),

  // Public standalone Customer Website data (business profile + services offered)
  getPublicShowroom: () => requestJson<PublicShowroomPayload>('/api/public/showroom'),

  // Owner MCP, Access Tokens, Approval Queue & Services management
  getMcpState: async () =>
    requestJson<AdminMcpStatePayload>('/api/admin/mcp/state', {
      headers: await getBearerHeaders(),
    }),

  createMcpToken: async (payload: { name: string; scopes: McpScope[]; expiresInDays: number | null }) =>
    requestJson<{ meta: McpTokenMeta; rawToken: string }>('/api/admin/mcp/tokens', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  revokeMcpToken: async (id: string) =>
    requestJson<{ revoked: boolean; id: string }>(`/api/admin/mcp/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: await getBearerHeaders(),
    }),

  syncMcpSnapshot: async (payload: Record<string, unknown>) =>
    requestJson<{ syncedAt: string }>('/api/admin/mcp/sync-snapshot', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  savePublicProfile: async (payload: Partial<PublicBusinessProfile>) =>
    requestJson<PublicBusinessProfile>('/api/admin/mcp/storefront', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  saveService: async (payload: Partial<ServiceOffering>) =>
    requestJson<ServiceOffering>('/api/admin/services', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  deleteService: async (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/admin/services/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: await getBearerHeaders(),
    }),

  approveRequest: async (id: string, decisionNote?: string) =>
    requestJson<{ approval: ApprovalRequest }>(`/api/admin/mcp/approvals/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ decisionNote }),
    }),

  rejectRequest: async (id: string, decisionNote?: string) =>
    requestJson<{ approval: ApprovalRequest }>(`/api/admin/mcp/approvals/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ decisionNote }),
    }),

  // Owner SMTP Email Service & Staff Direct Email
  getSmtpStatus: async () =>
    requestJson<SmtpStatusPayload>('/api/admin/smtp/status', {
      headers: await getBearerHeaders(),
    }),

  updateSmtpPrefs: async (payload: Partial<SmtpPreferences>) =>
    requestJson<{ prefs: SmtpPreferences }>('/api/admin/smtp/prefs', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  verifySmtp: async () =>
    requestJson<{ ok: boolean; host: string; port: number; secure: boolean }>('/api/admin/smtp/verify', {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),

  sendTestEmail: async (to: string) =>
    requestJson<{ sent: boolean; to: string; messageId: string }>('/api/admin/smtp/test', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ to }),
    }),

  sendDirectEmail: async (payload: { to: string; subject: string; message: string }) =>
    requestJson<{ sent: boolean; to: string; messageId: string }>('/api/admin/smtp/send', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  // IMAP Inbox Sync (Owner-only)
  getImapStatus: async () =>
    requestJson<ImapStatusPayload>('/api/admin/imap/status', {
      headers: await getBearerHeaders(),
    }),

  verifyImap: async () =>
    requestJson<{ ok: boolean; host: string; port: number; totalMessages: number }>('/api/admin/imap/verify', {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),

  getImapMessages: async (limit = 15) =>
    requestJson<{ count: number; items: ImapMessageItem[] }>(`/api/admin/imap/messages?limit=${limit}`, {
      headers: await getBearerHeaders(),
    }),

  // MQTT Smart Showroom IoT (Owner-only)
  getMqttStatus: async () =>
    requestJson<MqttStatusPayload>('/api/admin/mqtt/status', {
      headers: await getBearerHeaders(),
    }),

  connectMqtt: async () =>
    requestJson<{ started: boolean; subscribedTopic: string }>('/api/admin/mqtt/connect', {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),

  disconnectMqtt: async () =>
    requestJson<{ connected: boolean }>('/api/admin/mqtt/disconnect', {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),

  publishMqtt: async (topic: string, payload: string) =>
    requestJson<{ published: boolean }>('/api/admin/mqtt/publish', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ topic, payload }),
    }),

  // Network Diagnostics (DNS/DoH, NTP, TLS 1.3, HTTP/3 Edge)
  getNetEdgeInfo: async () =>
    requestJson<NetEdgeInfo>('/api/admin/net/edge', {
      headers: await getBearerHeaders(),
    }),

  runDnsLookup: async (payload: { domain: string; type: string; mode: 'system' | 'doh' }) =>
    requestJson<{ domain: string; type: string; mode: string; elapsedMs: number; answers: Array<{ data: string; ttl?: number }> }>(
      '/api/admin/net/dns',
      {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify(payload),
      }
    ),

  checkNtpSync: async (server: string) =>
    requestJson<{ server: string; ntpUtc: string; serverUtc: string; offsetMs: number; roundTripMs: number }>(
      '/api/admin/net/ntp',
      {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ server }),
      }
    ),

  inspectTls: async (domain: string) =>
    requestJson<{
      host: string;
      protocol: string;
      cipher: string;
      issuer: string;
      subject: string;
      validFrom: string;
      validTo: string;
      daysRemaining: number;
      authorized: boolean;
    }>('/api/admin/net/tls', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ domain }),
    }),

  // Option 3 LAN Gateway & Strict Approval Control Plane
  getInfraState: async () =>
    requestJson<InfraStatePayload>('/api/admin/infra/state', {
      headers: await getBearerHeaders(),
    }),

  createGatewayToken: async (name: string) =>
    requestJson<{ meta: InfraGatewayTokenMeta; rawToken: string }>('/api/admin/infra/tokens', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ name }),
    }),

  revokeGatewayToken: async (id: string) =>
    requestJson<{ revoked: boolean; id: string }>(`/api/admin/infra/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: await getBearerHeaders(),
    }),

  createInfraTask: async (payload: {
    action: InfraTaskAction;
    title: string;
    targetNodeId: string;
    summary: string;
    payload: Record<string, unknown>;
  }) =>
    requestJson<{ task: InfraTaskItem }>('/api/admin/infra/tasks', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  approveInfraTask: async (id: string, decisionNote?: string) =>
    requestJson<{ task: InfraTaskItem }>(`/api/admin/infra/tasks/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ decisionNote }),
    }),

  rejectInfraTask: async (id: string, decisionNote?: string) =>
    requestJson<{ task: InfraTaskItem }>(`/api/admin/infra/tasks/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ decisionNote }),
    }),

  // Payment Gateway (Public Customer Checkout + Admin Control Plane)
  getPublicPaymentConfig: () => requestJson<PublicPaymentConfig>('/api/payments/public-config'),

  getPublicPaymentRequest: (receipt: string) =>
    requestJson<PublicPaymentRequest>(`/api/payments/request/${encodeURIComponent(receipt)}`),

  createPaymentOrder: (payload: {
    receipt?: string;
    method: PaymentMethod;
    amountINR?: number;
    purpose?: string;
    invoiceRef?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }) =>
    requestJson<{
      mode: PaymentMethod;
      payment: PaymentRecord;
      keyId: string;
      upiId: string;
      payeeName: string;
    }>('/api/payments/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  verifyRazorpayPayment: (payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) =>
    requestJson<{ verified: boolean; payment: PaymentRecord }>('/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  submitUpiReference: (payload: { receipt: string; utrRef: string; customerEmail?: string }) =>
    requestJson<{ submitted: boolean; status: PaymentStatus; receipt: string; utrRef: string }>(
      '/api/payments/upi-submit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  getAdminPaymentsOverview: async () =>
    requestJson<AdminPaymentsOverviewPayload>('/api/admin/payments/overview', {
      headers: await getBearerHeaders(),
    }),

  savePaymentConfig: async (payload: Partial<PaymentConfig>) =>
    requestJson<{ config: PaymentConfig }>('/api/admin/payments/config', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  testRazorpayConnection: async () =>
    requestJson<{ ok: boolean; mode: 'live' | 'test'; keyPreview: string }>(
      '/api/admin/payments/test-connection',
      {
        method: 'POST',
        headers: await getBearerHeaders(),
      }
    ),

  createPaymentLink: async (payload: {
    amountINR: number;
    purpose: string;
    invoiceRef?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    method?: PaymentMethod;
  }) =>
    requestJson<{ payment: PaymentRecord; payUrl: string }>('/api/admin/payments/links', {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify(payload),
    }),

  verifyManualPayment: async (id: string, decision: 'captured' | 'rejected', note?: string) =>
    requestJson<{ payment: PaymentRecord }>(`/api/admin/payments/${encodeURIComponent(id)}/verify-manual`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ decision, note }),
    }),

  refundPayment: async (id: string, amountINR?: number, note?: string) =>
    requestJson<{ payment: PaymentRecord }>(`/api/admin/payments/${encodeURIComponent(id)}/refund`, {
      method: 'POST',
      headers: await getBearerHeaders(),
      body: JSON.stringify({ amountINR, note }),
    }),

  reconcilePaymentsWithImap: async () =>
    requestJson<{
      scannedEmails: number;
      autoVerifiedCount: number;
      suggestedCount: number;
      checkedAt: string;
    }>('/api/admin/payments/reconcile-imap', {
      method: 'POST',
      headers: await getBearerHeaders(),
    }),
};
