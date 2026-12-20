import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CreditCard,
  QrCode,
  Link2,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Copy,
  RotateCcw,
  Search,
  MessageCircle,
  ExternalLink,
  AlertTriangle,
  KeyRound,
  MailCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import {
  showroomApi,
  type AdminPaymentsOverviewPayload,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentStatus,
} from '../../lib/apiClient';
import { formatINR } from '../../lib/gst';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  SectionCard,
  StatusText,
  Textarea,
} from '../ui/Primitives';

type TabId = 'transactions' | 'links' | 'setup';

const STATUS_META: Record<PaymentStatus, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'accent' }> = {
  created: { label: 'Awaiting Payment', tone: 'neutral' },
  pending_verification: { label: 'Pending Verification', tone: 'warn' },
  captured: { label: 'Verified & Paid', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'accent' },
};

function safeWhatsappShare(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function PaymentsView() {
  const { isOwner } = useAuth();
  const { notify } = useStore();

  const [tab, setTab] = useState<TabId>('transactions');
  const [data, setData] = useState<AdminPaymentsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Transactions filter
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Create payment link form
  const [linkAmount, setLinkAmount] = useState('');
  const [linkPurpose, setLinkPurpose] = useState('');
  const [linkInvoiceRef, setLinkInvoiceRef] = useState('');
  const [linkName, setLinkName] = useState('');
  const [linkEmail, setLinkEmail] = useState('');
  const [linkPhone, setLinkPhone] = useState('');
  const [linkMethod, setLinkMethod] = useState<PaymentMethod>('razorpay');
  const [creatingLink, setCreatingLink] = useState(false);
  const [createdLink, setCreatedLink] = useState<{ payment: PaymentRecord; payUrl: string } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Verify / Refund modals
  const [verifyTarget, setVerifyTarget] = useState<PaymentRecord | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Setup config form
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('Narayan Smart Showroom');
  const [gstNote, setGstNote] = useState('');
  const [allowManualUpi, setAllowManualUpi] = useState(true);
  const [autoEmailReceipt, setAutoEmailReceipt] = useState(true);
  const [bankEmailSyncEnabled, setBankEmailSyncEnabled] = useState(false);
  const [bankEmailAutoVerify, setBankEmailAutoVerify] = useState(false);
  const [trustedDomainsInput, setTrustedDomainsInput] = useState('');
  const [reconcilingImap, setReconcilingImap] = useState(false);
  const [reconcileResult, setReconcileResult] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<string>('');

  const webhookUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/api/payments/webhook/razorpay';
    return `${window.location.origin}/api/payments/webhook/razorpay`;
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await showroomApi.getAdminPaymentsOverview();
      setData(res);
      setUpiId(res.config.upiId || '');
      setPayeeName(res.config.payeeName || 'Narayan Smart Showroom');
      setGstNote(res.config.gstNote || '');
      setAllowManualUpi(res.config.allowManualUpi);
      setAutoEmailReceipt(res.config.autoEmailReceipt);
      setBankEmailSyncEnabled(Boolean(res.config.bankEmailSyncEnabled));
      setBankEmailAutoVerify(Boolean(res.config.bankEmailAutoVerify));
      setTrustedDomainsInput((res.config.trustedBankDomains || []).join(', '));
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const uri = createdLink?.payment.upiUri;
    if (!uri) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(uri, { width: 220, margin: 1, color: { dark: '#110E0C', light: '#FFFFFF' } })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [createdLink]);

  const filteredPayments = useMemo(() => {
    const rows = data?.payments || [];
    const q = search.trim().toLowerCase();
    return rows.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.receipt.toLowerCase().includes(q) ||
        p.purpose.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        p.customerEmail.toLowerCase().includes(q) ||
        (p.invoiceRef || '').toLowerCase().includes(q) ||
        (p.utrRef || '').toLowerCase().includes(q) ||
        (p.razorpayPaymentId || '').toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `${label} copied.`);
    } catch {
      notify('error', `Could not copy ${label}.`);
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(linkAmount);
    if (!Number.isFinite(amount) || amount < 1) {
      notify('error', 'Enter a valid amount (minimum ₹1).');
      return;
    }
    setCreatingLink(true);
    try {
      const res = await showroomApi.createPaymentLink({
        amountINR: amount,
        purpose: linkPurpose.trim() || 'Showroom Order Payment',
        invoiceRef: linkInvoiceRef.trim(),
        customerName: linkName.trim(),
        customerEmail: linkEmail.trim(),
        customerPhone: linkPhone.trim(),
        method: linkMethod,
      });
      setCreatedLink(res);
      setLinkAmount('');
      setLinkPurpose('');
      setLinkInvoiceRef('');
      notify('success', `Payment link ${res.payment.receipt} created.`);
      await loadOverview();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setCreatingLink(false);
    }
  };

  const handleVerifyDecision = async (decision: 'captured' | 'rejected') => {
    if (!verifyTarget) return;
    setVerifyBusy(true);
    try {
      await showroomApi.verifyManualPayment(verifyTarget.id, decision, verifyNote.trim());
      notify(
        'success',
        decision === 'captured'
          ? `Payment ${verifyTarget.receipt} marked verified & paid.`
          : `Payment ${verifyTarget.receipt} rejected.`
      );
      setVerifyTarget(null);
      setVerifyNote('');
      await loadOverview();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefund = async () => {
    if (!refundTarget) return;
    setRefundBusy(true);
    try {
      const amt = refundAmount.trim() ? Number(refundAmount) : undefined;
      await showroomApi.refundPayment(refundTarget.id, amt, refundNote.trim());
      notify('success', `Refund processed for ${refundTarget.receipt}.`);
      setRefundTarget(null);
      setRefundAmount('');
      setRefundNote('');
      await loadOverview();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setRefundBusy(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const parsedDomains = trustedDomainsInput
        .split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      await showroomApi.savePaymentConfig({
        upiId: upiId.trim(),
        payeeName: payeeName.trim(),
        gstNote: gstNote.trim(),
        allowManualUpi,
        autoEmailReceipt,
        bankEmailSyncEnabled,
        bankEmailAutoVerify,
        trustedBankDomains: parsedDomains,
      });
      notify('success', 'Payment gateway settings saved.');
      await loadOverview();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReconcileImap = async () => {
    setReconcilingImap(true);
    setReconcileResult('');
    try {
      const res = await showroomApi.reconcilePaymentsWithImap();
      const summaryMsg = `Scanned ${res.scannedEmails} emails · ${res.autoVerifiedCount} auto-verified · ${res.suggestedCount} suggested matches.`;
      setReconcileResult(summaryMsg);
      notify('success', summaryMsg);
      await loadOverview();
    } catch (err) {
      const msg = (err as Error).message;
      setReconcileResult(`Error: ${msg}`);
      notify('error', msg);
    } finally {
      setReconcilingImap(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult('');
    try {
      const res = await showroomApi.testRazorpayConnection();
      setTestResult(`Connected successfully (${res.mode.toUpperCase()} mode · ${res.keyPreview})`);
      notify('success', `Razorpay ${res.mode.toUpperCase()} connection verified.`);
    } catch (err) {
      setTestResult(`Error: ${(err as Error).message}`);
      notify('error', (err as Error).message);
    } finally {
      setTestingConn(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold text-[#F5EFE8]">Payment Gateway</h1>
          <p className="text-sm text-[#A69B90]">
            Accept Razorpay (UPI, Cards, NetBanking) and direct UPI QR payments with server-side verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleReconcileImap}
              disabled={reconcilingImap}
              title="Scan IMAP inbox for matching bank credit alert emails"
            >
              <MailCheck className={`w-3.5 h-3.5 text-[#D99B58] ${reconcilingImap ? 'animate-pulse' : ''}`} />
              {reconcilingImap ? 'Checking Emails...' : 'Auto-Check Bank Emails'}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={loadOverview} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => setTab('links')}>
            <Link2 className="w-3.5 h-3.5" />
            New Payment Link
          </Button>
        </div>
      </div>

      {reconcileResult && (
        <div
          className={`p-3.5 rounded-md border text-xs flex items-center justify-between gap-2 ${
            reconcileResult.startsWith('Error')
              ? 'border-[#5A2626] bg-[#241212] text-[#E66B6B]'
              : 'border-[#26543E] bg-[#11241B] text-[#48C288]'
          }`}
        >
          <span>{reconcileResult}</span>
          <button
            type="button"
            onClick={() => setReconcileResult('')}
            className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <div className="p-4 rounded-md border border-[#5A2626] bg-[#241212] text-xs text-[#E66B6B] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#8C8177]">Verified Revenue</p>
          <p className="text-xl font-mono font-semibold text-[#48C288] tabular-nums">
            {formatINR(data?.summary.capturedTotalINR || 0)}
          </p>
          <p className="text-[11px] text-[#786D63] font-mono">
            Today: {formatINR(data?.summary.capturedTodayINR || 0)}
          </p>
        </div>
        <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#8C8177]">Pending Verification</p>
          <p className="text-xl font-mono font-semibold text-[#E5A33E] tabular-nums">
            {data?.summary.pendingCount || 0}
          </p>
          <p className="text-[11px] text-[#786D63]">UPI UTR awaiting check</p>
        </div>
        <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#8C8177]">Total Requests</p>
          <p className="text-xl font-mono font-semibold text-[#F5EFE8] tabular-nums">
            {data?.summary.totalCount || 0}
          </p>
          <p className="text-[11px] text-[#786D63] font-mono">
            Refunded: {formatINR(data?.summary.refundedTotalINR || 0)}
          </p>
        </div>
        <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#8C8177]">Gateway Status</p>
          <p className="text-sm font-semibold text-[#F5EFE8] flex items-center gap-1.5 pt-1">
            {data?.envStatus.razorpayConfigured ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-[#48C288]" />
                Razorpay ({data.envStatus.razorpayMode.toUpperCase()})
              </>
            ) : data?.effectiveUpiId ? (
              <>
                <QrCode className="w-4 h-4 text-[#D99B58]" />
                UPI QR Active
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-[#E5A33E]" />
                Setup Required
              </>
            )}
          </p>
          <p className="text-[11px] text-[#786D63] truncate">
            {data?.effectiveUpiId ? `UPI: ${data.effectiveUpiId}` : 'Add Razorpay keys or UPI ID'}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#241D17] overflow-x-auto">
        {[
          { id: 'transactions' as TabId, label: 'Transactions & Verification', icon: <CreditCard className="w-3.5 h-3.5" /> },
          { id: 'links' as TabId, label: 'Create Payment Link', icon: <Link2 className="w-3.5 h-3.5" /> },
          ...(isOwner ? [{ id: 'setup' as TabId, label: 'Gateway Setup & Security', icon: <ShieldCheck className="w-3.5 h-3.5" /> }] : []),
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
              tab === item.id
                ? 'border-[#D99B58] text-[#F5EFE8]'
                : 'border-transparent text-[#8C8177] hover:text-[#F5EFE8]'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: TRANSACTIONS */}
      {tab === 'transactions' && (
        <SectionCard
          title="Payment Ledger"
          subtitle="Every online checkout, payment link, and UPI UTR submission verified strictly on the server."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6E6359] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Receipt, customer, UTR..."
                  className="pl-8 h-9 text-xs w-48"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-md border border-[#322820] bg-[#110E0C] px-2.5 text-xs text-[#F5EFE8]"
              >
                <option value="all">All statuses</option>
                <option value="pending_verification">Pending Verification</option>
                <option value="captured">Verified &amp; Paid</option>
                <option value="created">Awaiting Payment</option>
                <option value="refunded">Refunded</option>
                <option value="rejected">Rejected / Failed</option>
              </select>
            </div>
          }
        >
          {filteredPayments.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-6 h-6" />}
              title="No payments yet"
              description="Create a payment link or wait for customers to pay from the Customer Website."
              actionLabel="Create Payment Link"
              onAction={() => setTab('links')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#241D17] text-[#8C8177]">
                  <tr>
                    <th className="py-2.5 pr-3 font-medium">Receipt</th>
                    <th className="py-2.5 px-3 font-medium">Customer / Purpose</th>
                    <th className="py-2.5 px-3 font-medium">Method &amp; Ref</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#201914]">
                  {filteredPayments.map((p) => {
                    const meta = STATUS_META[p.status];
                    const payUrl = `${window.location.origin}/?portal=customer&pay=${encodeURIComponent(p.receipt)}`;
                    return (
                      <tr key={p.id} className="hover:bg-[#1B1612]/60">
                        <td className="py-3 pr-3 align-top">
                          <p className="font-mono font-medium text-[#F5EFE8]">{p.receipt}</p>
                          <p className="text-[11px] text-[#786D63]">
                            {new Date(p.createdAt).toLocaleDateString('en-IN')}
                          </p>
                        </td>
                        <td className="py-3 px-3 align-top max-w-[240px]">
                          <p className="text-[#F5EFE8] font-medium truncate">{p.customerName || 'Walk-in / Link'}</p>
                          <p className="text-[11px] text-[#8C8177] truncate">
                            {p.purpose}
                            {p.invoiceRef ? ` · ${p.invoiceRef}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 align-top">
                          <p className="text-[#C5B9AD]">
                            {p.method === 'razorpay' ? 'Razorpay' : 'Direct UPI QR'}
                          </p>
                          <p className="font-mono text-[11px] text-[#786D63]">
                            {p.razorpayPaymentId || p.utrRef || p.razorpayOrderId || '—'}
                          </p>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono text-[#F5EFE8] tabular-nums">
                          {formatINR(p.amountINR)}
                        </td>
                        <td className="py-3 px-3 align-top space-y-1">
                          <StatusText tone={meta.tone} label={meta.label} />
                          {p.bankEmailMatch && p.status === 'pending_verification' && (
                            <p className="text-[10px] text-[#48C288] flex items-center gap-1">
                              <MailCheck className="w-3 h-3" />
                              Matched: {p.bankEmailMatch.domain}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pl-3 align-top text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(payUrl, 'Payment link')}
                            title="Copy customer payment link"
                            className="p-1.5 rounded border border-[#322820] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {isOwner && p.status === 'pending_verification' && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setVerifyTarget(p);
                                setVerifyNote('');
                              }}
                            >
                              Verify UTR
                            </Button>
                          )}
                          {isOwner && p.status === 'captured' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setRefundTarget(p);
                                setRefundAmount(String(p.amountINR));
                                setRefundNote('');
                              }}
                            >
                              <RotateCcw className="w-3 h-3" />
                              Refund
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 2: CREATE PAYMENT LINK */}
      {tab === 'links' && (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7">
            <SectionCard
              title="Generate Customer Payment Link"
              subtitle="Create an invoice-linked checkout URL with scannable UPI QR and optional Razorpay order."
            >
              <form onSubmit={handleCreateLink} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Amount (INR ₹)" required>
                    <Input
                      type="number"
                      min="1"
                      max="5000000"
                      step="0.01"
                      required
                      value={linkAmount}
                      onChange={(e) => setLinkAmount(e.target.value)}
                      placeholder="e.g. 12500"
                    />
                  </Field>
                  <Field label="Invoice / Ref No.">
                    <Input
                      value={linkInvoiceRef}
                      onChange={(e) => setLinkInvoiceRef(e.target.value)}
                      placeholder="e.g. INV-0042"
                    />
                  </Field>
                </div>

                <Field label="Payment Purpose" required>
                  <Input
                    required
                    value={linkPurpose}
                    onChange={(e) => setLinkPurpose(e.target.value)}
                    placeholder="e.g. Smart TV Installation Advance"
                  />
                </Field>

                <div className="grid sm:grid-cols-3 gap-4">
                  <Field label="Customer Name">
                    <Input
                      value={linkName}
                      onChange={(e) => setLinkName(e.target.value)}
                      placeholder="Full name"
                    />
                  </Field>
                  <Field label="Customer Phone">
                    <Input
                      value={linkPhone}
                      onChange={(e) => setLinkPhone(e.target.value)}
                      placeholder="9876543210"
                    />
                  </Field>
                  <Field label="Customer Email">
                    <Input
                      type="email"
                      value={linkEmail}
                      onChange={(e) => setLinkEmail(e.target.value)}
                      placeholder="for receipt"
                    />
                  </Field>
                </div>

                <Field label="Preferred Checkout Method">
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLinkMethod('razorpay')}
                      className={`p-3 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                        linkMethod === 'razorpay'
                          ? 'border-[#D99B58] bg-[#241C16] text-[#F5EFE8]'
                          : 'border-[#2E251E] bg-[#110E0C] text-[#A69B90]'
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-[#D99B58]" />
                        Razorpay Instant
                      </p>
                      <p className="text-[11px] text-[#786D63] mt-1">
                        {data?.envStatus.razorpayConfigured
                          ? 'UPI, Cards, NetBanking auto-verified'
                          : 'Requires Razorpay keys in secrets'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkMethod('upi_manual')}
                      className={`p-3 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                        linkMethod === 'upi_manual'
                          ? 'border-[#D99B58] bg-[#241C16] text-[#F5EFE8]'
                          : 'border-[#2E251E] bg-[#110E0C] text-[#A69B90]'
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        <QrCode className="w-3.5 h-3.5 text-[#D99B58]" />
                        Direct UPI QR
                      </p>
                      <p className="text-[11px] text-[#786D63] mt-1">
                        {data?.effectiveUpiId
                          ? `GPay/PhonePe → ${data.effectiveUpiId}`
                          : 'Set UPI ID in Setup tab first'}
                      </p>
                    </button>
                  </div>
                </Field>

                <Button type="submit" variant="primary" disabled={creatingLink}>
                  <Link2 className="w-4 h-4" />
                  {creatingLink ? 'Generating...' : 'Generate Secure Payment Link'}
                </Button>
              </form>
            </SectionCard>
          </div>

          <div className="lg:col-span-5">
            <SectionCard title="Shareable Link & QR Preview">
              {!createdLink ? (
                <p className="text-xs text-[#8C8177] py-8 text-center">
                  Generate a payment link on the left to preview the scannable UPI QR code and customer checkout URL.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-md border border-[#2E251E] bg-[#110E0C] text-center space-y-2">
                    <p className="text-[11px] font-mono text-[#8C8177]">{createdLink.payment.receipt}</p>
                    <p className="text-2xl font-mono font-semibold text-[#D99B58] tabular-nums">
                      {formatINR(createdLink.payment.amountINR)}
                    </p>
                    <p className="text-xs text-[#C5B9AD]">{createdLink.payment.purpose}</p>
                  </div>

                  {qrDataUrl && (
                    <div className="flex flex-col items-center gap-2">
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR for ${createdLink.payment.receipt}`}
                        className="w-48 h-48 rounded-lg bg-white p-2 border border-[#3A2E24]"
                      />
                      <p className="text-[11px] text-[#8C8177]">
                        Scan with any UPI app (GPay, PhonePe, Paytm, BHIM)
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-[11px] text-[#8C8177]">Customer Checkout Link</p>
                    <div className="flex gap-2">
                      <Input readOnly value={createdLink.payUrl} className="text-xs font-mono" />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => copyText(createdLink.payUrl, 'Checkout link')}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={safeWhatsappShare(
                        createdLink.payment.customerPhone,
                        `Hello ${createdLink.payment.customerName || 'Customer'}, please complete payment of ${formatINR(createdLink.payment.amountINR)} (${createdLink.payment.purpose}) securely here: ${createdLink.payUrl}`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#2E3C2F] bg-[#141F16] hover:bg-[#1C2C1F] text-xs font-medium text-[#5ED18F]"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Send on WhatsApp
                    </a>
                    <a
                      href={createdLink.payUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#322820] bg-[#181411] hover:bg-[#221B16] text-xs font-medium text-[#F5EFE8]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </a>
                  </div>
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* TAB 3: SETUP & SECURITY (OWNER ONLY) */}
      {tab === 'setup' && isOwner && (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 space-y-5">
            <SectionCard
              title="Razorpay Credentials (Server Secrets)"
              subtitle="Keys are read strictly from server environment secrets — never stored in the browser."
            >
              <div className="space-y-4 text-xs">
                <div className="divide-y divide-[#241D17] border border-[#2A211B] rounded-md bg-[#110E0C]">
                  {[
                    { key: 'RAZORPAY_KEY_ID', ok: Boolean(data?.envStatus.keyIdPreview), note: data?.envStatus.keyIdPreview || 'Missing' },
                    { key: 'RAZORPAY_KEY_SECRET', ok: Boolean(data?.envStatus.razorpayConfigured), note: data?.envStatus.razorpayConfigured ? 'Configured (hidden)' : 'Missing' },
                    { key: 'RAZORPAY_WEBHOOK_SECRET', ok: Boolean(data?.envStatus.webhookConfigured), note: data?.envStatus.webhookConfigured ? 'Configured (hidden)' : 'Missing' },
                  ].map((row) => (
                    <div key={row.key} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[#C5B9AD] flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-[#786D63]" />
                        {row.key}
                      </span>
                      <StatusText tone={row.ok ? 'ok' : 'warn'} label={row.note} />
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <p className="text-[#8C8177]">Razorpay Webhook URL (enable payment.captured, payment.failed, refund.processed)</p>
                  <div className="flex gap-2">
                    <Input readOnly value={webhookUrl} className="font-mono text-xs" />
                    <Button variant="secondary" size="sm" onClick={() => copyText(webhookUrl, 'Webhook URL')}>
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleTestConnection}
                    disabled={testingConn || !data?.envStatus.razorpayConfigured}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                    {testingConn ? 'Testing...' : 'Test Razorpay Connection'}
                  </Button>
                  {testResult && (
                    <span className={testResult.startsWith('Error') ? 'text-[#E66B6B]' : 'text-[#48C288]'}>
                      {testResult}
                    </span>
                  )}
                </div>
              </div>
            </SectionCard>
          </div>

          <div className="lg:col-span-6">
            <SectionCard
              title="Direct UPI QR & Receipt Settings"
              subtitle="Accept zero-fee UPI payments directly to your showroom bank account with Owner UTR verification."
            >
              <form onSubmit={handleSaveConfig} className="space-y-4">
                <Field label="Showroom UPI ID (VPA)" hint="Used to generate scannable QR codes & GPay/PhonePe links.">
                  <Input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. narayanshowroom@okaxis"
                  />
                </Field>
                <Field label="Payee / Business Display Name">
                  <Input
                    value={payeeName}
                    onChange={(e) => setPayeeName(e.target.value)}
                    placeholder="Narayan Smart Showroom"
                  />
                </Field>
                <Field label="Checkout GST Note">
                  <Textarea
                    rows={2}
                    value={gstNote}
                    onChange={(e) => setGstNote(e.target.value)}
                    placeholder="All payments are accounted against GST Tax Invoices."
                  />
                </Field>
                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowManualUpi}
                      onChange={(e) => setAllowManualUpi(e.target.checked)}
                      className="accent-[#D99B58]"
                    />
                    <span className="text-[#E8DDD1]">Allow customers to pay via Direct UPI QR &amp; submit UTR</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoEmailReceipt}
                      onChange={(e) => setAutoEmailReceipt(e.target.checked)}
                      className="accent-[#D99B58]"
                    />
                    <span className="text-[#E8DDD1]">Automatically email payment receipts when SMTP is configured</span>
                  </label>
                </div>

                <div className="pt-4 border-t border-[#241D17] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#F5EFE8] flex items-center gap-1.5">
                      <MailCheck className="w-3.5 h-3.5 text-[#D99B58]" />
                      Bank Credit Email Auto-Match (IMAP)
                    </p>
                    <StatusText
                      tone={data?.imapStatus?.configured ? 'ok' : 'warn'}
                      label={data?.imapStatus?.configured ? 'IMAP Ready' : 'IMAP Not Set'}
                    />
                  </div>
                  <p className="text-[11px] text-[#8C8177] leading-relaxed">
                    Matches pending UPI UTR submissions against official bank credit alerts using exact sender domain, UTR reference, credit wording, exact amount, and timestamp.
                  </p>
                  <Field
                    label="Trusted Bank Sender Domains"
                    hint="Comma-separated allowlist, e.g. hdfcbank.net, icicibank.com, sbi.co.in, axisbank.com, kotak.com"
                  >
                    <Input
                      value={trustedDomainsInput}
                      onChange={(e) => setTrustedDomainsInput(e.target.value)}
                      placeholder="hdfcbank.net, icicibank.com, sbi.co.in"
                    />
                  </Field>
                  <div className="space-y-2 text-xs">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bankEmailSyncEnabled}
                        onChange={(e) => setBankEmailSyncEnabled(e.target.checked)}
                        className="accent-[#D99B58]"
                      />
                      <span className="text-[#E8DDD1]">Enable IMAP bank credit email reconciliation</span>
                    </label>
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bankEmailAutoVerify}
                        onChange={(e) => setBankEmailAutoVerify(e.target.checked)}
                        disabled={!trustedDomainsInput.trim()}
                        className="accent-[#D99B58]"
                      />
                      <span className="text-[#E8DDD1]">
                        Auto-verify &amp; capture exact 5-point bank email matches (off = suggest for 1-click confirm)
                      </span>
                    </label>
                  </div>
                </div>

                <Button type="submit" variant="primary" disabled={savingConfig}>
                  {savingConfig ? 'Saving...' : 'Save Payment Settings'}
                </Button>
              </form>
            </SectionCard>
          </div>
        </div>
      )}

      {/* VERIFY MANUAL UPI MODAL */}
      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Verify UPI Transaction"
        subtitle="Confirm that funds arrived in your bank/UPI app before approving."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVerifyTarget(null)} disabled={verifyBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => handleVerifyDecision('rejected')} disabled={verifyBusy}>
              <XCircle className="w-4 h-4" />
              Reject
            </Button>
            <Button variant="primary" onClick={() => handleVerifyDecision('captured')} disabled={verifyBusy}>
              <CheckCircle2 className="w-4 h-4" />
              Confirm Received
            </Button>
          </>
        }
      >
        {verifyTarget && (
          <div className="space-y-4 text-xs">
            <div className="divide-y divide-[#241D17] border border-[#2A211B] rounded-md bg-[#110E0C]">
              <div className="flex justify-between px-3.5 py-2.5">
                <span className="text-[#8C8177]">Receipt</span>
                <span className="font-mono text-[#F5EFE8]">{verifyTarget.receipt}</span>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <span className="text-[#8C8177]">Amount</span>
                <span className="font-mono font-semibold text-[#D99B58]">{formatINR(verifyTarget.amountINR)}</span>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <span className="text-[#8C8177]">Submitted UTR</span>
                <span className="font-mono text-[#F5EFE8]">{verifyTarget.utrRef || '—'}</span>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <span className="text-[#8C8177]">Customer</span>
                <span className="text-[#F5EFE8]">{verifyTarget.customerName || 'Customer'}</span>
              </div>
            </div>
            {verifyTarget.bankEmailMatch && (
              <div className="p-3 rounded-md border border-[#26543E] bg-[#11241B] space-y-1 text-[11px]">
                <p className="font-semibold text-[#48C288] flex items-center gap-1.5">
                  <MailCheck className="w-3.5 h-3.5" />
                  Bank Email Match Found
                </p>
                <p className="text-[#C5B9AD] truncate">From: {verifyTarget.bankEmailMatch.from}</p>
                <p className="text-[#C5B9AD] truncate">Subject: {verifyTarget.bankEmailMatch.subject}</p>
                <p className="text-[#8C8177]">
                  {formatINR(verifyTarget.bankEmailMatch.matchedAmountINR)} ·{' '}
                  {new Date(verifyTarget.bankEmailMatch.date).toLocaleString('en-IN')}
                </p>
              </div>
            )}
            <Field label="Verification Note">
              <Input
                value={verifyNote}
                onChange={(e) => setVerifyNote(e.target.value)}
                placeholder="e.g. Matched in HDFC statement"
              />
            </Field>
          </div>
        )}
      </Modal>

      {/* REFUND MODAL */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title="Issue Payment Refund"
        subtitle={
          refundTarget?.method === 'razorpay'
            ? 'Calls the live Razorpay Refund API directly from the server.'
            : 'Marks this direct UPI payment as refunded for accounting records.'
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefundTarget(null)} disabled={refundBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleRefund} disabled={refundBusy}>
              <RotateCcw className="w-4 h-4" />
              {refundBusy ? 'Refunding...' : 'Process Refund'}
            </Button>
          </>
        }
      >
        {refundTarget && (
          <div className="space-y-4 text-xs">
            <Field label={`Refund Amount (max ${formatINR(refundTarget.amountINR)})`}>
              <Input
                type="number"
                min="1"
                max={refundTarget.amountINR}
                step="0.01"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
            </Field>
            <Field label="Reason">
              <Input
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder="e.g. Order cancelled by customer"
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
