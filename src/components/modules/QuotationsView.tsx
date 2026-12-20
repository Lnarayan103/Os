import { useMemo, useState } from 'react';
import { FileSpreadsheet, Plus, Printer, ArrowRightLeft, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { Quotation, QuotationStatus, TaxMode } from '../../types/erp';
import {
  INDIAN_STATES,
  computeDocumentTotals,
  computeLineItem,
  formatINR,
  generateDocNumber,
  getStateName,
  todayISO,
} from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatusText, Textarea } from '../ui/Primitives';
import { fromQuotation, PrintDocumentModal } from '../print/PrintDocument';

interface QLine {
  productId?: string;
  sku?: string;
  name: string;
  hsnCode: string;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent: number;
  gstRate: number;
}

export function QuotationsView() {
  const {
    settings,
    quotations,
    customers,
    products,
    warehouses,
    invoices,
    saveQuotation,
    updateQuotationStatus,
    createInvoice,
    deleteQuotation,
  } = useStore();
  const { isOwner } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [printing, setPrinting] = useState<Quotation | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(settings.stateCode || '27');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<QLine[]>([
    { name: '', hsnCode: '', unit: 'PCS', quantity: 1, rate: 0, discountPercent: 0, gstRate: 18 },
  ]);

  const taxMode: TaxMode =
    !settings.stateCode || placeOfSupplyCode === settings.stateCode ? 'intra' : 'inter';

  const computedLines = useMemo(() => lines.map((l) => computeLineItem(l, taxMode)), [lines, taxMode]);
  const totals = useMemo(() => computeDocumentTotals(computedLines), [computedLines]);

  const filtered = useMemo(
    () =>
      [...quotations]
        .sort((a, b) => (b.quotationDate || '').localeCompare(a.quotationDate || ''))
        .filter((q) => statusFilter === 'all' || q.status === statusFilter),
    [quotations, statusFilter]
  );

  const openNew = () => {
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setPlaceOfSupplyCode(settings.stateCode || '27');
    setValidUntil('');
    setNotes('');
    setLines([{ name: '', hsnCode: '', unit: 'PCS', quantity: 1, rate: 0, discountPercent: 0, gstRate: 18 }]);
    setModalOpen(true);
  };

  const handleSave = async () => {
    const validItems = computedLines.filter((l) => l.name.trim());
    if (!customerName.trim() || validItems.length === 0) return;
    const t = computeDocumentTotals(validItems);
    await saveQuotation({
      quotationNo: generateDocNumber(settings.quotationPrefix || 'QTN', quotations.length),
      quotationDate: todayISO(),
      validUntil,
      customerId: customerId || undefined,
      customerName: customerName.trim(),
      customerPhone,
      customerGstin: customerGstin.toUpperCase(),
      placeOfSupply: getStateName(placeOfSupplyCode),
      placeOfSupplyCode,
      taxMode,
      items: validItems,
      subtotal: t.subtotal,
      discountTotal: t.discountTotal,
      taxableTotal: t.taxableTotal,
      cgstTotal: t.cgstTotal,
      sgstTotal: t.sgstTotal,
      igstTotal: t.igstTotal,
      roundOff: t.roundOff,
      grandTotal: t.grandTotal,
      status: 'draft',
      notes,
    });
    setModalOpen(false);
  };

  const handleConvert = async (qtn: Quotation) => {
    const wh = warehouses[0];
    await createInvoice({
      invoiceNo: generateDocNumber(settings.invoicePrefix || 'NSS', invoices.length),
      invoiceDate: todayISO(),
      customerId: qtn.customerId,
      customerName: qtn.customerName,
      customerPhone: qtn.customerPhone,
      customerGstin: qtn.customerGstin,
      customerAddress: qtn.customerAddress,
      placeOfSupply: qtn.placeOfSupply,
      placeOfSupplyCode: qtn.placeOfSupplyCode || settings.stateCode || '27',
      taxMode: qtn.taxMode,
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      items: qtn.items,
      subtotal: qtn.subtotal,
      discountTotal: qtn.discountTotal,
      taxableTotal: qtn.taxableTotal ?? qtn.grandTotal,
      cgstTotal: qtn.cgstTotal ?? 0,
      sgstTotal: qtn.sgstTotal ?? 0,
      igstTotal: qtn.igstTotal ?? 0,
      roundOff: qtn.roundOff,
      grandTotal: qtn.grandTotal,
      paidAmount: 0,
      balanceDue: qtn.grandTotal,
      paymentMode: 'credit',
      status: 'unpaid',
      quotationId: qtn.id,
      notes: qtn.notes || `Converted from ${qtn.quotationNo}`,
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quotations & Estimates"
        subtitle="Prepare GST-calculated price estimates and convert accepted quotes into invoices in one click."
        action={
          <Button variant="primary" onClick={openNew}>
            <Plus className="w-4 h-4" />
            New Quotation
          </Button>
        }
      />

      <SectionCard>
        {quotations.length === 0 ? (
          <EmptyState
            icon={<FileSpreadsheet className="w-5 h-5" />}
            title="No quotations drafted yet"
            description="Create professional GST estimates with HSN summaries and validity dates for showroom visitors and B2B clients."
            actionLabel="Create First Quotation"
            onAction={openNew}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 w-fit overflow-x-auto">
              {['all', 'draft', 'sent', 'accepted', 'converted'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded text-xs font-medium capitalize whitespace-nowrap cursor-pointer ${
                    statusFilter === st ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Quote No.</th>
                    <th className="py-2.5 text-left font-medium">Customer</th>
                    <th className="py-2.5 text-left font-medium">Date</th>
                    <th className="py-2.5 text-right font-medium">Total</th>
                    <th className="py-2.5 text-left font-medium pl-4">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {filtered.map((q) => (
                    <tr key={q.id} className="hover:bg-[#1B1612]">
                      <td className="py-3 font-mono text-xs text-[#F5EFE8]">{q.quotationNo}</td>
                      <td className="py-3 text-[#C5B9AD]">{q.customerName}</td>
                      <td className="py-3 text-xs text-[#8C8177]">{q.quotationDate}</td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8]">
                        {formatINR(q.grandTotal)}
                      </td>
                      <td className="py-3 pl-4">
                        <StatusText
                          label={q.status.charAt(0).toUpperCase() + q.status.slice(1)}
                          tone={
                            q.status === 'converted'
                              ? 'ok'
                              : q.status === 'accepted'
                                ? 'accent'
                                : q.status === 'sent'
                                  ? 'warn'
                                  : 'neutral'
                          }
                        />
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPrinting(q)}
                            title="Print / Save PDF"
                            className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {q.status !== 'converted' && (
                            <>
                              <Select
                                value={q.status}
                                onChange={(e) => updateQuotationStatus(q.id, e.target.value as QuotationStatus)}
                                className="!min-h-[30px] !py-0.5 !px-2 text-[11px] w-[104px]"
                              >
                                <option value="draft">Draft</option>
                                <option value="sent">Sent</option>
                                <option value="accepted">Accepted</option>
                                <option value="expired">Expired</option>
                              </Select>
                              <button
                                type="button"
                                onClick={() => handleConvert(q)}
                                title="Convert to GST Invoice"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#261E18] hover:bg-[#332820] text-[#D99B58] text-xs font-medium cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                Invoice
                              </button>
                            </>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => deleteQuotation(q.id)}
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
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New GST Quotation"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!customerName.trim()}>
              Save Quotation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Existing Customer">
              <Select
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  const c = customers.find((x) => x.id === id);
                  if (c) {
                    setCustomerName(c.name);
                    setCustomerPhone(c.phone);
                    setCustomerGstin(c.gstin || '');
                    setPlaceOfSupplyCode(c.stateCode || settings.stateCode);
                  }
                }}
              >
                <option value="">Manual entry</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Customer Name" required>
              <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            </Field>
            <Field label="Valid Until">
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            </Field>
            <Field label="GSTIN">
              <Input
                value={customerGstin}
                onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                maxLength={15}
                className="font-mono"
              />
            </Field>
            <Field label="Place of Supply">
              <Select value={placeOfSupplyCode} onChange={(e) => setPlaceOfSupplyCode(e.target.value)}>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-medium text-[#C5B9AD]">Line Items</h4>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setLines((p) => [
                    ...p,
                    { name: '', hsnCode: '', unit: 'PCS', quantity: 1, rate: 0, discountPercent: 0, gstRate: 18 },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add Row
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#110E0C] border border-[#241D17] rounded-md p-2">
                <div className="col-span-12 sm:col-span-4 space-y-1">
                  {products.length > 0 && (
                    <Select
                      value={line.productId || ''}
                      onChange={(e) => {
                        const prod = products.find((p) => p.id === e.target.value);
                        if (prod) {
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx
                                ? {
                                    ...l,
                                    productId: prod.id,
                                    sku: prod.sku,
                                    name: prod.name,
                                    hsnCode: prod.hsnCode || '',
                                    unit: prod.unit,
                                    rate: prod.salePrice,
                                    gstRate: prod.gstRate,
                                  }
                                : l
                            )
                          );
                        }
                      }}
                      className="!min-h-[32px] text-xs"
                    >
                      <option value="">Pick product or type below</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Input
                    value={line.name}
                    onChange={(e) => setLines((p) => p.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)))}
                    placeholder="Item description"
                    className="!min-h-[34px] text-xs"
                  />
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <Input
                    value={line.hsnCode}
                    onChange={(e) => setLines((p) => p.map((l, i) => (i === idx ? { ...l, hsnCode: e.target.value } : l)))}
                    placeholder="HSN"
                    className="!min-h-[34px] text-xs font-mono"
                  />
                </div>
                <div className="col-span-3 sm:col-span-1">
                  <Input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((p) => p.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) || 0 } : l)))
                    }
                    className="!min-h-[34px] text-xs text-right font-mono"
                  />
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <Input
                    type="number"
                    min={0}
                    value={line.rate}
                    onChange={(e) =>
                      setLines((p) => p.map((l, i) => (i === idx ? { ...l, rate: Number(e.target.value) || 0 } : l)))
                    }
                    placeholder="Rate"
                    className="!min-h-[34px] text-xs text-right font-mono"
                  />
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <Select
                    value={line.gstRate}
                    onChange={(e) =>
                      setLines((p) => p.map((l, i) => (i === idx ? { ...l, gstRate: Number(e.target.value) } : l)))
                    }
                    className="!min-h-[34px] text-xs font-mono"
                  >
                    {settings.taxSlabs.map((slab) => (
                      <option key={slab} value={slab}>
                        {slab}%
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-1 text-right">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                      className="p-1.5 text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-t border-[#241D17] pt-4">
            <Field label="Terms / Notes" className="flex-1">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="!min-h-[60px]" />
            </Field>
            <div className="text-right space-y-1 text-xs min-w-[200px]">
              <p className="text-[#8C8177]">
                Taxable: <span className="font-mono text-[#F5EFE8]">{formatINR(totals.taxableTotal)}</span>
              </p>
              <p className="text-[#8C8177]">
                GST ({taxMode === 'intra' ? 'CGST+SGST' : 'IGST'}):{' '}
                <span className="font-mono text-[#F5EFE8]">{formatINR(totals.taxTotal)}</span>
              </p>
              <p className="text-base font-semibold text-[#D99B58] font-mono">{formatINR(totals.grandTotal)}</p>
            </div>
          </div>
        </div>
      </Modal>

      <PrintDocumentModal
        payload={printing ? fromQuotation(printing) : null}
        settings={settings}
        onClose={() => setPrinting(null)}
      />
    </div>
  );
}
