import { useMemo, useState } from 'react';
import {
  Users,
  Plus,
  Search,
  Pencil,
  Trash2,
  Download,
  IndianRupee,
  Printer,
  Phone,
  Mail,
  MapPin,
  Eye,
  X,
  Inbox,
  UserPlus,
  RefreshCw,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { showroomApi } from '../../lib/apiClient';
import type { AppRoute, Customer, CustomerInquiry, InquiryStatus, Invoice } from '../../types/erp';
import { GSTIN_REGEX, INDIAN_STATES, exportToCSV, formatINR, getStateName, round2, todayISO } from '../../lib/gst';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SectionCard,
  Select,
  StatTile,
  StatusText,
  Textarea,
} from '../ui/Primitives';
import { fromInvoice, PrintDocumentModal } from '../print/PrintDocument';

type TopTab = 'directory' | 'inquiries';
type FilterMode = 'all' | 'dues' | 'b2b' | 'overlimit';
type DetailTab = 'invoices' | 'quotations' | 'ledger' | 'workorders';

export function CustomersView({ onNavigate }: { onNavigate?: (route: AppRoute) => void }) {
  const {
    settings,
    customers,
    invoices,
    quotations,
    ledgerEntries,
    workOrders,
    inquiries,
    isOnline,
    saveCustomer,
    deleteCustomer,
    addLedgerEntry,
    updateInquiryStatus,
    deleteInquiry,
    notify,
  } = useStore();
  const { isOwner } = useAuth();

  const [topTab, setTopTab] = useState<TopTab>('directory');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [inquiryNotes, setInquiryNotes] = useState<Record<string, string>>({});
  const [syncingInquiries, setSyncingInquiries] = useState(false);
  const [apiInquiries, setApiInquiries] = useState<CustomerInquiry[] | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState(settings.stateCode || '27');
  const [gstin, setGstin] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Customer 360 detail panel
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('invoices');
  const [printingInvoice, setPrintingInvoice] = useState<Invoice | null>(null);

  // Record payment modal
  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'card' | 'bank'>('upi');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Per-customer sales metrics map
  const customerStats = useMemo(() => {
    const map = new Map<string, { orderCount: number; lifetimeValue: number; lastDate: string }>();
    for (const inv of invoices) {
      if (inv.status === 'cancelled' || !inv.customerId) continue;
      const prev = map.get(inv.customerId) || { orderCount: 0, lifetimeValue: 0, lastDate: '' };
      map.set(inv.customerId, {
        orderCount: prev.orderCount + 1,
        lifetimeValue: round2(prev.lifetimeValue + (inv.grandTotal || 0)),
        lastDate: inv.invoiceDate > prev.lastDate ? inv.invoiceDate : prev.lastDate,
      });
    }
    return map;
  }, [invoices]);

  // Top KPI totals
  const kpis = useMemo(() => {
    const totalReceivables = round2(customers.reduce((s, c) => s + Math.max(0, c.balanceDue || 0), 0));
    const withDues = customers.filter((c) => (c.balanceDue || 0) > 0).length;
    const b2bCount = customers.filter((c) => Boolean(c.gstin && c.gstin.trim())).length;
    const overLimitCount = customers.filter((c) => c.creditLimit > 0 && c.balanceDue > c.creditLimit).length;
    return { total: customers.length, totalReceivables, withDues, b2bCount, overLimitCount };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (filterMode === 'dues') return (c.balanceDue || 0) > 0;
        if (filterMode === 'b2b') return Boolean(c.gstin && c.gstin.trim());
        if (filterMode === 'overlimit') return c.creditLimit > 0 && c.balanceDue > c.creditLimit;
        return true;
      })
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q) ||
          (c.gstin || '').toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, search, filterMode]);

  // Linked history for selected customer
  const detailData = useMemo(() => {
    if (!selectedCustomer) return { inv: [], qtn: [], led: [], wo: [] };
    const id = selectedCustomer.id;
    return {
      inv: invoices
        .filter((i) => i.customerId === id)
        .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || '')),
      qtn: quotations
        .filter((q) => q.customerId === id)
        .sort((a, b) => (b.quotationDate || '').localeCompare(a.quotationDate || '')),
      led: ledgerEntries
        .filter((l) => l.partyType === 'customer' && l.partyId === id)
        .sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || '')),
      wo: workOrders.filter((w) => w.customerId === id),
    };
  }, [selectedCustomer, invoices, quotations, ledgerEntries, workOrders]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setCity('');
    setStateCode(settings.stateCode || '27');
    setGstin('');
    setCreditLimit('0');
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email || '');
    setAddress(c.address || '');
    setCity(c.city || '');
    setStateCode(c.stateCode || settings.stateCode || '27');
    setGstin(c.gstin || '');
    setCreditLimit(String(c.creditLimit || 0));
    setNotes(c.notes || '');
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      setFormError('Invalid GSTIN format. Expected 15 characters (e.g. 27ABCDE1234F1Z5).');
      return;
    }
    setFormError('');
    await saveCustomer(
      {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        state: getStateName(stateCode),
        stateCode,
        gstin: cleanGstin,
        creditLimit: Math.max(0, Number(creditLimit) || 0),
        balanceDue: editing?.balanceDue ?? 0,
        notes: notes.trim(),
      },
      editing?.id
    );
    setModalOpen(false);
  };

  const openPaymentModal = (c: Customer) => {
    setPayCustomer(c);
    setPayAmount(c.balanceDue > 0 ? String(c.balanceDue) : '');
    setPayMode('upi');
    setPayRef('');
    setPayNote('');
  };

  const handleRecordPayment = async () => {
    if (!payCustomer) return;
    const amt = round2(Number(payAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('warning', 'Enter a valid payment amount greater than zero.');
      return;
    }
    await addLedgerEntry({
      entryDate: todayISO(),
      type: 'receipt',
      category: 'Customer Receipt',
      partyType: 'customer',
      partyId: payCustomer.id,
      partyName: payCustomer.name,
      paymentMode: payMode,
      amount: amt,
      referenceNo: payRef.trim(),
      note: payNote.trim() || `Account payment from ${payCustomer.name}`,
    });
    setPayCustomer(null);
  };

  const handleExport = () => {
    exportToCSV(
      'customers-directory',
      ['Name', 'Phone', 'Email', 'City', 'State', 'State Code', 'GSTIN', 'Credit Limit', 'Balance Due', 'Orders', 'Lifetime Value'],
      filtered.map((c) => {
        const st = customerStats.get(c.id);
        return [
          c.name,
          c.phone,
          c.email || '',
          c.city || '',
          c.state || '',
          c.stateCode,
          c.gstin || '',
          c.creditLimit,
          c.balanceDue,
          st?.orderCount || 0,
          st?.lifetimeValue || 0,
        ];
      })
    );
  };

  const portalInquiries = useMemo(() => {
    const source = apiInquiries ?? inquiries;
    return [...source].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [apiInquiries, inquiries]);

  const newInquiriesCount = useMemo(
    () => portalInquiries.filter((i) => i.status === 'new').length,
    [portalInquiries]
  );

  const refreshInquiriesViaApi = async () => {
    if (!isOnline) {
      notify('warning', 'Offline mode active. Showing locally cached inquiries.');
      return;
    }
    setSyncingInquiries(true);
    try {
      const res = await showroomApi.getInquiries();
      setApiInquiries(res.items);
      notify('success', `Synced ${res.count} portal inquiries via API.`);
    } catch (err) {
      notify('warning', err instanceof Error ? err.message : 'Unable to refresh inquiries from API.');
    } finally {
      setSyncingInquiries(false);
    }
  };

  const handleInquiryUpdate = async (inq: CustomerInquiry, nextStatus: InquiryStatus) => {
    const note = inquiryNotes[inq.id] !== undefined ? inquiryNotes[inq.id] : inq.adminNote;
    if (isOnline) {
      try {
        await showroomApi.updateInquiryStatus(inq.id, nextStatus, note);
        setApiInquiries((prev) =>
          prev ? prev.map((x) => (x.id === inq.id ? { ...x, status: nextStatus, adminNote: note } : x)) : null
        );
        notify('success', `Inquiry ${inq.inquiryNo} updated to ${nextStatus}.`);
        return;
      } catch {
        // Fallback to Firestore client SDK
      }
    }
    await updateInquiryStatus(inq.id, nextStatus, note);
  };

  const handleConvertInquiryToCustomer = async (inq: CustomerInquiry) => {
    if (isOnline) {
      try {
        await showroomApi.convertInquiryToCustomer(inq.id);
        notify('success', `${inq.customerName} added to CRM customers via API.`);
        await refreshInquiriesViaApi();
        return;
      } catch {
        // Fallback to StoreContext
      }
    }
    await saveCustomer({
      name: inq.customerName,
      phone: inq.phone,
      email: inq.customerEmail,
      address: '',
      city: '',
      state: getStateName(settings.stateCode || '27'),
      stateCode: settings.stateCode || '27',
      gstin: '',
      creditLimit: 0,
      balanceDue: 0,
      notes: `Added from inquiry ${inq.inquiryNo}: ${inq.subject}`,
    });
    await updateInquiryStatus(inq.id, 'contacted', inq.adminNote || 'Added to CRM customers');
  };

  const handleDeleteInquiry = async (inq: CustomerInquiry) => {
    if (isOnline) {
      try {
        await showroomApi.deleteInquiry(inq.id);
        setApiInquiries((prev) => (prev ? prev.filter((x) => x.id !== inq.id) : null));
        notify('success', `Inquiry ${inq.inquiryNo} deleted.`);
        return;
      } catch {
        // Fallback
      }
    }
    await deleteInquiry(inq.id);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers (CRM)"
        subtitle="Manage retail and B2B accounts, GSTINs, payment receipts, and live inquiries from the Customer Portal."
        action={
          <>
            {topTab === 'inquiries' ? (
              <Button variant="secondary" onClick={refreshInquiriesViaApi} disabled={syncingInquiries}>
                <RefreshCw className={`w-4 h-4 ${syncingInquiries ? 'animate-spin' : ''}`} />
                Sync API Inquiries
              </Button>
            ) : (
              customers.length > 0 && (
                <Button variant="secondary" onClick={handleExport}>
                  <Download className="w-4 h-4" />
                  Export CSV
                </Button>
              )
            )}
            <Button variant="primary" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              Add Customer
            </Button>
          </>
        }
      />

      {/* Top-Level CRM Tabs */}
      <div className="flex items-center gap-1 bg-[#14100D] border border-[#241D17] rounded-md p-1 w-fit">
        <button
          type="button"
          onClick={() => setTopTab('directory')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-medium cursor-pointer transition-colors ${
            topTab === 'directory' ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Directory ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setTopTab('inquiries');
            if (isOnline && !apiInquiries) void refreshInquiriesViaApi();
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-medium cursor-pointer transition-colors ${
            topTab === 'inquiries' ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
          }`}
        >
          <Inbox className="w-3.5 h-3.5" />
          Portal Inquiries ({portalInquiries.length})
          {newInquiriesCount > 0 && (
            <span className="text-[11px] font-mono text-[#D99B58]">· {newInquiriesCount} new</span>
          )}
        </button>
      </div>

      {topTab === 'inquiries' ? (
        <SectionCard
          title="Customer Portal Inquiries"
          subtitle="Quote requests and messages submitted through the Customer Website API."
        >
          {portalInquiries.length === 0 ? (
            <EmptyState
              icon={<Inbox className="w-5 h-5" />}
              title="No portal inquiries yet"
              description="When customers browse your separate Customer Page and request a quote or submit an inquiry, they appear here in real time."
            />
          ) : (
            <div className="divide-y divide-[#241D17]">
              {portalInquiries.map((inq) => (
                <div key={inq.id} className="py-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#F5EFE8]">{inq.subject}</h3>
                        <span className="font-mono text-[11px] text-[#786D63]">{inq.inquiryNo}</span>
                      </div>
                      <p className="text-xs text-[#A69B90]">
                        {inq.customerName}
                        {inq.phone ? ` · ${inq.phone}` : ''}
                        {inq.customerEmail ? ` · ${inq.customerEmail}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Select
                        value={inq.status}
                        onChange={(e) => void handleInquiryUpdate(inq, e.target.value as InquiryStatus)}
                        className="!min-h-[34px] text-xs w-32"
                      >
                        <option value="new">New</option>
                        <option value="contacted">Contacted</option>
                        <option value="quoted">Quoted</option>
                        <option value="closed">Closed</option>
                      </Select>
                      <Button variant="secondary" size="sm" onClick={() => void handleConvertInquiryToCustomer(inq)}>
                        <UserPlus className="w-3.5 h-3.5" />
                        Add to CRM
                      </Button>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteInquiry(inq)}
                          title="Delete inquiry"
                          className="p-2 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {inq.message && <p className="text-xs text-[#C5B9AD] leading-relaxed">{inq.message}</p>}
                  {inq.items && inq.items.length > 0 && (
                    <div className="bg-[#110E0C] border border-[#241D17] rounded-md px-3 py-2 text-xs text-[#C5B9AD] flex flex-wrap gap-x-4 gap-y-1">
                      {inq.items.map((item, idx) => (
                        <span key={`${inq.id}-${idx}`} className="font-mono">
                          {item.name} × {item.quantity} {item.unit || ''}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={inquiryNotes[inq.id] ?? inq.adminNote ?? ''}
                      onChange={(e) => setInquiryNotes((prev) => ({ ...prev, [inq.id]: e.target.value }))}
                      placeholder="Reply note visible to the customer on their My Inquiries page..."
                      className="text-xs !min-h-[36px]"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleInquiryUpdate(inq, inq.status)}
                    >
                      Save Reply
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      ) : (
        <>
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatTile
          label="Total Customers"
          value={String(kpis.total)}
          meta={`${kpis.b2bCount} B2B with GSTIN`}
          onClick={() => setFilterMode('all')}
        />
        <StatTile
          label="Total Receivables"
          value={formatINR(kpis.totalReceivables, false)}
          meta={`${kpis.withDues} accounts with dues`}
          tone={kpis.totalReceivables > 0 ? 'warn' : 'ok'}
          onClick={() => setFilterMode('dues')}
        />
        <StatTile
          label="B2B GST Accounts"
          value={String(kpis.b2bCount)}
          meta="Auto tax-split enabled"
          tone="accent"
          onClick={() => setFilterMode('b2b')}
        />
        <StatTile
          label="Over Credit Limit"
          value={String(kpis.overLimitCount)}
          meta="Accounts needing follow-up"
          tone={kpis.overLimitCount > 0 ? 'danger' : 'default'}
          onClick={() => setFilterMode('overlimit')}
        />
      </div>

      {/* Directory Table */}
      <SectionCard>
        {customers.length === 0 ? (
          <EmptyState
            icon={<Users className="w-5 h-5" />}
            title="No customers registered yet"
            description="Store customer GSTIN and state codes so POS billing automatically splits CGST/SGST vs. IGST, tracks credit limits, and preserves full order history."
            actionLabel="Add First Customer"
            onAction={openCreate}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#786D63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, phone, city, email, or GSTIN..."
                  className="pl-9"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 overflow-x-auto w-fit">
                {[
                  { id: 'all' as FilterMode, label: `All (${customers.length})` },
                  { id: 'dues' as FilterMode, label: `With Dues (${kpis.withDues})` },
                  { id: 'b2b' as FilterMode, label: `B2B GST (${kpis.b2bCount})` },
                  { id: 'overlimit' as FilterMode, label: `Over Limit (${kpis.overLimitCount})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      filterMode === tab.id
                        ? 'bg-[#261E18] text-[#F5EFE8]'
                        : 'text-[#8C8177] hover:text-[#F5EFE8]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filtered.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#8C8177]">
                No customers match your current search or filter.
              </p>
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                      <th className="py-2.5 text-left font-medium">Customer</th>
                      <th className="py-2.5 text-left font-medium">Contact</th>
                      <th className="py-2.5 text-left font-medium">State / GSTIN</th>
                      <th className="py-2.5 text-right font-medium">Orders</th>
                      <th className="py-2.5 text-right font-medium">Lifetime Value</th>
                      <th className="py-2.5 text-right font-medium">Balance Due</th>
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E1814]">
                    {filtered.map((c) => {
                      const st = customerStats.get(c.id);
                      const isOverLimit = c.creditLimit > 0 && c.balanceDue > c.creditLimit;
                      return (
                        <tr
                          key={c.id}
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setDetailTab('invoices');
                          }}
                          className="hover:bg-[#1B1612] transition-colors cursor-pointer"
                        >
                          <td className="py-3 pr-3">
                            <p className="font-medium text-[#F5EFE8] truncate max-w-[200px]">{c.name}</p>
                            {c.city && <p className="text-[11px] text-[#786D63]">{c.city}</p>}
                          </td>
                          <td className="py-3 text-xs text-[#A69B90]">
                            <p className="font-mono">{c.phone || '—'}</p>
                            {c.email && <p className="text-[11px] text-[#786D63] truncate max-w-[160px]">{c.email}</p>}
                          </td>
                          <td className="py-3 text-xs text-[#A69B90]">
                            <span>{c.state || c.stateCode}</span>
                            {c.gstin && (
                              <span className="block font-mono text-[11px] text-[#D99B58]">{c.gstin}</span>
                            )}
                          </td>
                          <td className="py-3 text-right font-mono tabular-nums text-[#C5B9AD]">
                            {st?.orderCount || 0}
                          </td>
                          <td className="py-3 text-right font-mono tabular-nums text-[#C5B9AD]">
                            {formatINR(st?.lifetimeValue || 0, false)}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <p
                              className={`font-mono tabular-nums font-medium ${
                                isOverLimit
                                  ? 'text-[#E66B6B]'
                                  : c.balanceDue > 0
                                    ? 'text-[#E5A33E]'
                                    : 'text-[#8C8177]'
                              }`}
                            >
                              {formatINR(c.balanceDue)}
                            </p>
                            {isOverLimit && <span className="text-[10px] text-[#E66B6B]">Over limit</span>}
                          </td>
                          <td
                            className="py-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCustomerId(c.id);
                                  setDetailTab('invoices');
                                }}
                                title="View Customer Profile"
                                className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {c.balanceDue > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(c)}
                                  title="Record Payment"
                                  className="p-1.5 rounded hover:bg-[#1B2B22] text-[#48C288] cursor-pointer"
                                >
                                  <IndianRupee className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
                                title="Edit Customer"
                                className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => deleteCustomer(c.id)}
                                  title="Delete Customer"
                                  className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </SectionCard>
        </>
      )}

      {/* Customer 360 Detail Slide-Over Panel */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end no-print">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-[1px]" onClick={() => setSelectedCustomerId(null)} />
          <div className="relative z-10 w-full max-w-2xl h-full bg-[#14100D] border-l border-[#2E251E] flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-[#241D17] flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h2 className="text-xl font-semibold text-[#F5EFE8] truncate">{selectedCustomer.name}</h2>
                <p className="text-xs text-[#8C8177] mt-0.5">
                  {[
                    selectedCustomer.gstin ? `GSTIN ${selectedCustomer.gstin}` : 'Retail / Unregistered',
                    `${selectedCustomer.state || getStateName(selectedCustomer.stateCode)} (${selectedCustomer.stateCode})`,
                  ].join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                aria-label="Close customer profile"
                className="p-2 rounded-md text-[#8C8177] hover:text-[#F5EFE8] hover:bg-[#241D17] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Contact & Quick Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {selectedCustomer.balanceDue > 0 && (
                  <Button variant="primary" size="sm" onClick={() => openPaymentModal(selectedCustomer)}>
                    <IndianRupee className="w-3.5 h-3.5" />
                    Record Payment
                  </Button>
                )}
                {onNavigate && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedCustomerId(null);
                      onNavigate('pos');
                    }}
                  >
                    New GST Invoice
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => openEdit(selectedCustomer)}>
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Details
                </Button>
              </div>

              {/* Financial Summary */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#1B1612] border border-[#2A211B] rounded-md p-3">
                  <p className="text-[11px] text-[#8C8177]">Lifetime Sales</p>
                  <p className="mt-1 text-base font-mono font-semibold text-[#D99B58] tabular-nums">
                    {formatINR(customerStats.get(selectedCustomer.id)?.lifetimeValue || 0, false)}
                  </p>
                </div>
                <div className="bg-[#1B1612] border border-[#2A211B] rounded-md p-3">
                  <p className="text-[11px] text-[#8C8177]">Balance Due</p>
                  <p
                    className={`mt-1 text-base font-mono font-semibold tabular-nums ${
                      selectedCustomer.balanceDue > 0 ? 'text-[#E5A33E]' : 'text-[#48C288]'
                    }`}
                  >
                    {formatINR(selectedCustomer.balanceDue, false)}
                  </p>
                </div>
                <div className="bg-[#1B1612] border border-[#2A211B] rounded-md p-3">
                  <p className="text-[11px] text-[#8C8177]">Credit Limit</p>
                  <p className="mt-1 text-base font-mono font-semibold text-[#F5EFE8] tabular-nums">
                    {selectedCustomer.creditLimit > 0 ? formatINR(selectedCustomer.creditLimit, false) : 'No Limit'}
                  </p>
                </div>
              </div>

              {/* Contact Info */}
              <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-2 text-xs text-[#C5B9AD]">
                <div className="flex items-center gap-2.5">
                  <Phone className="w-3.5 h-3.5 text-[#786D63] shrink-0" />
                  <span className="font-mono">{selectedCustomer.phone || 'No phone recorded'}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Mail className="w-3.5 h-3.5 text-[#786D63] shrink-0" />
                  <span>{selectedCustomer.email || 'No email recorded'}</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-3.5 h-3.5 text-[#786D63] shrink-0 mt-0.5" />
                  <span>
                    {[selectedCustomer.address, selectedCustomer.city, selectedCustomer.state].filter(Boolean).join(', ') ||
                      'No billing address recorded'}
                  </span>
                </div>
                {selectedCustomer.notes && (
                  <p className="pt-2 border-t border-[#241D17] text-[#8C8177]">{selectedCustomer.notes}</p>
                )}
              </div>

              {/* History Tabs */}
              <div className="space-y-3">
                <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 overflow-x-auto">
                  {[
                    { id: 'invoices' as DetailTab, label: `Invoices (${detailData.inv.length})` },
                    { id: 'quotations' as DetailTab, label: `Quotes (${detailData.qtn.length})` },
                    { id: 'ledger' as DetailTab, label: `Payments (${detailData.led.length})` },
                    { id: 'workorders' as DetailTab, label: `Jobs (${detailData.wo.length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
                        detailTab === t.id ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'invoices' && (
                  detailData.inv.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8C8177]">No GST invoices linked to this customer yet.</p>
                  ) : (
                    <div className="divide-y divide-[#1E1814] border border-[#241D17] rounded-md bg-[#110E0C]">
                      {detailData.inv.map((inv) => (
                        <div key={inv.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-mono text-xs text-[#F5EFE8]">{inv.invoiceNo}</p>
                            <p className="text-[11px] text-[#786D63]">{inv.invoiceDate} · {inv.paymentMode.toUpperCase()}</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <p className="font-mono text-sm text-[#F5EFE8] tabular-nums">{formatINR(inv.grandTotal)}</p>
                              <StatusText
                                label={inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                                tone={inv.status === 'paid' ? 'ok' : inv.status === 'partial' ? 'warn' : inv.status === 'cancelled' ? 'neutral' : 'danger'}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setPrintingInvoice(inv)}
                              className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                              title="Print Invoice"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {detailTab === 'quotations' && (
                  detailData.qtn.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8C8177]">No quotations created for this customer yet.</p>
                  ) : (
                    <div className="divide-y divide-[#1E1814] border border-[#241D17] rounded-md bg-[#110E0C]">
                      {detailData.qtn.map((q) => (
                        <div key={q.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-mono text-xs text-[#F5EFE8]">{q.quotationNo}</p>
                            <p className="text-[11px] text-[#786D63]">{q.quotationDate}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-mono text-sm text-[#F5EFE8] tabular-nums">{formatINR(q.grandTotal)}</p>
                            <StatusText
                              label={q.status.charAt(0).toUpperCase() + q.status.slice(1)}
                              tone={q.status === 'converted' ? 'ok' : q.status === 'accepted' ? 'accent' : 'neutral'}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {detailTab === 'ledger' && (
                  detailData.led.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8C8177]">No payment entries recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[#1E1814] border border-[#241D17] rounded-md bg-[#110E0C]">
                      {detailData.led.map((l) => (
                        <div key={l.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs text-[#F5EFE8] font-medium">{l.category}</p>
                            <p className="text-[11px] text-[#786D63]">
                              {l.entryDate} · {l.paymentMode.toUpperCase()}
                              {l.referenceNo ? ` · ${l.referenceNo}` : ''}
                            </p>
                          </div>
                          <p className="font-mono text-sm text-[#48C288] tabular-nums">+{formatINR(l.amount)}</p>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {detailTab === 'workorders' && (
                  detailData.wo.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8C8177]">No service or installation jobs linked.</p>
                  ) : (
                    <div className="divide-y divide-[#1E1814] border border-[#241D17] rounded-md bg-[#110E0C]">
                      {detailData.wo.map((w) => (
                        <div key={w.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs text-[#F5EFE8] font-medium">{w.title}</p>
                            <p className="text-[11px] font-mono text-[#786D63]">{w.woNo}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-mono text-sm text-[#F5EFE8] tabular-nums">{formatINR(w.totalCost)}</p>
                            <StatusText
                              label={w.status.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase())}
                              tone={w.status === 'completed' ? 'ok' : w.status === 'in_progress' ? 'accent' : 'warn'}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Customer' : 'Add Customer'}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!name.trim()}>
              Save Customer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError && (
            <div className="bg-[#2B1717] border border-[#4E2828] rounded-md px-3 py-2 text-xs text-[#F2A6A6]">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Full Name / Firm" required className="sm:col-span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sharma Interiors Pvt Ltd" />
            </Field>
            <Field label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98XXXXXXXX" />
            </Field>
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="billing@company.in" />
            </Field>
            <Field label="State (Place of Supply)" required>
              <Select value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="GSTIN (B2B)">
              <Input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="Optional 15-char GSTIN"
                className="font-mono"
              />
            </Field>
            <Field label="City">
              <Input value={city} onChange={(e) => setCity(e.target.value)} />
            </Field>
            <Field label="Credit Limit (₹)">
              <Input type="number" min={0} value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} className="font-mono" />
            </Field>
            <Field label="Billing Address" className="sm:col-span-2">
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="!min-h-[60px]" />
            </Field>
          </div>
        </div>
      </Modal>

      {/* Record Customer Payment Modal */}
      <Modal
        open={Boolean(payCustomer)}
        onClose={() => setPayCustomer(null)}
        title="Record Customer Payment"
        subtitle={
          payCustomer ? `${payCustomer.name} · Current Due: ${formatINR(payCustomer.balanceDue)}` : ''
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayCustomer(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleRecordPayment}>
              Post Receipt
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <Field label="Amount Received (₹)" required>
            <Input
              type="number"
              min={1}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
          </Field>
          <Field label="Payment Mode">
            <Select value={payMode} onChange={(e) => setPayMode(e.target.value as 'cash' | 'upi' | 'card' | 'bank')}>
              <option value="upi">UPI</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="bank">Bank Transfer</option>
            </Select>
          </Field>
          <Field label="Reference / UTR No.">
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="font-mono" />
          </Field>
          <Field label="Note">
            <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Account settlement" />
          </Field>
        </div>
      </Modal>

      <PrintDocumentModal
        payload={printingInvoice ? fromInvoice(printingInvoice) : null}
        settings={settings}
        onClose={() => setPrintingInvoice(null)}
      />
    </div>
  );
}
