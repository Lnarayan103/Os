import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'infra-state.json');

export type InfraTaskAction =
  | 'dhcp_reservation'
  | 'ssh_command'
  | 'sftp_transfer'
  | 'wireguard_peer'
  | 'snmp_poll';

export type InfraTaskStatus = 'pending_approval' | 'approved' | 'rejected' | 'completed' | 'failed';

export const ALLOWED_SSH_TEMPLATES = [
  'system_health',
  'disk_usage',
  'service_status',
  'restart_showroom_service',
  'network_interfaces',
  'backup_trigger',
] as const;

export interface GatewayTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  createdBy: string;
  createdAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
}

interface StoredGatewayToken extends GatewayTokenMeta {
  hash: string;
}

export interface DhcpLeaseSnapshot {
  ip: string;
  mac: string;
  hostname: string;
  expiresAt: string;
  reserved?: boolean;
}

export interface SnmpDeviceSnapshot {
  name: string;
  host: string;
  status: 'online' | 'degraded' | 'offline';
  uptime: string;
  cpuPercent?: number;
  memoryPercent?: number;
  notes?: string;
}

export interface SshHostSnapshot {
  alias: string;
  host: string;
  port: number;
  status: 'reachable' | 'unreachable';
  lastCheckAt: string;
}

export interface SftpEndpointSnapshot {
  alias: string;
  host: string;
  remotePath: string;
  status: 'ready' | 'offline';
  lastTransferAt?: string;
}

export interface WireGuardPeerSnapshot {
  name: string;
  publicKeyFingerprint: string;
  allowedIps: string;
  latestHandshake: string;
  transferRx: string;
  transferTx: string;
  status: 'active' | 'idle' | 'disabled';
}

export interface GatewayNodeSnapshot {
  nodeId: string;
  nodeName: string;
  version: string;
  lastHeartbeatAt: string;
  localIp: string;
  dhcpLeases: DhcpLeaseSnapshot[];
  snmpDevices: SnmpDeviceSnapshot[];
  sshHosts: SshHostSnapshot[];
  sftpEndpoints: SftpEndpointSnapshot[];
  wireGuardPeers: WireGuardPeerSnapshot[];
}

export interface InfraTask {
  id: string;
  taskNo: string;
  action: InfraTaskAction;
  title: string;
  targetNodeId: string;
  summary: string;
  payload: Record<string, unknown>;
  status: InfraTaskStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  resultNote?: string;
  completedAt?: string;
}

export interface InfraAuditEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

interface PersistedInfraState {
  tokens: StoredGatewayToken[];
  nodes: GatewayNodeSnapshot[];
  tasks: InfraTask[];
  auditLog: InfraAuditEvent[];
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function emptyState(): PersistedInfraState {
  return { tokens: [], nodes: [], tasks: [], auditLog: [] };
}

function loadState(): PersistedInfraState {
  try {
    if (!fs.existsSync(STATE_FILE)) return emptyState();
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedInfraState>;
    return {
      tokens: Array.isArray(raw.tokens) ? raw.tokens : [],
      nodes: Array.isArray(raw.nodes) ? raw.nodes : [],
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
      auditLog: Array.isArray(raw.auditLog) ? raw.auditLog : [],
    };
  } catch {
    return emptyState();
  }
}

let state: PersistedInfraState = loadState();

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

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function audit(actor: string, action: string, detail: string): void {
  state.auditLog = [
    {
      id: `iaud_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      at: new Date().toISOString(),
      actor: actor.slice(0, 100),
      action: action.slice(0, 60),
      detail: detail.slice(0, 260),
    },
    ...state.auditLog,
  ].slice(0, 120);
}

// ── Gateway Agent Token Management (SHA-256 Hashed Only) ────────────────────
export function createGatewayToken(name: string, createdBy: string): { meta: GatewayTokenMeta; rawToken: string } {
  const rawToken = `nss_gw_${crypto.randomBytes(24).toString('base64url')}`;
  const meta: GatewayTokenMeta = {
    id: `gwt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    name: safeStr(name, 80) || 'Showroom LAN Gateway',
    tokenPrefix: rawToken.slice(0, 13),
    createdBy,
    createdAt: new Date().toISOString(),
    lastSeenAt: null,
    revoked: false,
  };
  state.tokens.unshift({ ...meta, hash: sha256Hex(rawToken) });
  audit(createdBy, 'gateway_token_created', `Created LAN Gateway token "${meta.name}"`);
  persist();
  return { meta, rawToken };
}

export function revokeGatewayToken(id: string, actor: string): boolean {
  const tok = state.tokens.find((t) => t.id === id);
  if (!tok) return false;
  tok.revoked = true;
  audit(actor, 'gateway_token_revoked', `Revoked LAN Gateway token "${tok.name}"`);
  persist();
  return true;
}

let lastGatewayPersistAt = 0;

export function verifyGatewayToken(authHeader: string | undefined): { id: string; name: string } | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw.startsWith('nss_gw_') || raw.length < 20) return null;
  const incomingHashBuf = Buffer.from(sha256Hex(raw), 'hex');
  for (const tok of state.tokens) {
    if (tok.revoked) continue;
    const storedBuf = Buffer.from(tok.hash, 'hex');
    if (storedBuf.length === incomingHashBuf.length && crypto.timingSafeEqual(storedBuf, incomingHashBuf)) {
      const now = Date.now();
      tok.lastSeenAt = new Date(now).toISOString();
      if (now - lastGatewayPersistAt >= 30_000) {
        lastGatewayPersistAt = now;
        persist();
      }
      return { id: tok.id, name: tok.name };
    }
  }
  return null;
}

// ── LAN Gateway Telemetry Ingestion (never accepts private keys) ────────────
export function recordGatewayHeartbeat(
  input: Record<string, unknown>,
  caller: { id: string; name: string }
): GatewayNodeSnapshot {
  // Always bind node identity strictly to the authenticated gateway token ID
  const nodeId = VALID_ID_RE.test(caller.id) ? caller.id : caller.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const now = new Date().toISOString();

  const dhcpLeases: DhcpLeaseSnapshot[] = (Array.isArray(input.dhcpLeases) ? input.dhcpLeases : [])
    .slice(0, 100)
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => ({
      ip: safeStr(x.ip, 45),
      mac: safeStr(x.mac, 32),
      hostname: safeStr(x.hostname, 80),
      expiresAt: safeStr(x.expiresAt, 40),
      reserved: Boolean(x.reserved),
    }));

  const snmpDevices: SnmpDeviceSnapshot[] = (Array.isArray(input.snmpDevices) ? input.snmpDevices : [])
    .slice(0, 50)
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => {
      const st = safeStr(x.status, 16);
      return {
        name: safeStr(x.name, 80),
        host: safeStr(x.host, 80),
        status: st === 'online' || st === 'degraded' || st === 'offline' ? st : 'online',
        uptime: safeStr(x.uptime, 60),
        cpuPercent: typeof x.cpuPercent === 'number' ? Math.max(0, Math.min(100, x.cpuPercent)) : undefined,
        memoryPercent: typeof x.memoryPercent === 'number' ? Math.max(0, Math.min(100, x.memoryPercent)) : undefined,
        notes: safeStr(x.notes, 160),
      };
    });

  const sshHosts: SshHostSnapshot[] = (Array.isArray(input.sshHosts) ? input.sshHosts : [])
    .slice(0, 30)
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => ({
      alias: safeStr(x.alias, 60),
      host: safeStr(x.host, 80),
      port: Number.isInteger(Number(x.port)) ? Math.max(1, Math.min(65535, Number(x.port))) : 22,
      status: x.status === 'unreachable' ? 'unreachable' : 'reachable',
      lastCheckAt: now,
    }));

  const sftpEndpoints: SftpEndpointSnapshot[] = (Array.isArray(input.sftpEndpoints) ? input.sftpEndpoints : [])
    .slice(0, 20)
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => ({
      alias: safeStr(x.alias, 60),
      host: safeStr(x.host, 80),
      remotePath: safeStr(x.remotePath, 160),
      status: x.status === 'offline' ? 'offline' : 'ready',
      lastTransferAt: safeStr(x.lastTransferAt, 40) || undefined,
    }));

  // Note: Only public key fingerprints are accepted — never private keys.
  const wireGuardPeers: WireGuardPeerSnapshot[] = (Array.isArray(input.wireGuardPeers) ? input.wireGuardPeers : [])
    .slice(0, 40)
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => {
      const st = safeStr(x.status, 16);
      return {
        name: safeStr(x.name, 60),
        publicKeyFingerprint: safeStr(x.publicKeyFingerprint, 64),
        allowedIps: safeStr(x.allowedIps, 80),
        latestHandshake: safeStr(x.latestHandshake, 40),
        transferRx: safeStr(x.transferRx, 32),
        transferTx: safeStr(x.transferTx, 32),
        status: st === 'active' || st === 'idle' || st === 'disabled' ? st : 'idle',
      };
    });

  const snapshot: GatewayNodeSnapshot = {
    nodeId,
    nodeName: safeStr(input.nodeName, 80) || caller.name,
    version: safeStr(input.version, 24) || '1.0.0',
    lastHeartbeatAt: now,
    localIp: safeStr(input.localIp, 45),
    dhcpLeases,
    snmpDevices,
    sshHosts,
    sftpEndpoints,
    wireGuardPeers,
  };

  const idx = state.nodes.findIndex((n) => n.nodeId === nodeId);
  if (idx >= 0) state.nodes[idx] = snapshot;
  else state.nodes.unshift(snapshot);
  state.nodes = state.nodes.slice(0, 20);
  persist();
  return snapshot;
}

// ── Strict Approval-Gated Sensitive Operations (DHCP/SSH/SFTP/WireGuard/SNMP)
export function createInfraTask(input: {
  action: InfraTaskAction;
  title: string;
  targetNodeId: string;
  summary: string;
  payload: Record<string, unknown>;
  requestedBy: string;
}): InfraTask {
  if (input.action === 'ssh_command') {
    const tpl = safeStr(input.payload.template, 60);
    if (!(ALLOWED_SSH_TEMPLATES as readonly string[]).includes(tpl)) {
      throw new Error(
        `SSH commands must use an approved safe template: ${ALLOWED_SSH_TEMPLATES.join(', ')}`
      );
    }
  }
  const task: InfraTask = {
    id: `itk_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    taskNo: `INF-${String(state.tasks.length + 1).padStart(4, '0')}`,
    action: input.action,
    title: safeStr(input.title, 120) || input.action,
    targetNodeId: safeStr(input.targetNodeId, 64) || 'any',
    summary: safeStr(input.summary, 300),
    payload: input.payload,
    status: 'pending_approval',
    requestedBy: input.requestedBy,
    requestedAt: new Date().toISOString(),
  };
  state.tasks.unshift(task);
  state.tasks = state.tasks.slice(0, 150);
  audit(input.requestedBy, `task_proposed:${input.action}`, `${task.taskNo} — ${task.title}`);
  persist();
  return task;
}

export function decideInfraTask(
  id: string,
  decision: 'approved' | 'rejected',
  actor: string,
  note?: string
): InfraTask {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) throw new Error('Infrastructure task not found.');
  if (task.status !== 'pending_approval') {
    throw new Error(`Task is already ${task.status}.`);
  }
  task.status = decision;
  task.decidedBy = actor;
  task.decidedAt = new Date().toISOString();
  task.decisionNote = safeStr(note, 260) || (decision === 'approved' ? 'Approved by Owner' : 'Rejected by Owner');
  audit(actor, `task_${decision}:${task.action}`, `${task.taskNo} — ${task.decisionNote}`);
  persist();
  return task;
}

export function getApprovedTasksForGateway(nodeId: string): InfraTask[] {
  return state.tasks.filter(
    (t) => t.status === 'approved' && (t.targetNodeId === 'any' || t.targetNodeId === nodeId)
  );
}

export function reportGatewayTaskResult(
  id: string,
  status: 'completed' | 'failed',
  resultNote: string,
  actor: string,
  callerNodeId: string
): InfraTask {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) throw new Error('Task not found.');
  if (task.targetNodeId !== 'any' && task.targetNodeId !== callerNodeId) {
    throw new Error('This task is assigned to a different LAN Gateway node.');
  }
  if (task.status !== 'approved') {
    throw new Error('Only Owner-approved tasks can be executed and reported.');
  }
  task.status = status;
  task.resultNote = safeStr(resultNote, 400);
  task.completedAt = new Date().toISOString();
  audit(actor, `task_${status}:${task.action}`, `${task.taskNo} — ${task.resultNote}`);
  persist();
  return task;
}

export function getInfraState() {
  return {
    tokens: state.tokens.map(({ hash: _hash, ...meta }) => meta),
    nodes: state.nodes,
    tasks: state.tasks,
    auditLog: state.auditLog.slice(0, 60),
    allowedSshTemplates: ALLOWED_SSH_TEMPLATES,
  };
}
