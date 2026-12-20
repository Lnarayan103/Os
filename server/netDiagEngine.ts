import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';

const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24}$/;
const ALLOWED_DNS_TYPES = new Set(['A', 'AAAA', 'MX', 'TXT', 'CNAME', 'NS']);
const ALLOWED_NTP_SERVERS = new Set(['time.google.com', 'time.cloudflare.com', 'pool.ntp.org']);

export function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (clean === '::1' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
  if (clean.startsWith('::ffff:')) return isPrivateOrBlockedIp(clean.slice(7));
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

export function validatePublicHostname(raw: string): string {
  const host = raw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!host || net.isIP(host) !== 0) {
    throw new Error('Enter a public domain name (e.g. google.com), not an IP address.');
  }
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or internal hostnames are not allowed.');
  }
  if (!HOSTNAME_RE.test(host)) {
    throw new Error('Invalid domain name format.');
  }
  return host;
}

async function assertResolvesPublicly(host: string): Promise<string> {
  const addrs = await dns.lookup(host, { all: true, verbatim: true });
  if (addrs.length === 0) throw new Error('Domain did not resolve to any IP address.');
  for (const addr of addrs) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error('Resolved private or loopback address is blocked.');
    }
  }
  return addrs[0].address;
}

// ── Real DNS + DNS-over-HTTPS (Cloudflare DoH) Lookup ───────────────────────
export async function runDnsLookup(params: {
  domain: string;
  type: string;
  mode: 'system' | 'doh';
}): Promise<{
  domain: string;
  type: string;
  mode: 'system' | 'doh';
  elapsedMs: number;
  answers: Array<{ data: string; ttl?: number }>;
}> {
  const domain = validatePublicHostname(params.domain);
  const type = params.type.trim().toUpperCase();
  if (!ALLOWED_DNS_TYPES.has(type)) {
    throw new Error('Record type must be one of A, AAAA, MX, TXT, CNAME, NS.');
  }
  const mode = params.mode === 'system' ? 'system' : 'doh';
  const started = Date.now();

  if (mode === 'doh') {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(type)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/dns-json' },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`DoH resolver returned HTTP ${res.status}.`);
      const json = (await res.json()) as { Answer?: Array<{ data?: string; TTL?: number }> };
      const answers = (json.Answer || []).slice(0, 20).map((a) => ({
        data: String(a.data || ''),
        ttl: typeof a.TTL === 'number' ? a.TTL : undefined,
      }));
      return { domain, type, mode, elapsedMs: Date.now() - started, answers };
    } finally {
      clearTimeout(timer);
    }
  }

  let answers: Array<{ data: string; ttl?: number }> = [];
  if (type === 'A') {
    answers = (await dns.resolve4(domain)).map((d) => ({ data: d }));
  } else if (type === 'AAAA') {
    answers = (await dns.resolve6(domain)).map((d) => ({ data: d }));
  } else if (type === 'MX') {
    answers = (await dns.resolveMx(domain)).map((m) => ({ data: `${m.priority} ${m.exchange}` }));
  } else if (type === 'TXT') {
    answers = (await dns.resolveTxt(domain)).map((chunks) => ({ data: chunks.join('') }));
  } else if (type === 'CNAME') {
    answers = (await dns.resolveCname(domain)).map((d) => ({ data: d }));
  } else if (type === 'NS') {
    answers = (await dns.resolveNs(domain)).map((d) => ({ data: d }));
  }

  return { domain, type, mode, elapsedMs: Date.now() - started, answers: answers.slice(0, 20) };
}

// ── Real NTP (SNTP UDP/123) Clock Drift Check ───────────────────────────────
export async function checkNtpSync(requestedServer?: string): Promise<{
  server: string;
  ntpUtc: string;
  serverUtc: string;
  offsetMs: number;
  roundTripMs: number;
}> {
  const candidate = (requestedServer || 'time.google.com').trim().toLowerCase();
  const server = ALLOWED_NTP_SERVERS.has(candidate) ? candidate : 'time.google.com';

  const packet = Buffer.alloc(48);
  packet[0] = 0x1b; // LI=0, VN=3, Mode=3 (Client)
  const sentMs = Date.now();

  const ntpMs = await new Promise<number>((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`NTP server ${server} timed out (UDP port 123 may be blocked in this environment).`));
    }, 3500);

    socket.once('error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });

    socket.once('message', (msg) => {
      clearTimeout(timer);
      socket.close();
      if (msg.length < 48) {
        reject(new Error('Invalid NTP packet received.'));
        return;
      }
      const seconds = msg.readUInt32BE(40);
      const fraction = msg.readUInt32BE(44);
      const unixSeconds = seconds - 2208988800; // NTP epoch 1900 -> Unix epoch 1970
      const ms = unixSeconds * 1000 + Math.round((fraction / 0x100000000) * 1000);
      resolve(ms);
    });

    socket.send(packet, 0, packet.length, 123, server, (err) => {
      if (err) {
        clearTimeout(timer);
        socket.close();
        reject(err);
      }
    });
  });

  const recvMs = Date.now();
  const roundTripMs = Math.max(0, recvMs - sentMs);
  const offsetMs = Math.round(ntpMs - (sentMs + roundTripMs / 2));

  return {
    server,
    ntpUtc: new Date(ntpMs).toISOString(),
    serverUtc: new Date(recvMs).toISOString(),
    offsetMs,
    roundTripMs,
  };
}

// ── Real TLS 1.3 Certificate & Cipher Inspector ─────────────────────────────
export async function inspectTlsEndpoint(rawDomain: string): Promise<{
  host: string;
  protocol: string;
  cipher: string;
  issuer: string;
  subject: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  authorized: boolean;
}> {
  const host = validatePublicHostname(rawDomain);
  const pinnedIp = await assertResolvesPublicly(host);

  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host: pinnedIp,
        port: 443,
        servername: host,
        minVersion: 'TLSv1.2',
        rejectUnauthorized: false,
      },
      () => {
        try {
          const protocol = socket.getProtocol() || 'unknown';
          const cipherInfo = socket.getCipher();
          const cert = socket.getPeerCertificate(false);
          const validToDate = cert?.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validToDate
            ? Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : 0;
          const rawIssuer = cert?.issuer?.O || cert?.issuer?.CN || 'Unknown';
          const rawSubject = cert?.subject?.CN || host;
          resolve({
            host,
            protocol,
            cipher: cipherInfo?.name || 'unknown',
            issuer: Array.isArray(rawIssuer) ? rawIssuer.join(', ') : String(rawIssuer),
            subject: Array.isArray(rawSubject) ? rawSubject.join(', ') : String(rawSubject),
            validFrom: cert?.valid_from ? new Date(cert.valid_from).toISOString() : '',
            validTo: validToDate ? validToDate.toISOString() : '',
            daysRemaining,
            authorized: socket.authorized,
          });
        } catch (err) {
          reject(err);
        } finally {
          socket.end();
        }
      }
    );

    socket.setTimeout(6000, () => {
      socket.destroy(new Error('TLS handshake timed out.'));
    });

    socket.once('error', (err) => reject(err));
  });
}

export function getAllowedNtpServers(): string[] {
  return Array.from(ALLOWED_NTP_SERVERS);
}
