import { useMemo, useState } from 'react';
import { ReceiptText, Search, Printer, IndianRupee, Download, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { AppRoute, Invoice } from '../../types/erp';
import { exportToCSV, formatINR } from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatusText } from '../ui/Primitives';
import { fromInvoice, PrintDocumentModal } from '../print/PrintDocument';

export function InvoicesView({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { settings, invoices, recordInvoicePayment, updateInvoiceStatus, deleteInvoice } = useStore();
  const { isOwner } = useAuth();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [printing, setPrinting] = useState<Invoice | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'card' | 'bank'>('upi');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...invoices]
      .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''))
      .filter((inv) => statusFilter === 'all' || inv.status === statusFilter)
      .filter(
        (inv) =>
          !q ||
          inv.invoiceNo.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.customerGstin || '').toLowerCase().includes(q)
      );
  }, [invoices, search, statusFilter]);

  const handleExport = () => {
    exportToCSV(
      'gst-invoices',
      ['Invoice No', 'Date', 'Customer', 'GSTIN', 'Mode', 'Taxable', 'CGST', 'SGST', 'IGST', 'Grand Total', 'Paid', 'Balance', 'Status'],
      filtered.map((i) => [
        i.invoiceNo,
        i.invoiceDate,
        i.customerName,
        i.customerGstin || '',
        i.taxMode === 'intra' ? 'CGST+SGST' : 'IGST',
        i.taxableTotal,
        i.cgstTotal,
        i.sgstTotal,
        i.igstTotal,
        i.grandTotal,
        i.paidAmount,
        i.balanceDue,
        i.status,
      ])
    );
  };

  const handleRecordPayment = async () => {
    if (!payingInvoice) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    await recordInvoicePayment(payingInvoice, amt, payMode);
    setPayingInvoice(null);
    setPayAmount('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="GST Invoices"
        subtitle="Tax invoice register with payment tracking, CGST/SGST/IGST breakdown, and PDF printing."
        action={
          <>
            {invoices.length > 0 && (
              <Button variant="secondary" onClick={handleExport}>
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            )}
            <Button variant="primary" onClick={() => onNavigate('pos')}>
              New GST Invoice
            </Button>
          </>
        }
      />

      <SectionCard>
        {invoices.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="w-5 h-5" />}
            title="No GST invoices yet"
            description="Bills generated from the POS counter or converted from accepted quotations will appear here with printable A4 tax layouts."
            actionLabel="Open POS Billing"
            onAction={() => onNavigate('pos')}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#786D63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search invoice no, customer, or GSTIN..."
                  className="pl-9"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 overflow-x-auto">
                {['all', 'paid', 'partial', 'unpaid', 'cancelled'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1 rounded text-xs font-medium capitalize whitespace-nowrap cursor-pointer transition-colors ${
                      statusFilter === st
                        ? 'bg-[#261E18] text-[#F5EFE8]'
                        : 'text-[#8C8177] hover:text-[#F5EFE8]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Invoice</th>
                    <th className="py-2.5 text-left font-medium">Date</th>
                    <th className="py-2.5 text-left font-medium">Customer</th>
                    <th className="py-2.5 text-left font-medium">Tax Type</th>
                    <th className="py-2.5 text-right font-medium">Grand Total</th>
                    <th className="py-2.5 text-right font-medium">Balance</th>
                    <th className="py-2.5 text-left font-medium pl-4">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {filtered.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#1B1612] transition-colors">
                      <td className="py-3 font-mono text-xs text-[#F5EFE8] whitespace-nowrap">{inv.invoiceNo}</td>
                      <td className="py-3 text-xs text-[#8C8177] whitespace-nowrap">{inv.invoiceDate}</td>
                      <td className="py-3">
                        <p className="text-[#F5EFE8] truncate max-w-[180px]">{inv.customerName}</p>
                        {inv.customerGstin && (
                          <p className="text-[11px] font-mono text-[#786D63]">{inv.customerGstin}</p>
                        )}
                      </td>
                      <td className="py-3 text-xs text-[#A69B90] whitespace-nowrap">
                        {inv.taxMode === 'intra' ? 'CGST + SGST' : 'IGST'}
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8] whitespace-nowrap">
                        {formatINR(inv.grandTotal)}
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#E5A33E] whitespace-nowrap">
                        {formatINR(inv.balanceDue)}
                      </td>
                      <td className="py-3 pl-4">
                        <StatusText
                          label={inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                          tone={
                            inv.status === 'paid'
                              ? 'ok'
                              : inv.status === 'partial'
                                ? 'warn'
                                : inv.status === 'cancelled'
                                  ? 'neutral'
                                  : 'danger'
                          }
                        />
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPrinting(inv)}
                            title="Print / Save PDF"
                            className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {inv.balanceDue > 0 && inv.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingInvoice(inv);
                                setPayAmount(String(inv.balanceDue));
                              }}
                              title="Record Payment"
                              className="p-1.5 rounded hover:bg-[#261E18] text-[#48C288] cursor-pointer"
                            >
                              <IndianRupee className="w-4 h-4" />
                            </button>
                          )}
                          {isOwner && inv.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => updateInvoiceStatus(inv, 'cancelled')}
                              className="px-2 py-1 text-[11px] rounded hover:bg-[#2B1717] text-[#A69B90] hover:text-[#E66B6B] cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => deleteInvoice(inv.id)}
                              title="Delete Invoice"
                              className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SectionCard>

      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title="Record Invoice Payment"
        subtitle={payingInvoice ? `${payingInvoice.invoiceNo} · Balance ${formatINR(payingInvoice.balanceDue)}` : ''}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayingInvoice(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleRecordPayment}>
              Save Payment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Amount Received (₹)" required>
            <Input
              type="number"
              min={1}
              max={payingInvoice?.balanceDue}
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
        </div>
      </Modal>

      <PrintDocumentModal
        payload={printing ? fromInvoice(printing) : null}
        settings={settings}
        onClose={() => setPrinting(null)}
      />
    </div>
  );
}
