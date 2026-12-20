import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  PlugZap,
  Briefcase,
  RefreshCw,
  Check,
  X,
  Copy,
  Trash2,
  Plus,
  AlertTriangle,
  History,
  Send,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { showroomApi, type AdminMcpStatePayload, type PublicBusinessProfile } from '../../lib/apiClient';
import type { ApprovalRequest, McpScope, ServiceOffering } from '../../types/erp';
import { round2 } from '../../lib/gst';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SectionCard,
  StatTile,
  StatusText,
  Textarea,
} from '../ui/Primitives';

type TabId = 'approvals' | 'tokens' | 'chatgpt' | 'services' | 'audit';

const SCOPE_LABELS: Record<McpScope, { label: string; kind: 'Read' | 'Approval Required' }> = {
  'read:store': { label: 'Store & Services Profile', kind: 'Read' },
  'read:catalog': { label: 'Products & Categories', kind: 'Read' },
  'read:inquiries': { label: 'Customer Inquiries', kind: 'Read' },
  'read:customers': { label: 'CRM Customers', kind: 'Read' },
  'read:analytics': { label: 'ERP Sales & GST Summary', kind: 'Read' },
  'propose:products': { label: 'Propose New Products', kind: 'Approval Required' },
  'propose:services': { label: 'Propose New Services', kind: 'Approval Required' },
  'propose:inquiries': { label: 'Propose Inquiry Updates', kind: 'Approval Required' },
  'propose:customers': { label: 'Propose New Customers', kind: 'Approval Required' },
};

export function McpApprovalsView() {
  const { settings, categories, products, customers, invoices, workOrders, inquiries, notify } = useStore();

  const [tab, setTab] = useState<TabId>('approvals');
  const [state, setState] = useState<AdminMcpStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingSnap, setSyncingSnap] = useState(false);

  // Token creation
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [tokenName, setTokenName] = useState('ChatGPT Connector');
  const [tokenDays, setTokenDays] = useState('90');
  const [selectedScopes, setSelectedScopes] = useState<McpScope[]>([
    'read:store',
    'read:catalog',
    'read:inquiries',
    'read:analytics',
    'propose:products',
    'propose:services',
    'propose:inquiries',
  ]);
  const [generatedRawToken, setGeneratedRawToken] = useState<string | null>(null);
  const [creatingToken, setCreatingToken] = useState(false);

  // Approval decision notes
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  // Service management
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceOffering | null>(null);
  const [srvName, setSrvName] = useState('');
  const [srvCategory, setSrvCategory] = useState('');
  const [srvDesc, setSrvDesc] = useState('');
  const [srvPrice, setSrvPrice] = useState('');
  const [srvTurnaround, setSrvTurnaround] = useState('');
  const [srvActive, setSrvActive] = useState(true);

  // Public storefront profile form
  const [profileForm, setProfileForm] = useState<PublicBusinessProfile>({
    businessName: settings.businessName || 'Narayan Smart Showroom',
    legalName: settings.legalName || '',
    tagline: '',
    description: '',
    gstin: settings.gstin || '',
    stateName: settings.stateName || 'Maharashtra',
    stateCode: settings.stateCode || '27',
    address: settings.address || '',
    phone: settings.phone || '',
    whatsapp: '',
    email: settings.email || '',
    hours: 'Mon - Sat · 10:00 AM - 7:30 PM',
    upiId: settings.upiId || '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Interactive MCP tester
  const [testToken, setTestToken] = useState('');
  const [testOutput, setTestOutput] = useState('');
  const [testing, setTesting] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const mcpUrl = `${origin}/api/mcp`;
  const openApiUrl = `${origin}/api/mcp/openapi.json`;
  const customerUrl = `${origin}/customer`;

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const data = await showroomApi.getMcpState();
      setState(data);
      setProfileForm(data.publicProfile);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load MCP state.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleSyncSnapshot = useCallback(async () => {
    setSyncingSnap(true);
    try {
      const activeInvoices = invoices.filter((i) => i.status !== 'cancelled');
      const totalSales = round2(activeInvoices.reduce((s, i) => s + (i.grandTotal || 0), 0));
      const totalReceivables = round2(customers.reduce((s, c) => s + Math.max(0, c.balanceDue || 0), 0));
      const gstCollected = round2(
        activeInvoices.reduce((s, i) => s + (i.cgstTotal || 0) + (i.sgstTotal || 0) + (i.igstTotal || 0), 0)
      );
      const lowStockCount = products.filter((p) => (p.totalStock || 0) <= (p.reorderLevel || 0)).length;
      const openWorkOrders = workOrders.filter((w) => w.status === 'open' || w.status === 'in_progress').length;
      const newInquiries = inquiries.filter((i) => i.status === 'new').length;

      await showroomApi.syncMcpSnapshot({
        settings: {
          businessName: settings.businessName,
          legalName: settings.legalName || '',
          gstin: settings.gstin || '',
          stateName: settings.stateName || 'Maharashtra',
          stateCode: settings.stateCode || '27',
          address: settings.address || '',
          phone: settings.phone || '',
          email: settings.email || '',
          upiId: settings.upiId || '',
        },
        summary: {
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
        },
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          defaultHsn: c.defaultHsn || '',
          defaultGstRate: c.defaultGstRate,
        })),
        products: products
          .filter((p) => p.active !== false)
          .map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            categoryName: p.categoryName || '',
            hsnCode: p.hsnCode || '',
            unit: p.unit,
            gstRate: p.gstRate,
            salePrice: p.salePrice,
            priceInclGst: round2(p.salePrice + (p.salePrice * p.gstRate) / 100),
            totalStock: p.totalStock,
            reorderLevel: p.reorderLevel,
          })),
        customers: customers.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          city: c.city || '',
          stateCode: c.stateCode,
          gstin: c.gstin || '',
          balanceDue: c.balanceDue,
        })),
        inquiries: inquiries.map((i) => ({
          id: i.id,
          inquiryNo: i.inquiryNo,
          customerName: i.customerName,
          phone: i.phone,
          subject: i.subject,
          status: i.status,
          adminNote: i.adminNote || '',
        })),
      });
      notify('success', 'Live ERP snapshot synced for MCP & ChatGPT Connector.');
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to sync snapshot.');
    } finally {
      setSyncingSnap(false);
    }
  }, [categories, customers, inquiries, invoices, loadState, notify, products, settings, workOrders]);

  const pendingCount = useMemo(
    () => (state?.approvals || []).filter((a) => a.status === 'pending').length,
    [state]
  );
  const activeTokensCount = useMemo(
    () => (state?.tokens || []).filter((t) => !t.revoked).length,
    [state]
  );

  const toggleScope = (scope: McpScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateToken = async () => {
    if (!tokenName.trim() || selectedScopes.length === 0) {
      notify('warning', 'Provide a token name and select at least one permission scope.');
      return;
    }
    setCreatingToken(true);
    try {
      const daysNum = Number(tokenDays);
      const res = await showroomApi.createMcpToken({
        name: tokenName.trim(),
        scopes: selectedScopes,
        expiresInDays: Number.isFinite(daysNum) && daysNum > 0 ? daysNum : null,
      });
      setGeneratedRawToken(res.rawToken);
      setTestToken(res.rawToken);
      setTokenModalOpen(false);
      await loadState();
      notify('success', 'Access token generated. Copy and save it now — it is shown only once.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create token.');
    } finally {
      setCreatingToken(false);
    }
  };

  const handleRevokeToken = async (id: string) => {
    try {
      await showroomApi.revokeMcpToken(id);
      notify('success', 'Access token revoked immediately.');
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to revoke token.');
    }
  };

  const handleApprovalDecision = async (item: ApprovalRequest, decision: 'approve' | 'reject') => {
    setBusyApprovalId(item.id);
    try {
      const note = decisionNotes[item.id];
      if (decision === 'approve') {
        await showroomApi.approveRequest(item.id, note);
        notify('success', `${item.approvalNo} approved and applied.`);
      } else {
        await showroomApi.rejectRequest(item.id, note);
        notify('info', `${item.approvalNo} rejected.`);
      }
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to process approval.');
    } finally {
      setBusyApprovalId(null);
    }
  };

  const openNewService = () => {
    setEditingService(null);
    setSrvName('');
    setSrvCategory('');
    setSrvDesc('');
    setSrvPrice('');
    setSrvTurnaround('');
    setSrvActive(true);
    setServiceModalOpen(true);
  };

  const openEditService = (s: ServiceOffering) => {
    setEditingService(s);
    setSrvName(s.name);
    setSrvCategory(s.category);
    setSrvDesc(s.description);
    setSrvPrice(s.priceLabel);
    setSrvTurnaround(s.turnaround);
    setSrvActive(s.active);
    setServiceModalOpen(true);
  };

  const handleSaveService = async () => {
    if (!srvName.trim()) return;
    try {
      await showroomApi.saveService({
        id: editingService?.id,
        name: srvName.trim(),
        category: srvCategory.trim() || 'Business Service',
        description: srvDesc.trim(),
        priceLabel: srvPrice.trim() || 'Quote on request',
        turnaround: srvTurnaround.trim(),
        active: srvActive,
      });
      setServiceModalOpen(false);
      notify('success', editingService ? 'Service updated.' : 'Service published to Customer Page.');
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save service.');
    }
  };

  const handleDeleteService = async (id: string) => {
    try {
      await showroomApi.deleteService(id);
      notify('success', 'Service removed from Customer Page.');
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete service.');
    }
  };

  const handleSavePublicProfile = async () => {
    setSavingProfile(true);
    try {
      await showroomApi.savePublicProfile(profileForm);
      notify('success', 'Public Customer Website profile saved.');
      await loadState();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save storefront profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const runMcpTest = async (method: 'initialize' | 'tools/list') => {
    if (!testToken.trim()) {
      notify('warning', 'Paste an access token to test the MCP connector.');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${testToken.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }),
      });
      const json = await res.json();
      setTestOutput(JSON.stringify(json, null, 2));
    } catch (err) {
      setTestOutput(String(err));
    } finally {
      setTesting(false);
    }
  };

  const copyText = (label: string, text: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      notify('success', `${label} copied.`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="MCP, API Tokens & Approvals"
        subtitle="Connect ChatGPT custom apps via secure scoped tokens. All write actions wait for Owner approval before modifying live business data."
        action={
          <>
            <Button variant="secondary" onClick={handleSyncSnapshot} disabled={syncingSnap}>
              <RefreshCw className={`w-4 h-4 ${syncingSnap ? 'animate-spin' : ''}`} />
              {syncingSnap ? 'Syncing...' : 'Sync Snapshot'}
            </Button>
            <Button variant="primary" onClick={() => setTokenModalOpen(true)}>
              <Plus className="w-4 h-4" />
              New Access Token
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatTile
          label="Pending Approvals"
          value={String(pendingCount)}
          meta="Changes awaiting Owner review"
          tone={pendingCount > 0 ? 'warn' : 'ok'}
          onClick={() => setTab('approvals')}
        />
        <StatTile
          label="Active Access Tokens"
          value={String(activeTokensCount)}
          meta={state?.envMasterConfigured ? 'Env master token also active' : 'SHA-256 hashed storage'}
          tone="accent"
          onClick={() => setTab('tokens')}
        />
        <StatTile
          label="Published Services"
          value={String((state?.services || []).filter((s) => s.active).length)}
          meta="Live on /customer storefront"
          onClick={() => setTab('services')}
        />
        <StatTile
          label="Snapshot Sync"
          value={state?.snapshotSyncedAt ? 'Synced' : 'Not Synced'}
          meta={state?.snapshotSyncedAt ? new Date(state.snapshotSyncedAt).toLocaleString() : 'Click Sync Snapshot'}
          tone={state?.snapshotSyncedAt ? 'ok' : 'warn'}
          onClick={handleSyncSnapshot}
        />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-[#14100D] border border-[#241D17] rounded-md p-1 overflow-x-auto w-fit max-w-full">
        {[
          { id: 'approvals' as TabId, label: `Approvals (${pendingCount})`, icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: 'tokens' as TabId, label: `Access Tokens (${activeTokensCount})`, icon: <KeyRound className="w-3.5 h-3.5" /> },
          { id: 'chatgpt' as TabId, label: 'ChatGPT / MCP Setup', icon: <PlugZap className="w-3.5 h-3.5" /> },
          { id: 'services' as TabId, label: 'Customer Page & Services', icon: <Briefcase className="w-3.5 h-3.5" /> },
          { id: 'audit' as TabId, label: 'Audit Log', icon: <History className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === t.id ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {loading && !state ? (
        <SectionCard>
          <p className="py-10 text-center text-sm text-[#8C8177]">Loading MCP &amp; Approvals console...</p>
        </SectionCard>
      ) : (
        <>
          {tab === 'approvals' && (
            <SectionCard
              title="Permission-Based Approval Queue"
              subtitle="Important changes proposed by ChatGPT, MCP clients, or external Admin API tokens stay paused here until approved."
            >
              {(state?.approvals || []).length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="w-5 h-5" />}
                  title="No approval requests yet"
                  description="When ChatGPT or any connected tool invokes a propose_* MCP tool (add product, service, customer, or update inquiry), it appears here for your review before anything changes."
                />
              ) : (
                <div className="divide-y divide-[#241D17]">
                  {(state?.approvals || []).map((item) => (
                    <div key={item.id} className="py-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-[#D99B58]">{item.approvalNo}</span>
                            <h3 className="text-sm font-semibold text-[#F5EFE8]">{item.title}</h3>
                          </div>
                          <p className="text-xs text-[#A69B90]">
                            {item.summary} · Source: {item.source.toUpperCase()} ({item.tokenName})
                          </p>
                          <p className="text-[11px] text-[#786D63]">
                            Requested {new Date(item.requestedAt).toLocaleString()}
                          </p>
                        </div>
                        <StatusText
                          label={item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                          tone={item.status === 'approved' ? 'ok' : item.status === 'rejected' ? 'danger' : 'warn'}
                        />
                      </div>

                      <pre className="bg-[#110E0C] border border-[#241D17] rounded-md p-3 text-[11px] font-mono text-[#C5B9AD] overflow-x-auto">
                        {JSON.stringify(item.payload, null, 2)}
                      </pre>

                      {item.status === 'pending' ? (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Input
                            value={decisionNotes[item.id] || ''}
                            onChange={(e) => setDecisionNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                            placeholder="Optional approval or rejection note..."
                            className="text-xs !min-h-[36px]"
                          />
                          <div className="flex gap-2 shrink-0">
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busyApprovalId === item.id}
                              onClick={() => void handleApprovalDecision(item, 'approve')}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve &amp; Apply
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busyApprovalId === item.id}
                              onClick={() => void handleApprovalDecision(item, 'reject')}
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#8C8177]">
                          Decided by <span className="text-[#C5B9AD]">{item.decidedBy}</span>
                          {item.decisionNote ? ` — "${item.decisionNote}"` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}

          {tab === 'tokens' && (
            <SectionCard
              title="Scoped API & MCP Access Tokens"
              subtitle="Only SHA-256 hashes are stored on the server. Revoke any token instantly if needed."
            >
              {(state?.tokens || []).length === 0 ? (
                <EmptyState
                  icon={<KeyRound className="w-5 h-5" />}
                  title="No access tokens created yet"
                  description="Generate a scoped Bearer token to authenticate ChatGPT custom apps, MCP connectors, or automation scripts against your Admin API."
                  actionLabel="Create Access Token"
                  onAction={() => setTokenModalOpen(true)}
                />
              ) : (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                        <th className="py-2.5 text-left font-medium">Token Name</th>
                        <th className="py-2.5 text-left font-medium">Prefix</th>
                        <th className="py-2.5 text-left font-medium">Scopes</th>
                        <th className="py-2.5 text-right font-medium">Calls</th>
                        <th className="py-2.5 text-left font-medium">Status</th>
                        <th className="py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E1814]">
                      {(state?.tokens || []).map((t) => (
                        <tr key={t.id}>
                          <td className="py-3 font-medium text-[#F5EFE8]">
                            {t.name}
                            <span className="block text-[11px] text-[#786D63]">
                              {t.lastUsedAt ? `Last used ${new Date(t.lastUsedAt).toLocaleString()}` : 'Never used'}
                            </span>
                          </td>
                          <td className="py-3 font-mono text-xs text-[#A69B90]">{t.tokenPrefix}</td>
                          <td className="py-3 text-xs text-[#C5B9AD] max-w-xs">
                            {t.scopes.join(', ')}
                          </td>
                          <td className="py-3 text-right font-mono tabular-nums text-[#C5B9AD]">{t.requestCount}</td>
                          <td className="py-3">
                            <StatusText
                              label={t.revoked ? 'Revoked' : 'Active'}
                              tone={t.revoked ? 'danger' : 'ok'}
                            />
                          </td>
                          <td className="py-3 text-right">
                            {!t.revoked && (
                              <Button variant="secondary" size="sm" onClick={() => void handleRevokeToken(t.id)}>
                                <Trash2 className="w-3.5 h-3.5" />
                                Revoke
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}

          {tab === 'chatgpt' && (
            <div className="grid lg:grid-cols-2 gap-5">
              <SectionCard
                title="ChatGPT Custom App / Connector (MCP)"
                subtitle="Use either MCP Streamable HTTP or OpenAPI Actions with your Bearer access token."
              >
                <div className="space-y-4 text-xs text-[#C5B9AD]">
                  <div className="space-y-1.5">
                    <p className="text-[#8C8177] font-medium">MCP Server Endpoint (POST JSON-RPC 2.0)</p>
                    <div className="flex gap-2">
                      <Input readOnly value={mcpUrl} className="font-mono text-xs" />
                      <Button variant="secondary" size="sm" onClick={() => copyText('MCP URL', mcpUrl)}>
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[#8C8177] font-medium">OpenAPI 3.1 Schema (Custom GPT Actions)</p>
                    <div className="flex gap-2">
                      <Input readOnly value={openApiUrl} className="font-mono text-xs" />
                      <Button variant="secondary" size="sm" onClick={() => copyText('OpenAPI URL', openApiUrl)}>
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-2 leading-relaxed text-[#A69B90]">
                    <p className="font-semibold text-[#F5EFE8]">How to connect in ChatGPT:</p>
                    <ol className="list-decimal list-inside space-y-1.5">
                      <li>Create a scoped token in the <strong>Access Tokens</strong> tab.</li>
                      <li>Click <strong>Sync Snapshot</strong> so read tools have live ERP data.</li>
                      <li>In ChatGPT Settings → Connectors / Custom Apps (Developer Mode), add the MCP URL above with Authentication = <strong>Bearer Token</strong>.</li>
                      <li>Or inside Custom GPT Builder → Actions, import the OpenAPI URL above with Bearer auth.</li>
                      <li>Every write request automatically lands inside <strong>Approvals</strong> for your explicit OK.</li>
                    </ol>
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title="Live MCP Tool Tester"
                subtitle="Verify token authentication and list permitted tools."
              >
                <div className="space-y-3">
                  <Field label="Bearer Access Token">
                    <Input
                      type="password"
                      value={testToken}
                      onChange={(e) => setTestToken(e.target.value)}
                      placeholder="nss_tok_..."
                      className="font-mono text-xs"
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" disabled={testing} onClick={() => void runMcpTest('initialize')}>
                      <Send className="w-3.5 h-3.5" />
                      Test initialize
                    </Button>
                    <Button variant="primary" size="sm" disabled={testing} onClick={() => void runMcpTest('tools/list')}>
                      <PlugZap className="w-3.5 h-3.5" />
                      List Allowed Tools
                    </Button>
                  </div>
                  {testOutput && (
                    <pre className="bg-[#110E0C] border border-[#241D17] rounded-md p-3 text-[11px] font-mono text-[#C5B9AD] max-h-72 overflow-auto">
                      {testOutput}
                    </pre>
                  )}
                </div>
              </SectionCard>
            </div>
          )}

          {tab === 'services' && (
            <div className="space-y-5">
              <SectionCard
                title="Separate Customer Website Profile"
                subtitle={`Publicly displayed at ${customerUrl} for visitors (zero admin data exposed).`}
                action={
                  <Button variant="primary" size="sm" onClick={handleSavePublicProfile} disabled={savingProfile}>
                    {savingProfile ? 'Saving...' : 'Save Public Profile'}
                  </Button>
                }
              >
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <Field label="Business Name">
                    <Input
                      value={profileForm.businessName}
                      onChange={(e) => setProfileForm((p) => ({ ...p, businessName: e.target.value }))}
                    />
                  </Field>
                  <Field label="Phone">
                    <Input
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="+91 98XXXXXXXX"
                    />
                  </Field>
                  <Field label="WhatsApp Number">
                    <Input
                      value={profileForm.whatsapp}
                      onChange={(e) => setProfileForm((p) => ({ ...p, whatsapp: e.target.value }))}
                      placeholder="9198XXXXXXXX"
                    />
                  </Field>
                  <Field label="Email">
                    <Input
                      value={profileForm.email}
                      onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                    />
                  </Field>
                  <Field label="Business Hours">
                    <Input
                      value={profileForm.hours}
                      onChange={(e) => setProfileForm((p) => ({ ...p, hours: e.target.value }))}
                    />
                  </Field>
                  <Field label="UPI ID (Optional)">
                    <Input
                      value={profileForm.upiId}
                      onChange={(e) => setProfileForm((p) => ({ ...p, upiId: e.target.value }))}
                      className="font-mono"
                    />
                  </Field>
                  <Field label="Tagline" className="sm:col-span-2 lg:col-span-3">
                    <Input
                      value={profileForm.tagline}
                      onChange={(e) => setProfileForm((p) => ({ ...p, tagline: e.target.value }))}
                    />
                  </Field>
                  <Field label="Address" className="sm:col-span-2 lg:col-span-3">
                    <Input
                      value={profileForm.address}
                      onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))}
                    />
                  </Field>
                  <Field label="About Your Business & Services" className="sm:col-span-2 lg:col-span-3">
                    <Textarea
                      value={profileForm.description}
                      onChange={(e) => setProfileForm((p) => ({ ...p, description: e.target.value }))}
                    />
                  </Field>
                </div>
              </SectionCard>

              <SectionCard
                title="Services Provided"
                subtitle="Published immediately on the standalone Customer Website for visitors to browse and book."
                action={
                  <Button variant="primary" size="sm" onClick={openNewService}>
                    <Plus className="w-3.5 h-3.5" />
                    Add Service
                  </Button>
                }
              >
                {(state?.services || []).length === 0 ? (
                  <EmptyState
                    icon={<Briefcase className="w-5 h-5" />}
                    title="No services published yet"
                    description="Add the personal business or showroom services you provide (e.g., consultation, installation, repair, custom fabrication, bulk supply) so customers can book them directly."
                    actionLabel="Add First Service"
                    onAction={openNewService}
                  />
                ) : (
                  <div className="divide-y divide-[#241D17]">
                    {(state?.services || []).map((s) => (
                      <div key={s.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-[#F5EFE8]">{s.name}</p>
                            <StatusText label={s.active ? 'Published' : 'Hidden'} tone={s.active ? 'ok' : 'neutral'} />
                          </div>
                          <p className="text-xs text-[#A69B90]">
                            {[s.category, s.priceLabel, s.turnaround].filter(Boolean).join(' · ')}
                          </p>
                          {s.description && <p className="text-xs text-[#786D63]">{s.description}</p>}
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <Button variant="secondary" size="sm" onClick={() => openEditService(s)}>
                            Edit
                          </Button>
                          <Button variant="secondary" size="sm" onClick={() => void handleDeleteService(s.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          )}

          {tab === 'audit' && (
            <SectionCard title="Security & Approval Audit Log" subtitle="Recent token, MCP, storefront, and approval events.">
              {(state?.auditLog || []).length === 0 ? (
                <p className="py-10 text-center text-sm text-[#8C8177]">No audit events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#241D17] text-xs">
                  {(state?.auditLog || []).map((ev) => (
                    <div key={ev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[#D99B58]">{ev.action}</span>
                        <span className="text-[#786D63]"> · {ev.actor}</span>
                        <p className="text-[#C5B9AD] mt-0.5">{ev.detail}</p>
                      </div>
                      <span className="font-mono text-[11px] text-[#786D63] shrink-0">
                        {new Date(ev.at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </>
      )}

      {/* Create Token Modal */}
      <Modal
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        title="Create Scoped Access Token"
        subtitle="Select the exact read and proposal permissions granted to this connector."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTokenModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreateToken} disabled={creatingToken}>
              {creatingToken ? 'Generating...' : 'Generate Token'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Connector Name" required>
              <Input value={tokenName} onChange={(e) => setTokenName(e.target.value)} placeholder="ChatGPT Connector" />
            </Field>
            <Field label="Expiry (Days, 0 = Never)">
              <Input type="number" min={0} max={365} value={tokenDays} onChange={(e) => setTokenDays(e.target.value)} />
            </Field>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#C5B9AD]">Permission Scopes</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {(Object.entries(SCOPE_LABELS) as Array<[McpScope, { label: string; kind: 'Read' | 'Approval Required' }]>).map(
                ([scope, meta]) => {
                  const checked = selectedScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer ${
                        checked ? 'bg-[#211B16] border-[#C88A4B]/60' : 'bg-[#110E0C] border-[#241D17]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleScope(scope)}
                        className="mt-0.5 accent-[#C88A4B]"
                      />
                      <span>
                        <span className="block text-[#F5EFE8] font-medium">{meta.label}</span>
                        <span className="text-[10px] text-[#8C8177] font-mono">
                          {scope} · {meta.kind}
                        </span>
                      </span>
                    </label>
                  );
                }
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* One-Time Token Reveal Modal */}
      <Modal
        open={Boolean(generatedRawToken)}
        onClose={() => setGeneratedRawToken(null)}
        title="Copy Your New Access Token"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setGeneratedRawToken(null)}>
            Done — I Saved It
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="bg-[#261B0D] border border-[#5C4118] rounded-md p-3 flex items-start gap-2 text-[#F3CA83]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              For security, only the SHA-256 hash is stored on the server. Copy this token now — it will never be shown again.
            </p>
          </div>
          <div className="flex gap-2">
            <Input readOnly value={generatedRawToken || ''} className="font-mono text-xs" />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => generatedRawToken && copyText('Access Token', generatedRawToken)}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy
            </Button>
          </div>
        </div>
      </Modal>

      {/* Service Modal */}
      <Modal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={editingService ? 'Edit Service' : 'Add Business Service'}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setServiceModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveService} disabled={!srvName.trim()}>
              Save Service
            </Button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Service Name" required className="sm:col-span-2">
            <Input value={srvName} onChange={(e) => setSrvName(e.target.value)} placeholder="e.g. Modular Kitchen Consultation & Installation" />
          </Field>
          <Field label="Category">
            <Input value={srvCategory} onChange={(e) => setSrvCategory(e.target.value)} placeholder="e.g. Installation" />
          </Field>
          <Field label="Price / Starting Rate">
            <Input value={srvPrice} onChange={(e) => setSrvPrice(e.target.value)} placeholder="e.g. ₹1,500 or Quote on request" />
          </Field>
          <Field label="Turnaround Time">
            <Input value={srvTurnaround} onChange={(e) => setSrvTurnaround(e.target.value)} placeholder="e.g. Within 48 hours" />
          </Field>
          <Field label="Visibility">
            <label className="flex items-center gap-2 text-xs text-[#C5B9AD] min-h-[40px] cursor-pointer">
              <input
                type="checkbox"
                checked={srvActive}
                onChange={(e) => setSrvActive(e.target.checked)}
                className="accent-[#C88A4B]"
              />
              Published on Customer Website
            </label>
          </Field>
          <Field label="Service Description" className="sm:col-span-2">
            <Textarea value={srvDesc} onChange={(e) => setSrvDesc(e.target.value)} placeholder="Explain what is included in this service..." />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
