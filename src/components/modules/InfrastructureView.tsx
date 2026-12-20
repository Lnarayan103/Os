import React, { useCallback, useEffect, useState } from 'react';
import {
  Network,
  Mail,
  Radio,
  Globe,
  Clock,
  ShieldCheck,
  Server,
  KeyRound,
  RefreshCw,
  Send,
  Check,
  X,
  Copy,
  Trash2,
  Plus,
  Activity,
  Lock,
  Wifi,
  Terminal,
  HardDrive,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import {
  showroomApi,
  type ImapMessageItem,
  type ImapStatusPayload,
  type InfraStatePayload,
  type InfraTaskAction,
  type MqttStatusPayload,
  type NetEdgeInfo,
} from '../../lib/apiClient';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SectionCard,
  Select,
  StatusText,
  Textarea,
} from '../ui/Primitives';

type InfraTab = 'overview' | 'imap' | 'mqtt' | 'diagnostics' | 'gateway';

const TASK_STATUS_TONE: Record<string, 'ok' | 'warn' | 'neutral' | 'accent'> = {
  pending_approval: 'warn',
  approved: 'accent',
  completed: 'ok',
  rejected: 'neutral',
  failed: 'warn',
};

const TASK_ACTION_LABELS: Record<InfraTaskAction, string> = {
  dhcp_reservation: 'DHCP Reservation',
  ssh_command: 'SSH Command (Allowlisted)',
  sftp_transfer: 'SFTP Transfer',
  wireguard_peer: 'WireGuard Peer',
  snmp_poll: 'SNMP Device Poll',
};

export function InfrastructureView() {
  const { notify } = useStore();
  const [tab, setTab] = useState<InfraTab>('overview');
  const [loading, setLoading] = useState(false);

  // Core protocol states
  const [edgeInfo, setEdgeInfo] = useState<NetEdgeInfo | null>(null);
  const [imapStatus, setImapStatus] = useState<ImapStatusPayload | null>(null);
  const [imapMessages, setImapMessages] = useState<ImapMessageItem[]>([]);
  const [imapBusy, setImapBusy] = useState(false);
  const [mqttStatus, setMqttStatus] = useState<MqttStatusPayload | null>(null);
  const [mqttTopic, setMqttTopic] = useState('lights/main');
  const [mqttPayload, setMqttPayload] = useState('ON');
  const [mqttBusy, setMqttBusy] = useState(false);

  // Diagnostics (DNS/DoH, NTP, TLS 1.3)
  const [dnsDomain, setDnsDomain] = useState('google.com');
  const [dnsType, setDnsType] = useState('A');
  const [dnsMode, setDnsMode] = useState<'doh' | 'system'>('doh');
  const [dnsResult, setDnsResult] = useState<{
    domain: string;
    type: string;
    mode: string;
    elapsedMs: number;
    answers: Array<{ data: string; ttl?: number }>;
  } | null>(null);
  const [dnsBusy, setDnsBusy] = useState(false);

  const [ntpServer, setNtpServer] = useState('time.google.com');
  const [ntpResult, setNtpResult] = useState<{
    server: string;
    ntpUtc: string;
    serverUtc: string;
    offsetMs: number;
    roundTripMs: number;
  } | null>(null);
  const [ntpBusy, setNtpBusy] = useState(false);

  const [tlsDomain, setTlsDomain] = useState('google.com');
  const [tlsResult, setTlsResult] = useState<{
    host: string;
    protocol: string;
    cipher: string;
    issuer: string;
    subject: string;
    validFrom: string;
    validTo: string;
    daysRemaining: number;
    authorized: boolean;
  } | null>(null);
  const [tlsBusy, setTlsBusy] = useState(false);

  // Live WebSocket + WebRTC check
  const [wsState, setWsState] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [wsMessage, setWsMessage] = useState('');
  const [webrtcSupported] = useState(
    typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function'
  );

  // Option 3 LAN Gateway & Strict Approval Control Plane
  const [infra, setInfra] = useState<InfraStatePayload | null>(null);
  const [newNodeName, setNewNodeName] = useState('');
  const [revealedToken, setRevealedToken] = useState<string | null>(null);

  const [taskAction, setTaskAction] = useState<InfraTaskAction>('ssh_command');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTargetNode, setTaskTargetNode] = useState('any');
  const [taskSummary, setTaskSummary] = useState('');
  const [sshTemplate, setSshTemplate] = useState('system_health');
  const [dhcpMac, setDhcpMac] = useState('');
  const [dhcpIp, setDhcpIp] = useState('');
  const [sftpPath, setSftpPath] = useState('/backups/showroom');
  const [wgPeerName, setWgPeerName] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [edge, imap, mqtt, infraRes] = await Promise.all([
        showroomApi.getNetEdgeInfo(),
        showroomApi.getImapStatus(),
        showroomApi.getMqttStatus(),
        showroomApi.getInfraState(),
      ]);
      setEdgeInfo(edge);
      setImapStatus(imap);
      setMqttStatus(mqtt);
      setInfra(infraRes);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load network status.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const testWebSocket = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setWsState('connecting');
    setWsMessage('Opening authenticated WebSocket...');
    try {
      const idToken = await user.getIdToken();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/api/ws`);
      const timer = setTimeout(() => {
        socket.close();
        setWsState('error');
        setWsMessage('WebSocket timed out (hosting proxy may restrict upgrades; REST fallback stays active).');
      }, 6000);

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'auth', token: idToken }));
      };
      socket.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; role?: string; peers?: number };
          if (msg.type === 'auth:ok') {
            clearTimeout(timer);
            setWsState('connected');
            setWsMessage(`Authenticated (${msg.role}) · ${msg.peers ?? 1} active staff peer(s)`);
            socket.send(JSON.stringify({ type: 'ping' }));
            setTimeout(() => socket.close(), 1200);
          }
        } catch {
          // Ignore malformed test frame
        }
      };
      socket.onerror = () => {
        clearTimeout(timer);
        setWsState('error');
        setWsMessage('Unable to open /api/ws in this browser context; REST polling remains active.');
      };
    } catch (err) {
      setWsState('error');
      setWsMessage(err instanceof Error ? err.message : 'WebSocket check failed.');
    }
  };

  const handleImapVerify = async () => {
    setImapBusy(true);
    try {
      const res = await showroomApi.verifyImap();
      notify('success', `IMAP connected (${res.totalMessages} messages in INBOX).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'IMAP verification failed.');
    } finally {
      setImapBusy(false);
    }
  };

  const handleImapFetch = async () => {
    setImapBusy(true);
    try {
      const res = await showroomApi.getImapMessages(15);
      setImapMessages(res.items);
      notify('success', `Loaded ${res.count} recent inbox message(s).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not fetch IMAP inbox.');
    } finally {
      setImapBusy(false);
    }
  };

  const handleMqttConnect = async () => {
    setMqttBusy(true);
    try {
      await showroomApi.connectMqtt();
      notify('success', 'MQTT connection initiated.');
      setTimeout(() => void loadAll(), 1200);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'MQTT connect failed.');
    } finally {
      setMqttBusy(false);
    }
  };

  const handleMqttDisconnect = async () => {
    setMqttBusy(true);
    try {
      await showroomApi.disconnectMqtt();
      notify('info', 'MQTT disconnected.');
      await loadAll();
    } finally {
      setMqttBusy(false);
    }
  };

  const handleMqttPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mqttTopic.trim()) return;
    setMqttBusy(true);
    try {
      await showroomApi.publishMqtt(mqttTopic.trim(), mqttPayload);
      notify('success', `Published command to ${mqttTopic.trim()}.`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'MQTT publish failed.');
    } finally {
      setMqttBusy(false);
    }
  };

  const handleRunDns = async (e: React.FormEvent) => {
    e.preventDefault();
    setDnsBusy(true);
    try {
      setDnsResult(await showroomApi.runDnsLookup({ domain: dnsDomain.trim(), type: dnsType, mode: dnsMode }));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'DNS lookup failed.');
    } finally {
      setDnsBusy(false);
    }
  };

  const handleCheckNtp = async () => {
    setNtpBusy(true);
    try {
      setNtpResult(await showroomApi.checkNtpSync(ntpServer));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'NTP sync check failed.');
    } finally {
      setNtpBusy(false);
    }
  };

  const handleInspectTls = async (e: React.FormEvent) => {
    e.preventDefault();
    setTlsBusy(true);
    try {
      setTlsResult(await showroomApi.inspectTls(tlsDomain.trim()));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'TLS inspection failed.');
    } finally {
      setTlsBusy(false);
    }
  };

  const handleCreateGatewayToken = async () => {
    if (!newNodeName.trim()) {
      notify('warning', 'Enter a Showroom LAN Gateway node name.');
      return;
    }
    try {
      const res = await showroomApi.createGatewayToken(newNodeName.trim());
      setRevealedToken(res.rawToken);
      setNewNodeName('');
      await loadAll();
      notify('success', 'Gateway token created. Copy it now — it is shown only once.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create token.');
    }
  };

  const handleRevokeGatewayToken = async (id: string) => {
    try {
      await showroomApi.revokeGatewayToken(id);
      await loadAll();
      notify('success', 'Gateway token revoked.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not revoke token.');
    }
  };

  const handleProposeTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) {
      notify('warning', 'Enter a short task title.');
      return;
    }
    const payload: Record<string, unknown> =
      taskAction === 'ssh_command'
        ? { template: sshTemplate }
        : taskAction === 'dhcp_reservation'
          ? { mac: dhcpMac.trim(), ip: dhcpIp.trim() }
          : taskAction === 'sftp_transfer'
            ? { remotePath: sftpPath.trim() }
            : taskAction === 'wireguard_peer'
              ? { peerName: wgPeerName.trim() }
              : { scope: 'all_devices' };

    setTaskBusy(true);
    try {
      await showroomApi.createInfraTask({
        action: taskAction,
        title: taskTitle.trim(),
        targetNodeId: taskTargetNode,
        summary: taskSummary.trim() || `${TASK_ACTION_LABELS[taskAction]} queued for Owner approval`,
        payload,
      });
      setTaskTitle('');
      setTaskSummary('');
      await loadAll();
      notify('success', 'Task queued under strict Owner approval.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to queue task.');
    } finally {
      setTaskBusy(false);
    }
  };

  const handleTaskDecision = async (id: string, approve: boolean) => {
    try {
      if (approve) await showroomApi.approveInfraTask(id);
      else await showroomApi.rejectInfraTask(id);
      await loadAll();
      notify('success', approve ? 'Task approved for LAN Gateway pickup.' : 'Task rejected.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Decision failed.');
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => notify('success', `${label} copied.`),
      () => notify('warning', 'Copy blocked by browser.')
    );
  };

  const pendingTaskCount = (infra?.tasks || []).filter((t) => t.status === 'pending_approval').length;

  const matrixRows: Array<{
    name: string;
    mode: string;
    status: string;
    tone: 'ok' | 'warn' | 'neutral' | 'accent';
    note: string;
  }> = [
    { name: 'SMTP', mode: 'In-App (Settings)', status: 'Active / Env', tone: 'ok', note: 'Automatic inquiry & reply emails via Nodemailer' },
    {
      name: 'IMAP',
      mode: 'In-App (imapflow)',
      status: imapStatus?.configured ? 'Configured' : 'Pending Env',
      tone: imapStatus?.configured ? 'ok' : 'warn',
      note: 'Read incoming inbox messages safely as plain text',
    },
    {
      name: 'MQTT',
      mode: 'In-App (mqtt)',
      status: mqttStatus?.connected ? 'Connected' : mqttStatus?.configured ? 'Standby' : 'Pending Env',
      tone: mqttStatus?.connected ? 'ok' : 'warn',
      note: 'Smart showroom IoT telemetry & command publishing',
    },
    { name: 'DNS / DoH', mode: 'In-App (Native)', status: 'Live', tone: 'ok', note: 'Cloudflare DoH & system resolver diagnostics' },
    { name: 'NTP', mode: 'In-App (UDP SNTP)', status: 'Live', tone: 'ok', note: 'Clock drift check against public NTP allowlist' },
    { name: 'TLS 1.3', mode: 'In-App + Edge', status: edgeInfo?.httpsEnforced ? 'HTTPS Active' : 'Live Tool', tone: 'ok', note: 'Certificate & cipher suite inspector' },
    { name: 'HTTP/3 (QUIC)', mode: 'Cloud Edge / CDN', status: 'Edge Managed', tone: 'accent', note: 'Terminated automatically by cloud proxy/CDN' },
    { name: 'WebSocket', mode: 'In-App (/api/ws)', status: wsState === 'connected' ? 'Verified' : 'Ready', tone: 'ok', note: 'Authenticated live broadcasts for Staff/Owner' },
    { name: 'WebRTC', mode: 'Signaling Relay', status: webrtcSupported ? 'Ready' : 'Unsupported', tone: webrtcSupported ? 'ok' : 'neutral', note: 'Peer offer/answer/ICE relay over /api/ws' },
    {
      name: 'DHCP',
      mode: 'Option 3 LAN Agent',
      status: (infra?.nodes.length || 0) > 0 ? 'Node Linked' : 'Agent Needed',
      tone: (infra?.nodes.length || 0) > 0 ? 'ok' : 'neutral',
      note: 'Approval-gated static reservations via local gateway',
    },
    {
      name: 'SSH',
      mode: 'Option 3 LAN Agent',
      status: 'Allowlisted Only',
      tone: 'accent',
      note: 'No raw shell; approved safe templates only',
    },
    {
      name: 'SFTP',
      mode: 'Option 3 LAN Agent',
      status: (infra?.nodes.length || 0) > 0 ? 'Node Linked' : 'Agent Needed',
      tone: (infra?.nodes.length || 0) > 0 ? 'ok' : 'neutral',
      note: 'Approval-gated backup/file transfers on LAN',
    },
    {
      name: 'SNMP',
      mode: 'Option 3 LAN Agent',
      status: (infra?.nodes.length || 0) > 0 ? 'Node Linked' : 'Agent Needed',
      tone: (infra?.nodes.length || 0) > 0 ? 'ok' : 'neutral',
      note: 'Router, switch, UPS & printer telemetry',
    },
    {
      name: 'WireGuard VPN',
      mode: 'Option 3 LAN Agent',
      status: 'PubKey Only',
      tone: 'accent',
      note: 'Peer status & fingerprints (never stores private keys)',
    },
  ];

  const tabs: Array<{ id: InfraTab; label: string }> = [
    { id: 'overview', label: 'Overview & Edge' },
    { id: 'imap', label: 'IMAP Inbox' },
    { id: 'mqtt', label: 'MQTT IoT' },
    { id: 'diagnostics', label: 'DNS · NTP · TLS' },
    { id: 'gateway', label: `LAN Gateway${pendingTaskCount ? ` (${pendingTaskCount})` : ''}` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Network, Protocols & LAN Control"
        subtitle="Unified Owner-only control plane connecting website, backend, email/IoT protocols, and your optional showroom LAN Gateway (Option 3)."
        action={
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#241D17] overflow-x-auto pb-0.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
              tab === t.id
                ? 'border-[#C88A4B] text-[#F5EFE8]'
                : 'border-transparent text-[#8C8177] hover:text-[#E8DDD1]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* OVERVIEW & EDGE */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SectionCard
              title="HTTP/3 & TLS 1.3 Edge Status"
              subtitle="Live transport metadata observed on this request."
            >
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-3">
                    <p className="text-[#786D63]">Edge Scheme</p>
                    <p className="font-mono text-sm text-[#F5EFE8] mt-0.5 uppercase">
                      {edgeInfo?.edgeProtocol || '—'}
                    </p>
                  </div>
                  <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-3">
                    <p className="text-[#786D63]">Node Container HTTP</p>
                    <p className="font-mono text-sm text-[#F5EFE8] mt-0.5">
                      HTTP/{edgeInfo?.containerHttpVersion || '1.1'}
                    </p>
                  </div>
                </div>
                <p className="text-[#A69B90] leading-relaxed">{edgeInfo?.http3Note || 'Loading edge diagnostics...'}</p>
              </div>
            </SectionCard>

            <SectionCard
              title="WebSocket & WebRTC Signaling"
              subtitle="Authenticated /api/ws hub for live updates and peer signaling."
              action={
                <Button variant="primary" size="sm" onClick={testWebSocket} disabled={wsState === 'connecting'}>
                  <Activity className="w-3.5 h-3.5" />
                  {wsState === 'connecting' ? 'Testing...' : 'Test /api/ws'}
                </Button>
              }
            >
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-2 border-b border-[#241D17]">
                  <span className="text-[#8C8177]">WebSocket Hub</span>
                  <StatusText
                    label={
                      wsState === 'connected'
                        ? 'Connected'
                        : wsState === 'error'
                          ? 'Fallback REST'
                          : 'Ready'
                    }
                    tone={wsState === 'connected' ? 'ok' : wsState === 'error' ? 'warn' : 'accent'}
                  />
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#241D17]">
                  <span className="text-[#8C8177]">Browser WebRTC</span>
                  <StatusText label={webrtcSupported ? 'Supported' : 'Unavailable'} tone={webrtcSupported ? 'ok' : 'neutral'} />
                </div>
                {wsMessage && <p className="text-[#C5B9AD]">{wsMessage}</p>}
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Protocol Capability Matrix"
            subtitle="Clear separation between cloud in-app services, edge-terminated protocols, and approval-gated LAN services."
          >
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#241D17] text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Protocol</th>
                    <th className="py-2.5 text-left font-medium">Where It Runs</th>
                    <th className="py-2.5 text-left font-medium">Status</th>
                    <th className="py-2.5 text-left font-medium">Security / Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {matrixRows.map((row) => (
                    <tr key={row.name}>
                      <td className="py-2.5 font-mono font-semibold text-[#F5EFE8] whitespace-nowrap">{row.name}</td>
                      <td className="py-2.5 text-[#C5B9AD] whitespace-nowrap">{row.mode}</td>
                      <td className="py-2.5 whitespace-nowrap">
                        <StatusText label={row.status} tone={row.tone} />
                      </td>
                      <td className="py-2.5 text-[#8C8177]">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* IMAP INBOX */}
      {tab === 'imap' && (
        <SectionCard
          title="IMAP Inbox Sync"
          subtitle="Read recent incoming emails safely as plain text. Credentials remain strictly in server environment secrets."
          action={
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleImapVerify} disabled={imapBusy || !imapStatus?.configured}>
                <ShieldCheck className="w-3.5 h-3.5" />
                Verify
              </Button>
              <Button variant="primary" size="sm" onClick={handleImapFetch} disabled={imapBusy || !imapStatus?.configured}>
                <Mail className="w-3.5 h-3.5" />
                {imapBusy ? 'Loading...' : 'Fetch INBOX'}
              </Button>
            </div>
          }
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#F5EFE8]">Connection Status</span>
                  <StatusText
                    label={imapStatus?.configured ? 'Configured' : 'Pending Secrets'}
                    tone={imapStatus?.configured ? 'ok' : 'warn'}
                  />
                </div>
                {imapStatus?.configured ? (
                  <p className="font-mono text-[#A69B90]">
                    {imapStatus.host}:{imapStatus.port} ({imapStatus.secure ? 'TLS' : 'Plain'}) · {imapStatus.userMasked}
                  </p>
                ) : (
                  <p className="text-[#8C8177]">
                    Add IMAP_HOST, IMAP_PORT (993), IMAP_SECURE (true), IMAP_USER, and IMAP_PASS in environment secrets.
                  </p>
                )}
              </div>
              <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-1 font-mono text-[11px] text-[#C5B9AD]">
                <p>IMAP_HOST=imap.gmail.com <span className="text-[#786D63]">(or imap.zoho.in)</span></p>
                <p>IMAP_PORT=993</p>
                <p>IMAP_SECURE=true</p>
                <p>IMAP_USER=your-email@example.com</p>
                <p>IMAP_PASS=app-password</p>
              </div>
            </div>

            {imapMessages.length === 0 ? (
              <EmptyState
                icon={<Mail className="w-5 h-5" />}
                title="No inbox messages loaded yet"
                description={
                  imapStatus?.configured
                    ? 'Click Fetch INBOX above to load recent messages safely as plain text.'
                    : 'Configure IMAP environment variables first, then fetch your inbox here.'
                }
              />
            ) : (
              <div className="divide-y divide-[#241D17]">
                {imapMessages.map((m) => (
                  <div key={m.uid} className="py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-[#F5EFE8]">
                        {!m.seen && <span className="text-[#D99B58] mr-1.5">•</span>}
                        {m.subject}
                      </p>
                      <span className="text-[11px] font-mono text-[#786D63]">
                        {new Date(m.date).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-xs text-[#A69B90]">{m.from}</p>
                    {m.snippet && <p className="text-xs text-[#8C8177] leading-relaxed">{m.snippet}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* MQTT SMART SHOWROOM */}
      {tab === 'mqtt' && (
        <div className="space-y-5">
          <SectionCard
            title="MQTT Smart Showroom Broker"
            subtitle="Live IoT telemetry and automation control using server-side mqtts:// or wss:// credentials."
            action={
              <div className="flex items-center gap-2">
                {mqttStatus?.connected ? (
                  <Button variant="secondary" size="sm" onClick={handleMqttDisconnect} disabled={mqttBusy}>
                    Disconnect
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" onClick={handleMqttConnect} disabled={mqttBusy || !mqttStatus?.configured}>
                    <Radio className="w-3.5 h-3.5" />
                    Connect Broker
                  </Button>
                )}
              </div>
            }
          >
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#F5EFE8]">Broker Status</span>
                    <StatusText
                      label={mqttStatus?.connected ? 'Connected' : mqttStatus?.configured ? 'Disconnected' : 'Pending Secrets'}
                      tone={mqttStatus?.connected ? 'ok' : 'warn'}
                    />
                  </div>
                  <p className="font-mono text-[#A69B90]">
                    {mqttStatus?.brokerDisplay || 'Set MQTT_BROKER_URL (mqtts://...)'}
                  </p>
                  <p className="text-[#786D63]">
                    Topic prefix: <span className="font-mono text-[#D99B58]">{mqttStatus?.topicPrefix || 'showroom'}/#</span>
                  </p>
                  {mqttStatus?.lastError && <p className="text-[#F2A6A6]">{mqttStatus.lastError}</p>}
                </div>

                <form onSubmit={handleMqttPublish} className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-3">
                  <p className="font-medium text-[#F5EFE8]">Publish Command (Owner Only)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={mqttTopic}
                      onChange={(e) => setMqttTopic(e.target.value)}
                      placeholder="lights/main"
                      className="font-mono text-xs !min-h-[36px]"
                    />
                    <Input
                      value={mqttPayload}
                      onChange={(e) => setMqttPayload(e.target.value)}
                      placeholder="ON / OFF / JSON"
                      className="font-mono text-xs !min-h-[36px]"
                    />
                  </div>
                  <Button type="submit" variant="primary" size="sm" disabled={mqttBusy || !mqttStatus?.connected}>
                    <Send className="w-3.5 h-3.5" />
                    Publish to Topic
                  </Button>
                </form>
              </div>

              {mqttStatus && mqttStatus.recentEvents.length > 0 ? (
                <div className="overflow-x-auto -mx-5 px-5 pt-2 border-t border-[#241D17]">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#241D17] text-[#8C8177]">
                        <th className="py-2 text-left font-medium">Time</th>
                        <th className="py-2 text-left font-medium">Dir</th>
                        <th className="py-2 text-left font-medium">Topic</th>
                        <th className="py-2 text-left font-medium">Payload</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E1814]">
                      {mqttStatus.recentEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 font-mono text-[#786D63] whitespace-nowrap">
                            {new Date(ev.at).toLocaleTimeString()}
                          </td>
                          <td className="py-2 whitespace-nowrap">
                            <StatusText label={ev.direction === 'in' ? 'IN' : 'OUT'} tone={ev.direction === 'in' ? 'accent' : 'ok'} />
                          </td>
                          <td className="py-2 font-mono text-[#D99B58]">{ev.topic}</td>
                          <td className="py-2 font-mono text-[#E8DDD1] truncate max-w-[320px]">{ev.payload}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  icon={<Wifi className="w-5 h-5" />}
                  title="No MQTT telemetry received yet"
                  description="Configure MQTT_BROKER_URL, MQTT_USERNAME, MQTT_PASSWORD, and MQTT_TOPIC_PREFIX in environment secrets, then connect to see live showroom device events."
                />
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* DNS / DoH, NTP, TLS 1.3 */}
      {tab === 'diagnostics' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <SectionCard title="DNS / DNS-over-HTTPS" subtitle="Public domain resolver lookup.">
            <form onSubmit={handleRunDns} className="space-y-3">
              <Field label="Domain">
                <Input value={dnsDomain} onChange={(e) => setDnsDomain(e.target.value)} placeholder="example.com" className="font-mono" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Select value={dnsType} onChange={(e) => setDnsType(e.target.value)}>
                  {['A', 'AAAA', 'MX', 'TXT', 'CNAME', 'NS'].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
                <Select value={dnsMode} onChange={(e) => setDnsMode(e.target.value as 'doh' | 'system')}>
                  <option value="doh">DoH (Cloudflare)</option>
                  <option value="system">System DNS</option>
                </Select>
              </div>
              <Button type="submit" variant="primary" size="sm" className="w-full" disabled={dnsBusy}>
                <Globe className="w-3.5 h-3.5" />
                {dnsBusy ? 'Querying...' : 'Run Lookup'}
              </Button>
            </form>
            {dnsResult && (
              <div className="mt-4 pt-3 border-t border-[#241D17] space-y-1.5 text-xs">
                <p className="text-[#8C8177]">
                  {dnsResult.mode.toUpperCase()} · {dnsResult.elapsedMs} ms · {dnsResult.answers.length} record(s)
                </p>
                <div className="bg-[#110E0C] border border-[#241D17] rounded p-2.5 font-mono text-[11px] text-[#E8DDD1] space-y-1 break-all">
                  {dnsResult.answers.length === 0
                    ? 'No records returned.'
                    : dnsResult.answers.map((a, idx) => (
                        <p key={idx}>
                          {a.data}
                          {a.ttl !== undefined ? <span className="text-[#786D63]"> (TTL {a.ttl}s)</span> : ''}
                        </p>
                      ))}
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard title="NTP Time Sync" subtitle="Check server clock drift via public SNTP.">
            <div className="space-y-3">
              <Field label="Public NTP Pool">
                <Select value={ntpServer} onChange={(e) => setNtpServer(e.target.value)}>
                  {(edgeInfo?.allowedNtpServers || ['time.google.com', 'time.cloudflare.com', 'pool.ntp.org']).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button variant="primary" size="sm" className="w-full" onClick={handleCheckNtp} disabled={ntpBusy}>
                <Clock className="w-3.5 h-3.5" />
                {ntpBusy ? 'Checking UDP/123...' : 'Check Clock Drift'}
              </Button>
            </div>
            {ntpResult && (
              <div className="mt-4 pt-3 border-t border-[#241D17] space-y-2 text-xs font-mono">
                <div className="flex justify-between">
                  <span className="text-[#8C8177]">Offset</span>
                  <span className="text-[#D99B58]">{ntpResult.offsetMs} ms</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C8177]">RTT</span>
                  <span className="text-[#F5EFE8]">{ntpResult.roundTripMs} ms</span>
                </div>
                <div className="text-[11px] text-[#A69B90]">
                  <p>NTP: {ntpResult.ntpUtc}</p>
                  <p>Srv: {ntpResult.serverUtc}</p>
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard title="TLS 1.3 Inspector" subtitle="Verify protocol, cipher & cert expiry.">
            <form onSubmit={handleInspectTls} className="space-y-3">
              <Field label="Public Domain">
                <Input value={tlsDomain} onChange={(e) => setTlsDomain(e.target.value)} placeholder="google.com" className="font-mono" />
              </Field>
              <Button type="submit" variant="primary" size="sm" className="w-full" disabled={tlsBusy}>
                <Lock className="w-3.5 h-3.5" />
                {tlsBusy ? 'Inspecting...' : 'Inspect TLS'}
              </Button>
            </form>
            {tlsResult && (
              <div className="mt-4 pt-3 border-t border-[#241D17] space-y-1.5 text-xs font-mono">
                <div className="flex justify-between">
                  <span className="text-[#8C8177]">Protocol</span>
                  <span className={tlsResult.protocol === 'TLSv1.3' ? 'text-[#48C288]' : 'text-[#D99B58]'}>
                    {tlsResult.protocol}
                  </span>
                </div>
                <p className="text-[11px] text-[#E8DDD1] break-all">{tlsResult.cipher}</p>
                <p className="text-[11px] text-[#A69B90]">Issuer: {tlsResult.issuer}</p>
                <p className="text-[11px] text-[#A69B90]">
                  Expires in: <strong className="text-[#F5EFE8]">{tlsResult.daysRemaining} days</strong>
                </p>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* OPTION 3: LAN GATEWAY & STRICT APPROVAL CONTROL PLANE */}
      {tab === 'gateway' && (
        <div className="space-y-5">
          {/* Gateway Tokens */}
          <SectionCard
            title="Showroom LAN Gateway Tokens (Option 3)"
            subtitle="Link an on-site mini-PC/server inside your showroom network to monitor DHCP, SNMP, SSH, SFTP & WireGuard safely."
          >
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2 max-w-lg">
                <Input
                  value={newNodeName}
                  onChange={(e) => setNewNodeName(e.target.value)}
                  placeholder="e.g. Main Showroom Gateway"
                />
                <Button variant="primary" size="sm" onClick={handleCreateGatewayToken}>
                  <KeyRound className="w-3.5 h-3.5" />
                  Create Token
                </Button>
              </div>

              {(infra?.tokens || []).length > 0 && (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#241D17] text-[#8C8177]">
                        <th className="py-2 text-left font-medium">Node Name</th>
                        <th className="py-2 text-left font-medium">Prefix</th>
                        <th className="py-2 text-left font-medium">Last Seen</th>
                        <th className="py-2 text-right font-medium">Status</th>
                        <th className="py-2 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E1814]">
                      {infra!.tokens.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 text-[#F5EFE8] font-medium">{t.name}</td>
                          <td className="py-2.5 font-mono text-[#D99B58]">{t.tokenPrefix}…</td>
                          <td className="py-2.5 text-[#8C8177] font-mono">
                            {t.lastSeenAt ? new Date(t.lastSeenAt).toLocaleString() : 'Never'}
                          </td>
                          <td className="py-2.5 text-right">
                            <StatusText label={t.revoked ? 'Revoked' : 'Active'} tone={t.revoked ? 'neutral' : 'ok'} />
                          </td>
                          <td className="py-2.5 text-right">
                            {!t.revoked && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeGatewayToken(t.id)}
                                className="text-[#E66B6B] hover:text-[#F5EFE8] cursor-pointer inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-3 text-[11px] font-mono text-[#A69B90] space-y-1">
                <p className="text-[#F5EFE8] font-sans text-xs font-medium mb-1">Gateway Agent Endpoints</p>
                <p>POST /api/gateway/heartbeat  (Authorization: Bearer nss_gw_...)</p>
                <p>GET  /api/gateway/tasks?nodeId=showroom-01</p>
                <p>POST /api/gateway/tasks/:id/report</p>
              </div>
            </div>
          </SectionCard>

          {/* Propose Sensitive LAN Task + Approval Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5">
              <SectionCard
                title="Queue Sensitive Operation"
                subtitle="Strict access control: nothing executes until Owner approves below."
              >
                <form onSubmit={handleProposeTask} className="space-y-3">
                  <Field label="Operation Type">
                    <Select value={taskAction} onChange={(e) => setTaskAction(e.target.value as InfraTaskAction)}>
                      <option value="ssh_command">SSH Command (Allowlisted Template)</option>
                      <option value="dhcp_reservation">DHCP Static Reservation</option>
                      <option value="sftp_transfer">SFTP Backup Transfer</option>
                      <option value="wireguard_peer">WireGuard Peer Update</option>
                      <option value="snmp_poll">SNMP Device Health Poll</option>
                    </Select>
                  </Field>
                  <Field label="Title" required>
                    <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Short description" />
                  </Field>
                  <Field label="Target Gateway Node">
                    <Select value={taskTargetNode} onChange={(e) => setTaskTargetNode(e.target.value)}>
                      <option value="any">Any Connected Gateway</option>
                      {(infra?.nodes || []).map((n) => (
                        <option key={n.nodeId} value={n.nodeId}>
                          {n.nodeName} ({n.nodeId})
                        </option>
                      ))}
                    </Select>
                  </Field>

                  {taskAction === 'ssh_command' && (
                    <Field label="Approved Safe Template" hint="Arbitrary raw shell commands are blocked.">
                      <Select value={sshTemplate} onChange={(e) => setSshTemplate(e.target.value)}>
                        {(infra?.allowedSshTemplates || ['system_health', 'disk_usage', 'service_status']).map((tpl) => (
                          <option key={tpl} value={tpl}>
                            {tpl}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}

                  {taskAction === 'dhcp_reservation' && (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="MAC Address">
                        <Input value={dhcpMac} onChange={(e) => setDhcpMac(e.target.value)} placeholder="AA:BB:CC:DD:EE:FF" className="font-mono" />
                      </Field>
                      <Field label="Static IP">
                        <Input value={dhcpIp} onChange={(e) => setDhcpIp(e.target.value)} placeholder="192.168.1.50" className="font-mono" />
                      </Field>
                    </div>
                  )}

                  {taskAction === 'sftp_transfer' && (
                    <Field label="Remote Path">
                      <Input value={sftpPath} onChange={(e) => setSftpPath(e.target.value)} className="font-mono" />
                    </Field>
                  )}

                  {taskAction === 'wireguard_peer' && (
                    <Field label="Peer Label (no private keys)">
                      <Input value={wgPeerName} onChange={(e) => setWgPeerName(e.target.value)} placeholder="owner-laptop" />
                    </Field>
                  )}

                  <Field label="Notes">
                    <Textarea value={taskSummary} onChange={(e) => setTaskSummary(e.target.value)} className="!min-h-[60px]" />
                  </Field>
                  <Button type="submit" variant="primary" className="w-full" disabled={taskBusy}>
                    <Plus className="w-4 h-4" />
                    Submit for Approval
                  </Button>
                </form>
              </SectionCard>
            </div>

            <div className="lg:col-span-7">
              <SectionCard
                title="Approval Queue & Task History"
                subtitle="DHCP, SSH, SFTP, SNMP & WireGuard tasks require explicit Owner approval."
              >
                {(infra?.tasks || []).length === 0 ? (
                  <EmptyState
                    icon={<Terminal className="w-5 h-5" />}
                    title="No sensitive tasks queued"
                    description="Propose an allowlisted SSH health check, DHCP reservation, or SFTP backup on the left."
                  />
                ) : (
                  <div className="divide-y divide-[#241D17]">
                    {infra!.tasks.map((task) => (
                      <div key={task.id} className="py-3.5 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-[#F5EFE8]">
                              <span className="font-mono text-xs text-[#D99B58] mr-2">{task.taskNo}</span>
                              {task.title}
                            </p>
                            <p className="text-xs text-[#8C8177] mt-0.5">
                              {TASK_ACTION_LABELS[task.action]} · Target: {task.targetNodeId}
                            </p>
                          </div>
                          <StatusText
                            label={task.status.replace('_', ' ')}
                            tone={TASK_STATUS_TONE[task.status] || 'neutral'}
                          />
                        </div>
                        {task.summary && <p className="text-xs text-[#A69B90]">{task.summary}</p>}
                        <p className="text-[11px] font-mono text-[#786D63] break-all">
                          Payload: {JSON.stringify(task.payload)}
                        </p>
                        {task.resultNote && (
                          <p className="text-xs text-[#C5B9AD]">Result: {task.resultNote}</p>
                        )}
                        {task.status === 'pending_approval' && (
                          <div className="flex items-center gap-2 pt-1">
                            <Button variant="primary" size="sm" onClick={() => void handleTaskDecision(task.id, true)}>
                              <Check className="w-3.5 h-3.5" />
                              Approve for Gateway
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => void handleTaskDecision(task.id, false)}>
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          </div>

          {/* Connected Showroom LAN Nodes */}
          <SectionCard
            title="Connected Showroom LAN Nodes"
            subtitle="Live DHCP leases, SNMP health, SSH hosts, SFTP endpoints, and WireGuard peers reported by your on-site agent."
          >
            {(infra?.nodes || []).length === 0 ? (
              <EmptyState
                icon={<Server className="w-5 h-5" />}
                title="No LAN Gateway nodes reporting yet"
                description="Generate a Gateway token above and send heartbeats from your showroom mini-PC/server to view DHCP leases, SNMP metrics, SSH hosts, SFTP status, and WireGuard peer fingerprints here."
              />
            ) : (
              <div className="space-y-4">
                {infra!.nodes.map((node) => (
                  <div key={node.nodeId} className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#F5EFE8]">{node.nodeName}</p>
                        <p className="text-xs font-mono text-[#8C8177]">
                          {node.nodeId} · {node.localIp || 'LAN'} · v{node.version}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-[#48C288]">
                        Heartbeat: {new Date(node.lastHeartbeatAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-2 border-t border-[#241D17]">
                      <div>
                        <p className="text-[#786D63]">DHCP Leases</p>
                        <p className="font-mono text-[#F5EFE8]">{node.dhcpLeases.length}</p>
                      </div>
                      <div>
                        <p className="text-[#786D63]">SNMP Devices</p>
                        <p className="font-mono text-[#F5EFE8]">{node.snmpDevices.length}</p>
                      </div>
                      <div>
                        <p className="text-[#786D63]">SSH Hosts</p>
                        <p className="font-mono text-[#F5EFE8]">{node.sshHosts.length}</p>
                      </div>
                      <div>
                        <p className="text-[#786D63]">SFTP Targets</p>
                        <p className="font-mono text-[#F5EFE8]">{node.sftpEndpoints.length}</p>
                      </div>
                      <div>
                        <p className="text-[#786D63]">WireGuard Peers</p>
                        <p className="font-mono text-[#F5EFE8]">{node.wireGuardPeers.length}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* Audit Log */}
          {(infra?.auditLog || []).length > 0 && (
            <SectionCard title="Infrastructure Audit Log" subtitle="Immutable trail of token and approval decisions.">
              <div className="divide-y divide-[#1E1814] text-xs">
                {infra!.auditLog.slice(0, 20).map((ev) => (
                  <div key={ev.id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span className="text-[#C5B9AD]">
                      <span className="font-mono text-[#D99B58] mr-2">{ev.action}</span>
                      {ev.detail}
                    </span>
                    <span className="font-mono text-[#786D63]">
                      {ev.actor} · {new Date(ev.at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* One-time Gateway Token Reveal Modal */}
      <Modal
        open={Boolean(revealedToken)}
        onClose={() => setRevealedToken(null)}
        title="Copy LAN Gateway Token"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setRevealedToken(null)}>
            Done
          </Button>
        }
      >
        <div className="space-y-3 text-xs text-[#C5B9AD]">
          <p>
            Store this token securely on your on-premises showroom gateway machine. It is shown <strong>only once</strong> and stored only as a SHA-256 hash on the server.
          </p>
          <div className="bg-[#110E0C] border border-[#3A2E24] rounded-md p-3 font-mono text-[#D99B58] break-all">
            {revealedToken}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => revealedToken && copyText(revealedToken, 'Gateway token')}
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Token
          </Button>
        </div>
      </Modal>

      {/* Subtle architectural note */}
      <div className="flex items-start gap-2.5 text-xs text-[#786D63] border-t border-[#241D17] pt-4">
        <HardDrive className="w-4 h-4 text-[#C88A4B] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          All email, broker, and gateway credentials stay exclusively on the server (or on-premises LAN agent). Private VPN keys and arbitrary SSH shell commands are intentionally disallowed by policy.
        </p>
      </div>
    </div>
  );
}
