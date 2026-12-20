import { useMemo, useState } from 'react';
import { BookOpen, Plus, Download, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { LedgerEntryType, LedgerPartyType } from '../../types/erp';
import { exportToCSV, formatINR, round2, todayISO } from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatTile, StatusText } from '../ui/Primitives';

export function AccountingView() {
  const { ledgerEntries, invoices, purchaseOrders, customers, suppliers, addLedgerEntry, deleteLedgerEntry } = useStore();
  const { isOwner } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState('all');

  const [entryDate, setEntryDate] = useState(todayISO());
  const [type, setType] = useState<LedgerEntryType>('expense');
  const [category, setCategory] = useState('General Expense');
  const [partyType, setPartyType] = useState<LedgerPartyType>('other');
  const [partyId, setPartyId] = useState('');
  const [partyName, setPartyName] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'card' | 'bank'>('bank');
  const [amount, setAmount] = useState('');
  const [gstAmount, setGstAmount] = useState('0');
  const [referenceNo, setReferenceNo] = useState('');
  const [note, setNote] = useState('');

  const summary = useMemo(() => {
    const totalInflow = round2(
      ledgerEntries.filter((l) => l.type === 'income' || l.type === 'receipt').reduce((s, l) => s + l.amount, 0)
    );
    const totalOutflow = round2(
      ledgerEntries.filter((l) => l.type === 'expense' || l.type === 'payment').reduce((s, l) => s + l.amount, 0)
    );
    const activeInv = invoices.filter((i) => i.status !== 'cancelled');
    const outputGst = round2(activeInv.reduce((s, i) => s + i.cgstTotal + i.sgstTotal + i.igstTotal, 0));
    const inputGst = round2(
      purchaseOrders
        .filter((p) => p.status !== 'cancelled')
        .reduce((s, p) => s + (p.cgstTotal || 0) + (p.sgstTotal || 0) + (p.igstTotal || 0), 0)
    );
    return {
      totalInflow,
      totalOutflow,
      netCash: round2(totalInflow - totalOutflow),
      outputGst,
      inputGst,
      netGstPayable: round2(Math.max(0, outputGst - inputGst)),
    };
  }, [invoices, ledgerEntries, purchaseOrders]);

  const filtered = useMemo(
    () =>
      [...ledgerEntries]
        .sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || ''))
        .filter((l) => typeFilter === 'all' || l.type === typeFilter),
    [ledgerEntries, typeFilter]
  );

  const handleSave = async () => {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0 || !category.trim()) return;
    await addLedgerEntry({
      entryDate,
      type,
      category: category.trim(),
      partyType,
      partyId: partyId || undefined,
      partyName: partyName.trim() || undefined,
      paymentMode,
      amount: round2(amt),
      gstAmount: Math.max(0, round2(Number(gstAmount) || 0)),
      referenceNo: referenceNo.trim(),
      note: note.trim(),
    });
    setModalOpen(false);
    setAmount('');
    setGstAmount('0');
    setReferenceNo('');
    setNote('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounting & Ledgers"
        subtitle="Cash/bank daybook, customer receipts, supplier payments, and GST Input vs. Output summary."
        action={
          <>
            {ledgerEntries.length > 0 && (
              <Button
                variant="secondary"
                onClick={() =>
                  exportToCSV(
                    'accounting-daybook',
                    ['Date', 'Type', 'Category', 'Party', 'Mode', 'Amount', 'GST', 'Ref', 'Note'],
                    filtered.map((l) => [
                      l.entryDate,
                      l.type,
                      l.category,
                      l.partyName || '',
                      l.paymentMode,
                      l.amount,
                      l.gstAmount || 0,
                      l.referenceNo || '',
                      l.note || '',
                    ])
                  )
                }
              >
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            )}
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              <Plus className="w-4 h-4" />
              Post Entry
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatTile label="Total Inflow" value={formatINR(summary.totalInflow, false)} meta="Income & receipts" tone="ok" />
        <StatTile label="Total Outflow" value={formatINR(summary.totalOutflow, false)} meta="Expenses & payments" tone="danger" />
        <StatTile
          label="Net Cash Movement"
          value={formatINR(summary.netCash, false)}
          meta="Inflow minus outflow"
          tone={summary.netCash >= 0 ? 'accent' : 'danger'}
        />
        <StatTile
          label="Net GST Payable"
          value={formatINR(summary.netGstPayable, false)}
          meta={`Out ${formatINR(summary.outputGst, false)} − In ${formatINR(summary.inputGst, false)}`}
        />
      </div>

      <SectionCard title="Daybook Transactions">
        {ledgerEntries.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-5 h-5" />}
            title="No ledger entries yet"
            description="Invoice payments post automatically here. Record showroom rent, salaries, utility bills, or party settlements manually."
            actionLabel="Post First Entry"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 w-fit overflow-x-auto">
              {['all', 'income', 'receipt', 'expense', 'payment'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1 rounded text-xs font-medium capitalize whitespace-nowrap cursor-pointer ${
                    typeFilter === t ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Date</th>
                    <th className="py-2.5 text-left font-medium">Type</th>
                    <th className="py-2.5 text-left font-medium">Category &amp; Note</th>
                    <th className="py-2.5 text-left font-medium">Party</th>
                    <th className="py-2.5 text-left font-medium">Mode</th>
                    <th className="py-2.5 text-right font-medium">Amount</th>
                    {isOwner && <th className="py-2.5 text-right font-medium">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {filtered.map((l) => {
                    const isIn = l.type === 'income' || l.type === 'receipt';
                    return (
                      <tr key={l.id} className="hover:bg-[#1B1612]">
                        <td className="py-3 text-xs text-[#8C8177] whitespace-nowrap">{l.entryDate}</td>
                        <td className="py-3">
                          <StatusText label={l.type.charAt(0).toUpperCase() + l.type.slice(1)} tone={isIn ? 'ok' : 'danger'} />
                        </td>
                        <td className="py-3">
                          <p className="text-[#F5EFE8]">{l.category}</p>
                          {(l.referenceNo || l.note) && (
                            <p className="text-[11px] text-[#786D63] truncate max-w-[220px]">
                              {[l.referenceNo, l.note].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 text-xs text-[#A69B90]">{l.partyName || '—'}</td>
                        <td className="py-3 text-xs uppercase text-[#A69B90]">{l.paymentMode}</td>
                        <td
                          className={`py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            isIn ? 'text-[#48C288]' : 'text-[#E66B6B]'
                          }`}
                        >
                          {isIn ? '+' : '-'}
                          {formatINR(l.amount)}
                        </td>
                        {isOwner && (
                          <td className="py-3 text-right">
                            <button
                              type="button"
                              onClick={() => deleteLedgerEntry(l.id)}
                              className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SectionCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Post Daybook Entry"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!amount || Number(amount) <= 0}>
              Save Entry
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </Field>
            <Field label="Entry Type">
              <Select
                value={type}
                onChange={(e) => {
                  const t = e.target.value as LedgerEntryType;
                  setType(t);
                  if (t === 'receipt') setPartyType('customer');
                  if (t === 'payment') setPartyType('supplier');
                }}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="receipt">Customer Receipt</option>
                <option value="payment">Supplier Payment</option>
              </Select>
            </Field>
          </div>
          <Field label="Category" required>
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Rent, Electricity, Salaries..." />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Party Type">
              <Select
                value={partyType}
                onChange={(e) => {
                  setPartyType(e.target.value as LedgerPartyType);
                  setPartyId('');
                  setPartyName('');
                }}
              >
                <option value="other">Other</option>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
              </Select>
            </Field>
            <Field label="Mode">
              <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'upi' | 'card' | 'bank')}>
                <option value="bank">Bank</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </Select>
            </Field>
          </div>
          {partyType === 'customer' && customers.length > 0 && (
            <Field label="Customer">
              <Select
                value={partyId}
                onChange={(e) => {
                  setPartyId(e.target.value);
                  setPartyName(customers.find((c) => c.id === e.target.value)?.name || '');
                }}
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Due: {formatINR(c.balanceDue, false)})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {partyType === 'supplier' && suppliers.length > 0 && (
            <Field label="Supplier">
              <Select
                value={partyId}
                onChange={(e) => {
                  setPartyId(e.target.value);
                  setPartyName(suppliers.find((s) => s.id === e.target.value)?.name || '');
                }}
              >
                <option value="">Select supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Payable: {formatINR(s.payableBalance, false)})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)" required>
              <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono" />
            </Field>
            <Field label="GST Incl. (₹)">
              <Input type="number" min={0} value={gstAmount} onChange={(e) => setGstAmount(e.target.value)} className="font-mono" />
            </Field>
          </div>
          <Field label="Reference No.">
            <Input value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="UTR / Receipt / Bill no." className="font-mono" />
          </Field>
          <Field label="Note">
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
