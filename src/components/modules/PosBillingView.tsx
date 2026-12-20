import { useMemo, useState } from 'react';
import { Search, Plus, Trash2, Printer, Check } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Invoice, LineItem, PaymentMode, Product, TaxMode } from '../../types/erp';
import {
  INDIAN_STATES,
  COMMON_UNITS,
  computeDocumentTotals,
  computeLineItem,
  buildHsnSummary,
  formatINR,
  generateDocNumber,
  getStateName,
  todayISO,
} from '../../lib/gst';
import { Button, Field, Input, PageHeader, Select, Textarea } from '../ui/Primitives';
import { fromInvoice, PrintDocumentModal } from '../print/PrintDocument';

interface DraftLine {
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

export function PosBillingView() {
  const { settings, products, customers, warehouses, invoices, createInvoice, notify } = useStore();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [invoiceDate, setInvoiceDate] = useState(todayISO());
  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('Walk-in Customer');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInGstin, setWalkInGstin] = useState('');
  const [walkInAddress, setWalkInAddress] = useState('');
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(settings.stateCode || '27');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('upi');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [cart, setCart] = useState<DraftLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);

  // Quick custom item form
  const [customName, setCustomName] = useState('');
  const [customHsn, setCustomHsn] = useState('');
  const [customRate, setCustomRate] = useState('');
  const [customGst, setCustomGst] = useState(String(settings.taxSlabs[3] ?? 18));

  const effectiveWhId = warehouseId || warehouses[0]?.id || '';
  const taxMode: TaxMode =
    !settings.stateCode || placeOfSupplyCode === settings.stateCode ? 'intra' : 'inter';

  const selectedCustomer = customers.find((c) => c.id === customerId);

  const handleCustomerChange = (id: string) => {
    setCustomerId(id);
    const cust = customers.find((c) => c.id === id);
    if (cust) {
      setPlaceOfSupplyCode(cust.stateCode || settings.stateCode || '27');
    } else {
      setPlaceOfSupplyCode(settings.stateCode || '27');
    }
  };

  const categoryNames = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.categoryName) set.add(p.categoryName);
    });
    return Array.from(set).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.active)
      .filter((p) => selectedCategory === 'all' || p.categoryName === selectedCategory)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q) ||
          (p.hsnCode || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [products, search, selectedCategory]);

  const addProductToCart = (product: Product) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          hsnCode: product.hsnCode || '',
          unit: product.unit || 'PCS',
          quantity: 1,
          rate: product.salePrice,
          discountPercent: 0,
          gstRate: product.gstRate,
        },
      ];
    });
  };

  const addCustomItem = () => {
    const rate = Number(customRate);
    if (!customName.trim() || !Number.isFinite(rate) || rate < 0) return;
    setCart((prev) => [
      ...prev,
      {
        name: customName.trim(),
        hsnCode: customHsn.trim(),
        unit: COMMON_UNITS[0],
        quantity: 1,
        rate,
        discountPercent: 0,
        gstRate: Number(customGst) || 0,
      },
    ]);
    setCustomName('');
    setCustomHsn('');
    setCustomRate('');
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setCart((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  const removeLine = (idx: number) => {
    setCart((prev) => prev.filter((_, i) => i !== idx));
  };

  const computedItems: LineItem[] = useMemo(
    () => cart.map((line) => computeLineItem(line, taxMode)),
    [cart, taxMode]
  );

  const totals = useMemo(() => computeDocumentTotals(computedItems), [computedItems]);
  const hsnSummary = useMemo(() => buildHsnSummary(computedItems, taxMode), [computedItems, taxMode]);

  const effectivePaid =
    paymentMode === 'credit'
      ? 0
      : paidAmountInput.trim() === ''
        ? totals.grandTotal
        : Math.max(0, Math.min(totals.grandTotal, Number(paidAmountInput) || 0));

  const balanceDue = Math.max(0, Math.round((totals.grandTotal - effectivePaid) * 100) / 100);

  const handleCheckout = async () => {
    if (computedItems.length === 0) {
      notify('warning', 'Add at least one item to generate a GST invoice.');
      return;
    }
    const custName = selectedCustomer ? selectedCustomer.name : walkInName.trim() || 'Walk-in Customer';
    const invoiceNo = generateDocNumber(settings.invoicePrefix || 'NSS', invoices.length);
    const wh = warehouses.find((w) => w.id === effectiveWhId);
    const status = balanceDue <= 0.01 ? 'paid' : effectivePaid > 0 ? 'partial' : 'unpaid';

    setSubmitting(true);
    try {
      const created = await createInvoice({
        invoiceNo,
        invoiceDate,
        customerId: selectedCustomer?.id || undefined,
        customerName: custName.slice(0, 120),
        customerPhone: (selectedCustomer?.phone || walkInPhone).slice(0, 25),
        customerGstin: (selectedCustomer?.gstin || walkInGstin).toUpperCase().slice(0, 15),
        customerAddress: (selectedCustomer?.address || walkInAddress).slice(0, 300),
        placeOfSupply: getStateName(placeOfSupplyCode),
        placeOfSupplyCode,
        taxMode,
        warehouseId: wh?.id || '',
        warehouseName: wh?.name || '',
        items: computedItems,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxableTotal: totals.taxableTotal,
        cgstTotal: totals.cgstTotal,
        sgstTotal: totals.sgstTotal,
        igstTotal: totals.igstTotal,
        roundOff: totals.roundOff,
        grandTotal: totals.grandTotal,
        paidAmount: effectivePaid,
        balanceDue,
        paymentMode,
        status,
        notes: notes.slice(0, 400),
      });
      setPrintInvoice(created);
      setCart([]);
      setPaidAmountInput('');
      setNotes('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="POS & GST Billing"
        subtitle={`Automatic ${taxMode === 'intra' ? 'CGST + SGST (Intra-State)' : 'IGST (Inter-State)'} tax engine · Works offline and syncs automatically.`}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Catalog Picker + Custom Line Entry */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#786D63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product name, SKU, barcode, or HSN..."
                className="pl-9"
              />
            </div>

            {categoryNames.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-[#C88A4B] text-[#0C0A09]'
                      : 'bg-[#211B16] text-[#A69B90] hover:text-[#F5EFE8]'
                  }`}
                >
                  All
                </button>
                {categoryNames.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selectedCategory === cat
                        ? 'bg-[#C88A4B] text-[#0C0A09]'
                        : 'bg-[#211B16] text-[#A69B90] hover:text-[#F5EFE8]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {filteredProducts.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8C8177] space-y-1">
                <p className="text-[#C5B9AD] font-medium">
                  {products.length === 0 ? 'No inventory products added yet' : 'No matching products'}
                </p>
                <p>Use the quick custom item entry below to bill immediately, or add SKUs in Inventory.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[360px] overflow-y-auto pr-1">
                {filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p)}
                    className="text-left p-3 rounded-md bg-[#110E0C] border border-[#2A211B] hover:border-[#C88A4B]/70 transition-colors cursor-pointer space-y-1"
                  >
                    <p className="text-sm font-medium text-[#F5EFE8] truncate">{p.name}</p>
                    <p className="text-[11px] text-[#786D63] font-mono truncate">
                      {p.sku} · HSN {p.hsnCode || '—'} · {p.gstRate}%
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm font-mono font-semibold text-[#D99B58] tabular-nums">
                        {formatINR(p.salePrice, false)}
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          p.totalStock <= p.reorderLevel ? 'text-[#E66B6B]' : 'text-[#8C8177]'
                        }`}
                      >
                        {p.totalStock} {p.unit}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Custom Item */}
          <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#F5EFE8]">Add Custom Line Item</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2">
                <Input
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Item or service description"
                />
              </div>
              <Input
                value={customHsn}
                onChange={(e) => setCustomHsn(e.target.value)}
                placeholder="HSN / SAC"
              />
              <Input
                type="number"
                min={0}
                value={customRate}
                onChange={(e) => setCustomRate(e.target.value)}
                placeholder="Rate (₹)"
              />
              <Select value={customGst} onChange={(e) => setCustomGst(e.target.value)}>
                {settings.taxSlabs.map((slab) => (
                  <option key={slab} value={slab}>
                    GST {slab}%
                  </option>
                ))}
              </Select>
              <Button variant="secondary" onClick={addCustomItem} disabled={!customName.trim() || !customRate}>
                <Plus className="w-4 h-4" />
                Add Item
              </Button>
            </div>
          </div>
        </div>

        {/* Right: Invoice Builder & Cart */}
        <div className="xl:col-span-7 bg-[#16120F] border border-[#2A211B] rounded-lg p-5 space-y-5">
          {/* Customer & Supply Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Customer">
              <Select value={customerId} onChange={(e) => handleCustomerChange(e.target.value)}>
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone || c.stateCode})
                  </option>
                ))}
              </Select>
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

            <Field label="Invoice Date">
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </Field>

            {!customerId && (
              <>
                <Field label="Buyer Name">
                  <Input value={walkInName} onChange={(e) => setWalkInName(e.target.value)} />
                </Field>
                <Field label="Phone">
                  <Input value={walkInPhone} onChange={(e) => setWalkInPhone(e.target.value)} placeholder="Mobile number" />
                </Field>
                <Field label="Buyer GSTIN (optional)">
                  <Input
                    value={walkInGstin}
                    onChange={(e) => setWalkInGstin(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="15-char GSTIN"
                    className="font-mono"
                  />
                </Field>
                <Field label="Buyer Address" className="sm:col-span-2 lg:col-span-2">
                  <Input
                    value={walkInAddress}
                    onChange={(e) => setWalkInAddress(e.target.value)}
                    placeholder="Billing address"
                  />
                </Field>
              </>
            )}

            {warehouses.length > 0 && (
              <Field label="Dispatch Warehouse">
                <Select value={effectiveWhId} onChange={(e) => setWarehouseId(e.target.value)}>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {/* Cart Items */}
          <div className="border-t border-[#241D17] pt-4">
            {computedItems.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#8C8177]">
                Select products on the left or add a custom line item to start billing.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#241D17] text-[#8C8177]">
                      <th className="py-2 text-left font-medium min-w-[150px]">Item</th>
                      <th className="py-2 px-1.5 text-right font-medium w-[68px]">Qty</th>
                      <th className="py-2 px-1.5 text-right font-medium w-[92px]">Rate</th>
                      <th className="py-2 px-1.5 text-right font-medium w-[66px]">Disc%</th>
                      <th className="py-2 px-1.5 text-right font-medium w-[78px]">GST%</th>
                      <th className="py-2 px-1.5 text-right font-medium w-[94px]">Total</th>
                      <th className="py-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E1814]">
                    {cart.map((line, idx) => {
                      const calc = computedItems[idx];
                      return (
                        <tr key={idx}>
                          <td className="py-2 pr-2">
                            <p className="font-medium text-[#F5EFE8] truncate max-w-[180px]">{line.name}</p>
                            <p className="text-[10px] font-mono text-[#786D63]">HSN {line.hsnCode || '—'}</p>
                          </td>
                          <td className="py-2 px-1">
                            <Input
                              type="number"
                              min={0.01}
                              step="any"
                              value={line.quantity}
                              onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) || 0 })}
                              className="!min-h-[34px] !px-2 text-right font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-1">
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              value={line.rate}
                              onChange={(e) => updateLine(idx, { rate: Number(e.target.value) || 0 })}
                              className="!min-h-[34px] !px-2 text-right font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-1">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={line.discountPercent}
                              onChange={(e) => updateLine(idx, { discountPercent: Number(e.target.value) || 0 })}
                              className="!min-h-[34px] !px-2 text-right font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-1">
                            <Select
                              value={line.gstRate}
                              onChange={(e) => updateLine(idx, { gstRate: Number(e.target.value) })}
                              className="!min-h-[34px] !px-1.5 font-mono tabular-nums"
                            >
                              {settings.taxSlabs.map((slab) => (
                                <option key={slab} value={slab}>
                                  {slab}%
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono tabular-nums font-medium text-[#F5EFE8]">
                            {formatINR(calc.lineTotal)}
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() => removeLine(idx)}
                              aria-label="Remove item"
                              className="p-1.5 text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Payment & Tax Summary */}
          <div className="border-t border-[#241D17] pt-4 grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-6 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Payment Mode">
                  <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}>
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="credit">Credit (Unpaid)</option>
                  </Select>
                </Field>
                <Field label="Amount Paid (₹)">
                  <Input
                    type="number"
                    min={0}
                    disabled={paymentMode === 'credit'}
                    value={paymentMode === 'credit' ? '0' : paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                    placeholder={String(totals.grandTotal)}
                    className="font-mono tabular-nums"
                  />
                </Field>
              </div>
              <Field label="Invoice Notes">
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery schedule, warranty note, or reference..."
                  className="!min-h-[64px]"
                />
              </Field>
            </div>

            <div className="md:col-span-6 bg-[#110E0C] border border-[#2A211B] rounded-md p-4 space-y-2 text-xs">
              <div className="flex justify-between text-[#A69B90]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(totals.subtotal)}</span>
              </div>
              {totals.discountTotal > 0 && (
                <div className="flex justify-between text-[#A69B90]">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatINR(totals.discountTotal)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#C5B9AD]">
                <span>Taxable Value</span>
                <span className="font-mono tabular-nums">{formatINR(totals.taxableTotal)}</span>
              </div>
              {taxMode === 'intra' ? (
                <>
                  <div className="flex justify-between text-[#A69B90]">
                    <span>CGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.cgstTotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#A69B90]">
                    <span>SGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.sgstTotal)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-[#A69B90]">
                  <span>IGST</span>
                  <span className="font-mono tabular-nums">{formatINR(totals.igstTotal)}</span>
                </div>
              )}
              {Math.abs(totals.roundOff) > 0.001 && (
                <div className="flex justify-between text-[#786D63]">
                  <span>Round Off</span>
                  <span className="font-mono tabular-nums">{formatINR(totals.roundOff)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#2A211B] pt-2 text-base font-semibold text-[#F5EFE8]">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums text-[#D99B58]">{formatINR(totals.grandTotal)}</span>
              </div>
              <div className="flex justify-between text-[#8C8177] pt-0.5">
                <span>Balance Due</span>
                <span className="font-mono tabular-nums">{formatINR(balanceDue)}</span>
              </div>
              {hsnSummary.length > 0 && (
                <p className="text-[11px] text-[#786D63] pt-1 border-t border-[#241D17]">
                  HSN groups: {hsnSummary.map((h) => `${h.hsnCode} (${h.gstRate}%)`).join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3 pt-2">
            {cart.length > 0 && (
              <Button variant="ghost" onClick={() => setCart([])}>
                Clear Cart
              </Button>
            )}
            <Button
              variant="primary"
              size="lg"
              onClick={handleCheckout}
              disabled={submitting || computedItems.length === 0}
            >
              {submitting ? <Check className="w-4 h-4" /> : <Printer className="w-4 h-4" />}
              {submitting ? 'Generating...' : 'Finalize & Print GST Invoice'}
            </Button>
          </div>
        </div>
      </div>

      <PrintDocumentModal
        payload={printInvoice ? fromInvoice(printInvoice) : null}
        settings={settings}
        onClose={() => setPrintInvoice(null)}
      />
    </div>
  );
}
