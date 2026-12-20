import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { ImapFlow } from 'imapflow';
import mqtt from 'mqtt';
import type { MqttClient } from 'mqtt';
import { isPrivateOrBlockedIp } from './netDiagEngine.ts';

export interface ImapMessageSummary {
  uid: number;
  subject: string;
  from: string;
  date: string;
  seen: boolean;
  snippet: string;
}

export interface MqttTelemetryEvent {
  id: string;
  at: string;
  topic: string;
  payload: string;
  direction: 'in' | 'out';
}

const MAX_MQTT_EVENTS = 60;
const SAFE_TOPIC_RE = /^[a-zA-Z0-9/_-]{1,120}$/;

let mqttClient: MqttClient | null = null;
let mqttConnected = false;
let mqttLastError = '';
let mqttSubscribedTopic = '';
let mqttLastMessageAt: string | null = null;
let mqttEvents: MqttTelemetryEvent[] = [];
const mqttLatestByTopic = new Map<string, { value: string; at: string }>();
const mqttListeners = new Set<(event: MqttTelemetryEvent) => void>();

export function onMqttEvent(listener: (event: MqttTelemetryEvent) => void): () => void {
  mqttListeners.add(listener);
  return () => {
    mqttListeners.delete(listener);
  };
}

function recordMqttEvent(event: Omit<MqttTelemetryEvent, 'id' | 'at'>): MqttTelemetryEvent {
  const full: MqttTelemetryEvent = {
    id: `mq_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    at: new Date().toISOString(),
    ...event,
  };
  mqttEvents = [full, ...mqttEvents].slice(0, MAX_MQTT_EVENTS);
  mqttLatestByTopic.set(full.topic, { value: full.payload, at: full.at });
  if (full.direction === 'in') mqttLastMessageAt = full.at;
  for (const fn of mqttListeners) {
    try {
      fn(full);
    } catch {
      // Ignore listener failure
    }
  }
  return full;
}

function maskUser(raw: string): string {
  if (!raw) return '';
  const atIdx = raw.indexOf('@');
  if (atIdx > 0) {
    const local = raw.slice(0, atIdx);
    return `${local.slice(0, Math.min(2, local.length))}***${raw.slice(atIdx)}`;
  }
  if (raw.length <= 4) return '****';
  return `${raw.slice(0, 2)}***${raw.slice(-1)}`;
}

// ── IMAP Inbox Integration (server-side process.env only) ────────────────────
function getImapEnv() {
  const host = (process.env.IMAP_HOST || '').trim();
  const parsedPort = Number(process.env.IMAP_PORT || '993');
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 993;
  const secureEnv = (process.env.IMAP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === '' ? port === 993 : secureEnv === 'true' || secureEnv === '1';
  const user = (process.env.IMAP_USER || '').trim();
  const pass = process.env.IMAP_PASS || '';
  return { host, port, secure, user, pass };
}

export function getImapStatus() {
  const cfg = getImapEnv();
  return {
    configured: Boolean(cfg.host && cfg.user && cfg.pass),
    host: cfg.host || '',
    port: cfg.port,
    secure: cfg.secure,
    userMasked: maskUser(cfg.user),
    missingVars: [
      !cfg.host ? 'IMAP_HOST' : '',
      !cfg.user ? 'IMAP_USER' : '',
      !cfg.pass ? 'IMAP_PASS' : '',
    ].filter(Boolean),
  };
}

function buildImapClient(): ImapFlow {
  const cfg = getImapEnv();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error('IMAP is not configured yet. Add IMAP_HOST, IMAP_PORT, IMAP_USER, and IMAP_PASS in environment secrets.');
  }
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    logger: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
}

function extractPlainSnippet(rawSource: Buffer | undefined): string {
  if (!rawSource || rawSource.length === 0) return '';
  const text = rawSource.toString('utf8');
  const bodyStart = text.indexOf('\r\n\r\n');
  const rawBody = bodyStart >= 0 ? text.slice(bodyStart + 4) : text;
  // Strip HTML tags and control characters safely — never send raw HTML to browser
  return rawBody
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 220);
}

export async function verifyImapConnection(): Promise<{ ok: boolean; host: string; port: number; totalMessages: number }> {
  const cfg = getImapEnv();
  const client = buildImapClient();
  try {
    await client.connect();
    const mailbox = await client.mailboxOpen('INBOX');
    const totalMessages = mailbox.exists || 0;
    await client.logout();
    return { ok: true, host: cfg.host, port: cfg.port, totalMessages };
  } catch (err) {
    try {
      client.close();
    } catch {
      // Ignore close error
    }
    throw err;
  }
}

export async function fetchRecentImapMessages(limit = 15): Promise<ImapMessageSummary[]> {
  const safeLimit = Math.min(30, Math.max(1, Math.floor(limit)));
  const client = buildImapClient();
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const exists = client.mailbox ? client.mailbox.exists : 0;
      if (exists === 0) return [];
      const start = Math.max(1, exists - safeLimit + 1);
      const range = `${start}:${exists}`;
      const results: ImapMessageSummary[] = [];

      for await (const msg of client.fetch(range, {
        uid: true,
        flags: true,
        envelope: true,
        source: { start: 0, maxLength: 6000 },
      })) {
        const fromAddr = msg.envelope?.from?.[0];
        const fromLabel = fromAddr
          ? fromAddr.name
            ? `${fromAddr.name} <${fromAddr.address || ''}>`
            : fromAddr.address || 'Unknown'
          : 'Unknown';
        results.push({
          uid: msg.uid,
          subject: (msg.envelope?.subject || '(No Subject)').slice(0, 180),
          from: fromLabel.slice(0, 160),
          date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : new Date().toISOString(),
          seen: Boolean(msg.flags?.has('\\Seen')),
          snippet: extractPlainSnippet(msg.source),
        });
      }

      results.sort((a, b) => b.date.localeCompare(a.date));
      return results;
    } finally {
      lock.release();
    }
  } finally {
    try {
      await client.logout();
    } catch {
      try {
        client.close();
      } catch {
        // Ignore close error
      }
    }
  }
}

export interface ImapAlertEmailCandidate {
  uid: number;
  fromAddress: string;
  fromDomain: string;
  subject: string;
  date: string;
  text: string;
}

function extractPlainBodyText(rawSource: Buffer | undefined): string {
  if (!rawSource || rawSource.length === 0) return '';
  const text = rawSource.toString('utf8');
  const bodyStart = text.indexOf('\r\n\r\n');
  const rawBody = bodyStart >= 0 ? text.slice(bodyStart + 4) : text;
  // Unfold quoted-printable soft line breaks before decoding hex bytes so UTRs/amounts aren't split
  const unfolded = rawBody.replace(/=\r?\n/g, '');
  return unfolded
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 2000);
}

export async function fetchBankCreditAlertCandidates(limit = 40): Promise<ImapAlertEmailCandidate[]> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const client = buildImapClient();
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const exists = client.mailbox ? client.mailbox.exists : 0;
      if (exists === 0) return [];
      const start = Math.max(1, exists - safeLimit + 1);
      const range = `${start}:${exists}`;
      const results: ImapAlertEmailCandidate[] = [];

      for await (const msg of client.fetch(range, {
        uid: true,
        envelope: true,
        source: { start: 0, maxLength: 16000 },
      })) {
        const fromAddr = msg.envelope?.from?.[0];
        const address = String(fromAddr?.address || '').trim().toLowerCase();
        const atIdx = address.indexOf('@');
        const fromDomain = atIdx > 0 ? address.slice(atIdx + 1) : '';
        if (!address || !fromDomain || !msg.envelope?.date) continue;
        results.push({
          uid: msg.uid,
          fromAddress: address.slice(0, 180),
          fromDomain: fromDomain.slice(0, 120),
          subject: String(msg.envelope?.subject || '').slice(0, 220),
          date: new Date(msg.envelope.date).toISOString(),
          text: extractPlainBodyText(msg.source),
        });
      }

      results.sort((a, b) => b.date.localeCompare(a.date));
      return results;
    } finally {
      lock.release();
    }
  } finally {
    try {
      await client.logout();
    } catch {
      try {
        client.close();
      } catch {
        // Ignore close error
      }
    }
  }
}

// ── MQTT Smart Showroom IoT Client (server-side process.env only) ────────────
function getMqttEnv() {
  const brokerUrl = (process.env.MQTT_BROKER_URL || '').trim();
  const username = (process.env.MQTT_USERNAME || '').trim();
  const password = process.env.MQTT_PASSWORD || '';
  const rawPrefix = (process.env.MQTT_TOPIC_PREFIX || 'showroom').trim().replace(/\/+$/, '');
  const topicPrefix = SAFE_TOPIC_RE.test(rawPrefix) ? rawPrefix : 'showroom';
  return { brokerUrl, username, password, topicPrefix };
}

async function validateBrokerUrl(raw: string): Promise<string> {
  const parsed = new URL(raw);
  if (!['mqtt:', 'mqtts:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    throw new Error('MQTT_BROKER_URL must use mqtt://, mqtts://, ws://, or wss://');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local, loopback, or internal hostnames are blocked for MQTT_BROKER_URL.');
  }
  if (net.isIP(host) !== 0) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Private, loopback, or metadata IP addresses are blocked for MQTT_BROKER_URL.');
    }
    return parsed.toString();
  }
  const addrs = await dns.lookup(host, { all: true, verbatim: true });
  if (addrs.length === 0) {
    throw new Error('MQTT_BROKER_URL hostname did not resolve to an address.');
  }
  for (const addr of addrs) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error('MQTT_BROKER_URL resolved to a private, loopback, or metadata address.');
    }
  }
  return parsed.toString();
}

export function getMqttStatus() {
  const cfg = getMqttEnv();
  let brokerDisplay = '';
  if (cfg.brokerUrl) {
    try {
      const u = new URL(cfg.brokerUrl);
      brokerDisplay = `${u.protocol}//${u.host}`;
    } catch {
      brokerDisplay = 'Invalid URL';
    }
  }
  return {
    configured: Boolean(cfg.brokerUrl),
    connected: mqttConnected,
    brokerDisplay,
    userMasked: maskUser(cfg.username),
    topicPrefix: cfg.topicPrefix,
    subscribedTopic: mqttSubscribedTopic,
    lastMessageAt: mqttLastMessageAt,
    lastError: mqttLastError,
    latestTopics: Array.from(mqttLatestByTopic.entries()).map(([topic, info]) => ({
      topic,
      value: info.value,
      at: info.at,
    })),
    recentEvents: mqttEvents.slice(0, 25),
    missingVars: [!cfg.brokerUrl ? 'MQTT_BROKER_URL' : ''].filter(Boolean),
  };
}

export async function connectMqttBroker(): Promise<{ started: boolean; subscribedTopic: string }> {
  const cfg = getMqttEnv();
  if (!cfg.brokerUrl) {
    throw new Error('MQTT_BROKER_URL is not configured in server environment secrets.');
  }
  const safeUrl = await validateBrokerUrl(cfg.brokerUrl);

  if (mqttClient) {
    try {
      mqttClient.end(true);
    } catch {
      // Ignore old close errors
    }
    mqttClient = null;
    mqttConnected = false;
  }

  const subTopic = `${cfg.topicPrefix}/#`;
  mqttSubscribedTopic = subTopic;
  mqttLastError = '';

  const client = mqtt.connect(safeUrl, {
    username: cfg.username || undefined,
    password: cfg.password || undefined,
    clientId: `narayan_os_${Date.now().toString(36)}`,
    clean: true,
    reconnectPeriod: 15000,
    connectTimeout: 10000,
  });

  client.on('connect', () => {
    mqttConnected = true;
    mqttLastError = '';
    client.subscribe(subTopic, { qos: 0 }, (err) => {
      if (err) mqttLastError = `Subscribe failed: ${err.message}`;
    });
  });

  client.on('message', (topic, message) => {
    const cleanPayload = message.toString('utf8').slice(0, 500);
    recordMqttEvent({
      topic: topic.slice(0, 120),
      payload: cleanPayload,
      direction: 'in',
    });
  });

  client.on('error', (err) => {
    mqttLastError = err.message.slice(0, 180);
  });

  client.on('close', () => {
    mqttConnected = false;
  });

  mqttClient = client;
  return { started: true, subscribedTopic: subTopic };
}

export function disconnectMqttBroker(): void {
  if (mqttClient) {
    try {
      mqttClient.end(true);
    } catch {
      // Ignore
    }
    mqttClient = null;
  }
  mqttConnected = false;
}

export async function publishMqttCommand(subTopic: string, payload: string): Promise<MqttTelemetryEvent> {
  const cfg = getMqttEnv();
  if (!mqttClient || !mqttConnected) {
    throw new Error('MQTT broker is not connected yet. Connect first or check MQTT credentials.');
  }
  const cleanSub = subTopic.trim().replace(/^\/+/, '');
  if (!SAFE_TOPIC_RE.test(cleanSub) || cleanSub.includes('..') || cleanSub.includes('#') || cleanSub.includes('+')) {
    throw new Error('Invalid MQTT sub-topic. Use letters, numbers, slashes, underscores, or hyphens only.');
  }
  const fullTopic = cleanSub.startsWith(`${cfg.topicPrefix}/`) ? cleanSub : `${cfg.topicPrefix}/${cleanSub}`;
  const cleanPayload = payload.slice(0, 500);

  await new Promise<void>((resolve, reject) => {
    mqttClient!.publish(fullTopic, cleanPayload, { qos: 0, retain: false }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });

  return recordMqttEvent({
    topic: fullTopic,
    payload: cleanPayload,
    direction: 'out',
  });
}

// Auto-connect MQTT quietly at boot only if configured in env
export function initMqttIfConfigured(): void {
  if (!process.env.MQTT_BROKER_URL?.trim()) return;
  void connectMqttBroker().catch((err) => {
    mqttLastError = (err as Error).message.slice(0, 180);
  });
}
