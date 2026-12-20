import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type McpScope =
  | 'read:store'
  | 'read:catalog'
  | 'read:inquiries'
  | 'read:customers'
  | 'read:analytics'
  | 'propose:products'
  | 'propose:services'
  | 'propose:inquiries'
  | 'propose:customers';

export const ALL_MCP_SCOPES: McpScope[] = [
  'read:store',
  'read:catalog',
  'read:inquiries',
  'read:customers',
  'read:analytics',
  'propose:products',
  'propose:services',
  'propose:inquiries',
  'propose:customers',
];

const SCOPE_SET = new Set<string>(ALL_MCP_SCOPES);

export interface StoredToken {
  id: string;
  name: string;
  tokenPrefix: string;
  tokenHash: string;
  scopes: McpScope[];
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  requestCount: number;
  revoked: boolean;
}

export interface ServiceOffering {
  id: string;
  name: string;
  category: string;
  description: string;
  priceLabel: string;
  turnaround: string;
  active: boolean;
  createdAt: string;
}

export type ApprovalAction =
  | 'create_product'
  | 'create_service'
  | 'update_inquiry'
  | 'create_customer';

export interface ApprovalRequest {
  id: string;
  approvalNo: string;
  action: ApprovalAction;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  source: 'mcp' | 'admin_api';
  tokenId: string;
  tokenName: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  executionError?: string;
}

export interface AuditLogEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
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

export interface LiveErpSnapshot {
  syncedAt: string | null;
  syncedBy: string;
  summary: {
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
  };
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  inquiries: Array<Record<string, unknown>>;
}

interface PersistedMcpState {
  tokens: StoredToken[];
  approvals: ApprovalRequest[];
  services: ServiceOffering[];
  publicProfile: PublicBusinessProfile;
  snapshot: LiveErpSnapshot;
  auditLog: AuditLogEvent[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'mcp-state.json');

const DEFAULT_PUBLIC_PROFILE: PublicBusinessProfile = {
  businessName: 'Narayan Smart Showroom',
  legalName: '',
  tagline: 'Showroom products, personal business supply & on-demand services.',
  description:
    'Direct pricing, GST-compliant quotations, and personalized installation or supply services for retail and commercial clients.',
  gstin: '',
  stateName: 'Maharashtra',
  stateCode: '27',
  address: '',
  phone: '',
  whatsapp: '',
  email: '',
  hours: 'Mon - Sat · 10:00 AM - 7:30 PM',
  upiId: '',
};

const DEFAULT_SNAPSHOT: LiveErpSnapshot = {
  syncedAt: null,
  syncedBy: '',
  summary: {
    totalProducts: 0,
    lowStockCount: 0,
    categoryCount: 0,
    customerCount: 0,
    invoiceCount: 0,
    openWorkOrders: 0,
    inquiryCount: 0,
    newInquiries: 0,
    totalSales: 0,
    totalReceivables: 0,
    gstCollected: 0,
  },
  categories: [],
  products: [],
  customers: [],
  inquiries: [],
};

function createEmptyState(): PersistedMcpState {
  return {
    tokens: [],
    approvals: [],
    services: [],
    publicProfile: { ...DEFAULT_PUBLIC_PROFILE },
    snapshot: { ...DEFAULT_SNAPSHOT },
    auditLog: [],
  };
}

function loadState(): PersistedMcpState {
  try {
    if (!fs.existsSync(STATE_FILE)) return createEmptyState();
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedMcpState>;
    return {
      tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
      services: Array.isArray(parsed.services) ? parsed.services : [],
      publicProfile: { ...DEFAULT_PUBLIC_PROFILE, ...(parsed.publicProfile || {}) },
      snapshot: {
        ...DEFAULT_SNAPSHOT,
        ...(parsed.snapshot || {}),
        summary: { ...DEFAULT_SNAPSHOT.summary, ...(parsed.snapshot?.summary || {}) },
      },
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return createEmptyState();
  }
}

let state: PersistedMcpState = loadState();

let lastTokenPersistAt = 0;

function persistState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(DATA_DIR, 0o700);
      fs.chmodSync(STATE_FILE, 0o600);
    } catch {
      // Ignore chmod error on filesystems that do not support POSIX modes
    }
  } catch (err) {
    console.error('Failed to persist MCP state:', err);
  }
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function timingSafeHexEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function randomId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export function addAudit(actor: string, action: string, detail: string): void {
  state.auditLog.unshift({
    id: randomId('aud'),
    at: new Date().toISOString(),
    actor: actor.slice(0, 120),
    action: action.slice(0, 80),
    detail: detail.slice(0, 320),
  });
  if (state.auditLog.length > 100) state.auditLog = state.auditLog.slice(0, 100);
  persistState();
}

export function sanitizeScopes(input: unknown): McpScope[] {
  if (!Array.isArray(input)) return ['read:store', 'read:catalog'];
  const out: McpScope[] = [];
  for (const s of input) {
    if (typeof s === 'string' && SCOPE_SET.has(s) && !out.includes(s as McpScope)) {
      out.push(s as McpScope);
    }
  }
  return out;
}

export function createAccessToken(params: {
  name: string;
  scopes: McpScope[];
  expiresInDays?: number | null;
  createdBy: string;
}): { meta: Omit<StoredToken, 'tokenHash'>; rawToken: string } {
  const name = safeStr(params.name, 80) || 'External Connector';
  const scopes = params.scopes.length ? params.scopes : (['read:store', 'read:catalog'] as McpScope[]);
  const rawToken = `nss_tok_${crypto.randomBytes(24).toString('base64url')}`;
  const expiresAt =
    typeof params.expiresInDays === 'number' && params.expiresInDays > 0
      ? new Date(Date.now() + Math.min(365, params.expiresInDays) * 86400_000).toISOString()
      : null;

  const token: StoredToken = {
    id: randomId('tok'),
    name,
    tokenPrefix: `${rawToken.slice(0, 12)}...${rawToken.slice(-4)}`,
    tokenHash: hashToken(rawToken),
    scopes,
    createdBy: params.createdBy,
    createdAt: new Date().toISOString(),
    expiresAt,
    lastUsedAt: null,
    requestCount: 0,
    revoked: false,
  };
  state.tokens.unshift(token);
  addAudit(params.createdBy, 'token.created', `Created access token "${name}" with ${scopes.length} scopes`);

  const { tokenHash: _omit, ...meta } = token;
  void _omit;
  return { meta, rawToken };
}

export function revokeAccessToken(id: string, actor: string): boolean {
  const tok = state.tokens.find((t) => t.id === id);
  if (!tok) return false;
  tok.revoked = true;
  addAudit(actor, 'token.revoked', `Revoked access token "${tok.name}"`);
  return true;
}

export interface AuthenticatedTokenCaller {
  tokenId: string;
  tokenName: string;
  scopes: McpScope[];
  isEnvMaster: boolean;
}

export function verifyAccessToken(authHeader: string | undefined): AuthenticatedTokenCaller | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw || raw.length < 16) return null;

  const incomingHash = hashToken(raw);

  // Optional server-side master token via process.env.MCP_ACCESS_TOKEN (minimum 24 chars)
  const envMaster = (process.env.MCP_ACCESS_TOKEN || '').trim();
  if (envMaster.length >= 24 && timingSafeHexEquals(incomingHash, hashToken(envMaster))) {
    return {
      tokenId: 'env_master',
      tokenName: 'Environment Master Token',
      scopes: [...ALL_MCP_SCOPES],
      isEnvMaster: true,
    };
  }

  for (const tok of state.tokens) {
    if (tok.revoked) continue;
    if (tok.expiresAt && Date.parse(tok.expiresAt) < Date.now()) continue;
    if (timingSafeHexEquals(incomingHash, tok.tokenHash)) {
      const now = Date.now();
      tok.lastUsedAt = new Date(now).toISOString();
      tok.requestCount += 1;
      if (now - lastTokenPersistAt >= 30_000) {
        lastTokenPersistAt = now;
        persistState();
      }
      return {
        tokenId: tok.id,
        tokenName: tok.name,
        scopes: tok.scopes,
        isEnvMaster: false,
      };
    }
  }
  return null;
}

export function hasScope(caller: AuthenticatedTokenCaller, scope: McpScope): boolean {
  return caller.scopes.includes(scope);
}

export function getAdminMcpState() {
  return {
    tokens: state.tokens.map(({ tokenHash: _omit, ...meta }) => {
      void _omit;
      return meta;
    }),
    approvals: state.approvals,
    services: state.services,
    publicProfile: state.publicProfile,
    snapshotSyncedAt: state.snapshot.syncedAt,
    snapshotSyncedBy: state.snapshot.syncedBy,
    auditLog: state.auditLog.slice(0, 50),
    envMasterConfigured: Boolean((process.env.MCP_ACCESS_TOKEN || '').trim()),
    allScopes: ALL_MCP_SCOPES,
  };
}

export function getPublicShowroomData() {
  return {
    profile: state.publicProfile,
    services: state.services.filter((s) => s.active),
    categories: state.snapshot.categories.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description || '',
      defaultGstRate: c.defaultGstRate || 0,
    })),
    catalogCount: state.snapshot.products.length,
    updatedAt: state.snapshot.syncedAt,
  };
}

export function getAllServices(): ServiceOffering[] {
  return state.services;
}

export function upsertService(input: Record<string, unknown>, actor: string, existingId?: string): ServiceOffering {
  const name = safeStr(input.name, 120);
  if (!name) throw new Error('Service name is required.');
  if (existingId) {
    const idx = state.services.findIndex((s) => s.id === existingId);
    if (idx === -1) throw new Error('Service not found.');
    const updated: ServiceOffering = {
      ...state.services[idx],
      name,
      category: safeStr(input.category, 60) || 'General',
      description: safeStr(input.description, 400),
      priceLabel: safeStr(input.priceLabel, 60) || 'Quote on request',
      turnaround: safeStr(input.turnaround, 60),
      active: input.active !== false,
    };
    state.services[idx] = updated;
    addAudit(actor, 'service.updated', `Updated service "${updated.name}"`);
    return updated;
  }

  const created: ServiceOffering = {
    id: randomId('srv'),
    name,
    category: safeStr(input.category, 60) || 'General',
    description: safeStr(input.description, 400),
    priceLabel: safeStr(input.priceLabel, 60) || 'Quote on request',
    turnaround: safeStr(input.turnaround, 60),
    active: input.active !== false,
    createdAt: new Date().toISOString(),
  };
  state.services.unshift(created);
  addAudit(actor, 'service.created', `Created service "${created.name}"`);
  return created;
}

export function deleteService(id: string, actor: string): boolean {
  const idx = state.services.findIndex((s) => s.id === id);
  if (idx === -1) return false;
  const [removed] = state.services.splice(idx, 1);
  addAudit(actor, 'service.deleted', `Deleted service "${removed.name}"`);
  return true;
}

export function updatePublicProfile(input: Record<string, unknown>, actor: string): PublicBusinessProfile {
  state.publicProfile = {
    businessName: safeStr(input.businessName, 120) || state.publicProfile.businessName,
    legalName: safeStr(input.legalName, 120),
    tagline: safeStr(input.tagline, 180) || DEFAULT_PUBLIC_PROFILE.tagline,
    description: safeStr(input.description, 600) || DEFAULT_PUBLIC_PROFILE.description,
    gstin: safeStr(input.gstin, 15).toUpperCase(),
    stateName: safeStr(input.stateName, 60) || 'Maharashtra',
    stateCode: safeStr(input.stateCode, 2) || '27',
    address: safeStr(input.address, 300),
    phone: safeStr(input.phone, 25),
    whatsapp: safeStr(input.whatsapp, 25).replace(/[^0-9+]/g, ''),
    email: safeStr(input.email, 120),
    hours: safeStr(input.hours, 120),
    upiId: safeStr(input.upiId, 80),
  };
  addAudit(actor, 'storefront.updated', `Updated public business profile "${state.publicProfile.businessName}"`);
  return state.publicProfile;
}

export function updateLiveSnapshot(input: Record<string, unknown>, actor: string): LiveErpSnapshot {
  const summaryIn = (input.summary && typeof input.summary === 'object' ? input.summary : {}) as Record<string, unknown>;
  const settingsIn = (input.settings && typeof input.settings === 'object' ? input.settings : null) as Record<
    string,
    unknown
  > | null;

  if (settingsIn) {
    state.publicProfile = {
      ...state.publicProfile,
      businessName: safeStr(settingsIn.businessName, 120) || state.publicProfile.businessName,
      legalName: safeStr(settingsIn.legalName, 120) || state.publicProfile.legalName,
      gstin: safeStr(settingsIn.gstin, 15) || state.publicProfile.gstin,
      stateName: safeStr(settingsIn.stateName, 60) || state.publicProfile.stateName,
      stateCode: safeStr(settingsIn.stateCode, 2) || state.publicProfile.stateCode,
      address: safeStr(settingsIn.address, 300) || state.publicProfile.address,
      phone: safeStr(settingsIn.phone, 25) || state.publicProfile.phone,
      email: safeStr(settingsIn.email, 120) || state.publicProfile.email,
      upiId: safeStr(settingsIn.upiId, 80) || state.publicProfile.upiId,
    };
  }

  state.snapshot = {
    syncedAt: new Date().toISOString(),
    syncedBy: actor,
    summary: {
      totalProducts: safeNum(summaryIn.totalProducts),
      lowStockCount: safeNum(summaryIn.lowStockCount),
      categoryCount: safeNum(summaryIn.categoryCount),
      customerCount: safeNum(summaryIn.customerCount),
      invoiceCount: safeNum(summaryIn.invoiceCount),
      openWorkOrders: safeNum(summaryIn.openWorkOrders),
      inquiryCount: safeNum(summaryIn.inquiryCount),
      newInquiries: safeNum(summaryIn.newInquiries),
      totalSales: safeNum(summaryIn.totalSales),
      totalReceivables: safeNum(summaryIn.totalReceivables),
      gstCollected: safeNum(summaryIn.gstCollected),
    },
    categories: Array.isArray(input.categories) ? input.categories.slice(0, 100) : [],
    products: Array.isArray(input.products) ? input.products.slice(0, 300) : [],
    customers: Array.isArray(input.customers) ? input.customers.slice(0, 200) : [],
    inquiries: Array.isArray(input.inquiries) ? input.inquiries.slice(0, 200) : [],
  };
  addAudit(actor, 'snapshot.synced', `Synced live ERP snapshot (${state.snapshot.products.length} products, ${state.snapshot.inquiries.length} inquiries)`);
  return state.snapshot;
}

export function getSnapshot(): LiveErpSnapshot {
  return state.snapshot;
}

export function createApprovalRequest(params: {
  action: ApprovalAction;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  source: 'mcp' | 'admin_api';
  caller: AuthenticatedTokenCaller;
}): ApprovalRequest {
  const num = String(state.approvals.length + 1).padStart(4, '0');
  const reqItem: ApprovalRequest = {
    id: randomId('apr'),
    approvalNo: `APR-${num}`,
    action: params.action,
    title: safeStr(params.title, 140),
    summary: safeStr(params.summary, 320),
    payload: params.payload,
    source: params.source,
    tokenId: params.caller.tokenId,
    tokenName: params.caller.tokenName,
    status: 'pending',
    requestedAt: new Date().toISOString(),
  };
  state.approvals.unshift(reqItem);
  if (state.approvals.length > 200) state.approvals = state.approvals.slice(0, 200);
  addAudit(params.caller.tokenName, 'approval.queued', `${reqItem.approvalNo}: ${reqItem.title}`);
  return reqItem;
}

export function getApprovalById(id: string): ApprovalRequest | undefined {
  return state.approvals.find((a) => a.id === id);
}

export function resolveApproval(
  id: string,
  status: 'approved' | 'rejected',
  decidedBy: string,
  decisionNote?: string,
  executionError?: string
): ApprovalRequest | null {
  const item = state.approvals.find((a) => a.id === id);
  if (!item) return null;
  item.status = status;
  item.decidedBy = decidedBy;
  item.decidedAt = new Date().toISOString();
  if (decisionNote !== undefined) item.decisionNote = safeStr(decisionNote, 300);
  if (executionError !== undefined) item.executionError = safeStr(executionError, 300);
  addAudit(decidedBy, `approval.${status}`, `${item.approvalNo}: ${item.title}`);
  return item;
}

// ── MCP Tools Registry & JSON-RPC 2.0 Handler ────────────────────────────────

export interface McpToolDef {
  name: string;
  requiredScope: McpScope;
  requiresApproval: boolean;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'get_store_profile',
    requiredScope: 'read:store',
    requiresApproval: false,
    description: 'Get public business profile, contact info, GSTIN, hours, and active services offered.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_products',
    requiredScope: 'read:catalog',
    requiresApproval: false,
    description: 'List active showroom catalog products with pricing, HSN, GST rate, and stock availability.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Optional keyword to match name, SKU, category, or HSN.' },
        category: { type: 'string', description: 'Optional category name filter.' },
      },
    },
  },
  {
    name: 'list_inquiries',
    requiredScope: 'read:inquiries',
    requiresApproval: false,
    description: 'List customer quote requests and service inquiries submitted from the Customer Website.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['new', 'contacted', 'quoted', 'closed'] },
      },
    },
  },
  {
    name: 'list_customers',
    requiredScope: 'read:customers',
    requiresApproval: false,
    description: 'List CRM customer accounts with state code, GSTIN, and balance due.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
  },
  {
    name: 'get_erp_summary',
    requiredScope: 'read:analytics',
    requiresApproval: false,
    description: 'Get live ERP KPIs: total sales, GST collected, receivables, low-stock count, open work orders, and inquiry count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'propose_create_product',
    requiredScope: 'propose:products',
    requiresApproval: true,
    description: 'Propose adding a new product to the showroom catalog. Held in Owner Approval Queue until approved.',
    inputSchema: {
      type: 'object',
      required: ['sku', 'name', 'salePrice'],
      properties: {
        sku: { type: 'string' },
        name: { type: 'string' },
        categoryName: { type: 'string' },
        hsnCode: { type: 'string' },
        unit: { type: 'string' },
        gstRate: { type: 'number' },
        costPrice: { type: 'number' },
        salePrice: { type: 'number' },
        reorderLevel: { type: 'number' },
        description: { type: 'string' },
      },
    },
  },
  {
    name: 'propose_create_service',
    requiredScope: 'propose:services',
    requiresApproval: true,
    description: 'Propose adding a new business service to the separate Customer Website. Requires Owner approval.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        category: { type: 'string' },
        description: { type: 'string' },
        priceLabel: { type: 'string' },
        turnaround: { type: 'string' },
      },
    },
  },
  {
    name: 'propose_update_inquiry',
    requiredScope: 'propose:inquiries',
    requiresApproval: true,
    description: 'Propose updating an inquiry status or customer-visible reply. Held for Owner approval before applying.',
    inputSchema: {
      type: 'object',
      required: ['inquiryId', 'status'],
      properties: {
        inquiryId: { type: 'string' },
        status: { type: 'string', enum: ['new', 'contacted', 'quoted', 'closed'] },
        adminNote: { type: 'string' },
      },
    },
  },
  {
    name: 'propose_create_customer',
    requiredScope: 'propose:customers',
    requiresApproval: true,
    description: 'Propose adding a new customer into the CRM. Requires Owner approval.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string' },
        city: { type: 'string' },
        stateCode: { type: 'string' },
        gstin: { type: 'string' },
        notes: { type: 'string' },
      },
    },
  },
];

export function handleMcpRpc(
  body: Record<string, unknown>,
  caller: AuthenticatedTokenCaller
): { status: number; payload?: Record<string, unknown> } {
  const id = body.id !== undefined ? body.id : null;
  const method = typeof body.method === 'string' ? body.method : '';
  const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return { status: 202 };
  }

  if (method === 'initialize') {
    return {
      status: 200,
      payload: {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'narayan-smart-showroom-os', version: '1.0.0' },
          instructions:
            'Use read tools to inspect live showroom data. All write actions use propose_* tools and wait for Owner approval in Admin ERP -> MCP & Approvals.',
        },
      },
    };
  }

  if (method === 'ping') {
    return { status: 200, payload: { jsonrpc: '2.0', id, result: {} } };
  }

  if (method === 'tools/list') {
    const allowedTools = MCP_TOOLS.filter((t) => hasScope(caller, t.requiredScope)).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    return {
      status: 200,
      payload: { jsonrpc: '2.0', id, result: { tools: allowedTools } },
    };
  }

  if (method === 'tools/call') {
    const toolName = safeStr(params.name, 80);
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<
      string,
      unknown
    >;
    const tool = MCP_TOOLS.find((t) => t.name === toolName);
    if (!tool) {
      return {
        status: 200,
        payload: {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown MCP tool: ${toolName}` },
        },
      };
    }
    if (!hasScope(caller, tool.requiredScope)) {
      addAudit(caller.tokenName, 'mcp.denied', `Denied tool ${toolName} (missing scope ${tool.requiredScope})`);
      return {
        status: 200,
        payload: {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Permission denied: this access token lacks required scope "${tool.requiredScope}".`,
              },
            ],
          },
        },
      };
    }

    const reply = (data: unknown) => ({
      status: 200,
      payload: {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      },
    });

    if (toolName === 'get_store_profile') {
      return reply(getPublicShowroomData());
    }
    if (toolName === 'get_erp_summary') {
      return reply({ syncedAt: state.snapshot.syncedAt, ...state.snapshot.summary });
    }
    if (toolName === 'list_products') {
      const search = safeStr(args.search, 100).toLowerCase();
      const cat = safeStr(args.category, 80).toLowerCase();
      const items = state.snapshot.products.filter((p) => {
        if (cat && !String(p.categoryName || '').toLowerCase().includes(cat)) return false;
        if (search) {
          const hay = `${p.name || ''} ${p.sku || ''} ${p.hsnCode || ''} ${p.categoryName || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });
      return reply({ count: items.length, syncedAt: state.snapshot.syncedAt, items });
    }
    if (toolName === 'list_inquiries') {
      const st = safeStr(args.status, 20);
      const items = state.snapshot.inquiries.filter((i) => !st || i.status === st);
      return reply({ count: items.length, syncedAt: state.snapshot.syncedAt, items });
    }
    if (toolName === 'list_customers') {
      const search = safeStr(args.search, 100).toLowerCase();
      const items = state.snapshot.customers.filter((c) => {
        if (!search) return true;
        return `${c.name || ''} ${c.phone || ''} ${c.city || ''} ${c.gstin || ''}`.toLowerCase().includes(search);
      });
      return reply({ count: items.length, syncedAt: state.snapshot.syncedAt, items });
    }

    // Write/mutation tools ALWAYS require Owner approval
    if (toolName === 'propose_create_product') {
      const sku = safeStr(args.sku, 48);
      const name = safeStr(args.name, 160);
      if (!sku || !name) return reply({ error: 'sku and name are required.' });
      const apr = createApprovalRequest({
        action: 'create_product',
        title: `Add product: ${name}`,
        summary: `SKU ${sku} · Sale ₹${safeNum(args.salePrice)} · GST ${safeNum(args.gstRate, 18)}%`,
        payload: {
          sku,
          name,
          categoryName: safeStr(args.categoryName, 80),
          hsnCode: safeStr(args.hsnCode, 12),
          unit: safeStr(args.unit, 20) || 'Pcs',
          gstRate: Math.max(0, Math.min(100, safeNum(args.gstRate, 18))),
          costPrice: Math.max(0, safeNum(args.costPrice, 0)),
          salePrice: Math.max(0, safeNum(args.salePrice, 0)),
          reorderLevel: Math.max(0, safeNum(args.reorderLevel, 0)),
          description: safeStr(args.description, 400),
        },
        source: 'mcp',
        caller,
      });
      return reply({
        approvalRequired: true,
        status: 'pending',
        approvalNo: apr.approvalNo,
        message: 'Queued for Owner approval in Admin ERP -> MCP & Approvals. No live data changed yet.',
      });
    }

    if (toolName === 'propose_create_service') {
      const name = safeStr(args.name, 120);
      if (!name) return reply({ error: 'name is required.' });
      const apr = createApprovalRequest({
        action: 'create_service',
        title: `Publish service: ${name}`,
        summary: `${safeStr(args.category, 60) || 'General'} · ${safeStr(args.priceLabel, 60) || 'Quote on request'}`,
        payload: {
          name,
          category: safeStr(args.category, 60) || 'General',
          description: safeStr(args.description, 400),
          priceLabel: safeStr(args.priceLabel, 60) || 'Quote on request',
          turnaround: safeStr(args.turnaround, 60),
          active: true,
        },
        source: 'mcp',
        caller,
      });
      return reply({
        approvalRequired: true,
        status: 'pending',
        approvalNo: apr.approvalNo,
        message: 'Queued for Owner approval in Admin ERP -> MCP & Approvals.',
      });
    }

    if (toolName === 'propose_update_inquiry') {
      const inquiryId = safeStr(args.inquiryId, 128);
      const statusVal = safeStr(args.status, 20);
      if (
        !inquiryId ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(inquiryId) ||
        !['new', 'contacted', 'quoted', 'closed'].includes(statusVal)
      ) {
        return reply({ error: 'Valid inquiryId and status (new|contacted|quoted|closed) are required.' });
      }
      const apr = createApprovalRequest({
        action: 'update_inquiry',
        title: `Update inquiry ${inquiryId} -> ${statusVal}`,
        summary: safeStr(args.adminNote, 180) || `Change inquiry status to ${statusVal}`,
        payload: {
          inquiryId,
          status: statusVal,
          adminNote: safeStr(args.adminNote, 400),
        },
        source: 'mcp',
        caller,
      });
      return reply({
        approvalRequired: true,
        status: 'pending',
        approvalNo: apr.approvalNo,
        message: 'Queued for Owner approval in Admin ERP -> MCP & Approvals.',
      });
    }

    if (toolName === 'propose_create_customer') {
      const name = safeStr(args.name, 120);
      if (!name) return reply({ error: 'name is required.' });
      const apr = createApprovalRequest({
        action: 'create_customer',
        title: `Add customer: ${name}`,
        summary: `${safeStr(args.phone, 25)} ${safeStr(args.city, 60)}`.trim() || 'New CRM customer proposal',
        payload: {
          name,
          phone: safeStr(args.phone, 25),
          email: safeStr(args.email, 120),
          city: safeStr(args.city, 60),
          stateCode: safeStr(args.stateCode, 2) || state.publicProfile.stateCode || '27',
          gstin: safeStr(args.gstin, 15).toUpperCase(),
          notes: safeStr(args.notes, 300),
        },
        source: 'mcp',
        caller,
      });
      return reply({
        approvalRequired: true,
        status: 'pending',
        approvalNo: apr.approvalNo,
        message: 'Queued for Owner approval in Admin ERP -> MCP & Approvals.',
      });
    }

    return reply({ error: 'Unhandled tool.' });
  }

  return {
    status: 200,
    payload: {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
  };
}

export function buildOpenApiSpec(baseUrl: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Narayan Smart Showroom OS — Secure Admin & MCP API',
      version: '1.0.0',
      description:
        'Permission-based REST & MCP connector for ChatGPT. Read routes return synced showroom data. Write routes queue proposals that require Owner approval inside Admin ERP.',
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'Scoped access token generated in Admin ERP -> MCP & Approvals.' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/api/v1/admin/overview': {
        get: {
          operationId: 'getErpOverview',
          summary: 'Get live ERP sales, GST, inventory, and inquiry KPIs (scope: read:analytics)',
          responses: { '200': { description: 'KPI summary' } },
        },
      },
      '/api/v1/admin/products': {
        get: {
          operationId: 'listProducts',
          summary: 'List showroom catalog products (scope: read:catalog)',
          responses: { '200': { description: 'Products list' } },
        },
      },
      '/api/v1/admin/services': {
        get: {
          operationId: 'listServices',
          summary: 'List business services displayed on Customer Website (scope: read:store)',
          responses: { '200': { description: 'Services list' } },
        },
      },
      '/api/v1/admin/inquiries': {
        get: {
          operationId: 'listInquiries',
          summary: 'List customer quote and service inquiries (scope: read:inquiries)',
          responses: { '200': { description: 'Inquiries list' } },
        },
      },
      '/api/v1/admin/customers': {
        get: {
          operationId: 'listCustomers',
          summary: 'List CRM customers (scope: read:customers)',
          responses: { '200': { description: 'Customers list' } },
        },
      },
      '/api/v1/admin/proposals': {
        post: {
          operationId: 'submitApprovalProposal',
          summary: 'Submit a proposed change (product, service, inquiry update, or customer) for Owner approval',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['action', 'title', 'payload'],
                  properties: {
                    action: { type: 'string', enum: ['create_product', 'create_service', 'update_inquiry', 'create_customer'] },
                    title: { type: 'string' },
                    summary: { type: 'string' },
                    payload: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: { '202': { description: 'Queued for Owner approval' } },
        },
      },
    },
  };
}
