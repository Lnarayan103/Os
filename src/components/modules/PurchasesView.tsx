import { useMemo, useState } from 'react';
import { Truck, Plus, PackageCheck, Printer, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { PurchaseOrder, TaxMode } from '../../types/erp';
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
import { fromPurchaseOrder, PrintDocumentModal } from '../print/PrintDocument';

interface PLine {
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

export function PurchasesView() {
  const {
    settings,
    purchaseOrders,
    suppliers,
    warehouses,
    products,
    savePurchaseOrder,
    receivePurchaseOrder,
    deletePurchaseOrder,
    saveSupplier,
    deleteSupplier,
  } = useStore();
  const { isOwner } = useAuth();

  const [tab, setTab] = useState<'orders' | 'suppliers'>('orders');
  const [poModal, setPoModal] = useState(false);
  const [supModal, setSupModal] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [grnQty, setGrnQty] = useState<Record<number, number>>({});
  const [printing, setPrinting] = useState<PurchaseOrder | null>(null);

  // PO Form
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierStateCode, setSupplierStateCode] = useState(settings.stateCode || '27');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PLine[]>([
    { name: '', hsnCode: '', unit: 'PCS', quantity: 1, rate: 0, discountPercent: 0, gstRate: 18 },
  ]);

  // Supplier Form
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supStateCode, setSupStateCode] = useState(settings.stateCode || '27');
  const [supGstin, setSupGstin] = useState('');

  const taxMode: TaxMode =
    !settings.stateCode || supplierStateCode === settings.stateCode ? 'intra' : 'inter';

  const computedLines = useMemo(() => lines.map((l) => computeLineItem(l, taxMode)), [lines, taxMode]);
  const totals = useMemo(() => computeDocumentTotals(computedLines), [computedLines]);

  const openNewPo = () => {
    setSupplierId(suppliers[0]?.id || '');
    setSupplierName(suppliers[0]?.name || '');
    setSupplierGstin(suppliers[0]?.gstin || '');
    setSupplierStateCode(suppliers[0]?.stateCode || settings.stateCode || '27');
    setWarehouseId(warehouses[0]?.id || 'default');
    setExpectedDate('');
    setNotes('');
    setLines([{ name: '', hsnCode: '', unit: 'PCS', quantity: 1, rate: 0, discountPercent: 0, gstRate: 18 }]);
    setPoModal(true);
  };

  const handleSavePo = async () => {
    const validItems = computedLines.filter((l) => l.name.trim()).map((l) => ({ ...l, receivedQty: 0 }));
    if (!supplierName.trim() || validItems.length === 0) return;
    const t = computeDocumentTotals(validItems);
    const wh = warehouses.find((w) => w.id === warehouseId);
    await savePurchaseOrder({
      poNo: generateDocNumber(settings.poPrefix || 'PO', purchaseOrders.length),
      poDate: todayISO(),
      expectedDate,
      supplierId: supplierId || undefined,
      supplierName: supplierName.trim(),
      supplierGstin: supplierGstin.toUpperCase(),
      supplierStateCode,
      warehouseId: wh?.id || warehouseId || 'default',
      warehouseName: wh?.name || 'Main Location',
      taxMode,
      items: validItems,
      subtotal: t.subtotal,
      taxableTotal: t.taxableTotal,
      cgstTotal: t.cgstTotal,
      sgstTotal: t.sgstTotal,
      igstTotal: t.igstTotal,
      grandTotal: t.grandTotal,
      status: 'ordered',
      notes,
    });
    setPoModal(false);
  };

  const handleSaveSupplier = async () => {
    if (!supName.trim()) return;
    await saveSupplier({
      name: supName.trim(),
      contactPerson: supContact.trim(),
      phone: supPhone.trim(),
      email: supEmail.trim(),
      address: supAddress.trim(),
      state: getStateName(supStateCode),
      stateCode: supStateCode,
      gstin: supGstin.trim().toUpperCase(),
      payableBalance: 0,
    });
    setSupModal(false);
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupEmail('');
    setSupAddress('');
    setSupGstin('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Orders & Suppliers"
        subtitle="Issue vendor POs and receive deliveries straight into warehouse inventory."
        action={
          <>
            <Button variant="secondary" onClick={() => setSupModal(true)}>
              <Plus className="w-4 h-4" />
              Add Supplier
            </Button>
            <Button variant="primary" onClick={openNewPo}>
              <Plus className="w-4 h-4" />
              New Purchase Order
            </Button>
          </>
        }
      />

      <div className="flex items-center gap-1 bg-[#16120F] border border-[#2A211B] rounded-md p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`px-4 py-1.5 rounded text-xs font-medium cursor-pointer ${
            tab === 'orders' ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
          }`}
        >
          Purchase Orders ({purchaseOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('suppliers')}
          className={`px-4 py-1.5 rounded text-xs font-medium cursor-pointer ${
            tab === 'suppliers' ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
          }`}
        >
          Suppliers ({suppliers.length})
        </button>
      </div>

      <SectionCard>
        {tab === 'orders' ? (
          purchaseOrders.length === 0 ? (
            <EmptyState
              icon={<Truck className="w-5 h-5" />}
              title="No purchase orders created yet"
              description="Issue purchase orders to vendors and record Goods Receipts to automatically replenish stock and track payables."
              actionLabel="Create First PO"
              onAction={openNewPo}
            />
          ) : (
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">PO Number</th>
                    <th className="py-2.5 text-left font-medium">Supplier</th>
                    <th className="py-2.5 text-left font-medium">Warehouse</th>
                    <th className="py-2.5 text-right font-medium">Total</th>
                    <th className="py-2.5 text-left font-medium pl-4">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {purchaseOrders.map((po) => (
                    <tr key={po.id} className="hover:bg-[#1B1612]">
                      <td className="py-3 font-mono text-xs text-[#F5EFE8]">{po.poNo}</td>
                      <td className="py-3 text-[#C5B9AD]">{po.supplierName}</td>
                      <td className="py-3 text-xs text-[#8C8177]">{po.warehouseName || '—'}</td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8]">
                        {formatINR(po.grandTotal)}
                      </td>
                      <td className="py-3 pl-4">
                        <StatusText
                          label={po.status.charAt(0).toUpperCase() + po.status.slice(1)}
                          tone={
                            po.status === 'received'
                              ? 'ok'
                              : po.status === 'partial'
                                ? 'warn'
                                : po.status === 'ordered'
                                  ? 'accent'
                                  : 'neutral'
                          }
                        />
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPrinting(po)}
                            className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                            title="Print PO"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {po.status !== 'received' && po.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setGrnPo(po);
                                const init: Record<number, number> = {};
                                po.items.forEach((it, idx) => {
                                  init[idx] = Math.max(0, it.quantity - (it.receivedQty || 0));
                                });
                                setGrnQty(init);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B2B22] text-[#48C288] text-xs font-medium cursor-pointer"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              Receive
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => deletePurchaseOrder(po.id)}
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
          )
        ) : suppliers.length === 0 ? (
          <EmptyState
            icon={<Truck className="w-5 h-5" />}
            title="No suppliers added yet"
            description="Maintain vendor GST details and payable balances to streamline purchasing."
            actionLabel="Add First Supplier"
            onAction={() => setSupModal(true)}
          />
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                  <th className="py-2.5 text-left font-medium">Supplier</th>
                  <th className="py-2.5 text-left font-medium">Phone</th>
                  <th className="py-2.5 text-left font-medium">GSTIN</th>
                  <th className="py-2.5 text-right font-medium">Payable</th>
                  {isOwner && <th className="py-2.5 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1814]">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-[#1B1612]">
                    <td className="py-3 text-[#F5EFE8] font-medium">{s.name}</td>
                    <td className="py-3 text-xs text-[#A69B90]">{s.phone || '—'}</td>
                    <td className="py-3 text-xs font-mono text-[#A69B90]">{s.gstin || '—'}</td>
                    <td className="py-3 text-right font-mono tabular-nums text-[#E5A33E]">
                      {formatINR(s.payableBalance)}
                    </td>
                    {isOwner && (
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => deleteSupplier(s.id)}
                          className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* New PO Modal */}
      <Modal
        open={poModal}
        onClose={() => setPoModal(false)}
        title="Create Purchase Order"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPoModal(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSavePo} disabled={!supplierName.trim()}>
              Issue PO
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Supplier Master">
              <Select
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const s = suppliers.find((x) => x.id === id);
                  if (s) {
                    setSupplierName(s.name);
                    setSupplierGstin(s.gstin || '');
                    setSupplierStateCode(s.stateCode || settings.stateCode);
                  }
                }}
              >
                <option value="">Manual entry</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Supplier Name" required>
              <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
            </Field>
            <Field label="Destination Warehouse">
              <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {warehouses.length === 0 ? (
                  <option value="default">Main Location</option>
                ) : (
                  warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))
                )}
              </Select>
            </Field>
            <Field label="Supplier GSTIN">
              <Input
                value={supplierGstin}
                onChange={(e) => setSupplierGstin(e.target.value.toUpperCase())}
                maxLength={15}
                className="font-mono"
              />
            </Field>
            <Field label="Supplier State">
              <Select value={supplierStateCode} onChange={(e) => setSupplierStateCode(e.target.value)}>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Expected Delivery">
              <Input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-medium text-[#C5B9AD]">Order Items</h4>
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
                <div className="col-span-12 sm:col-span-5 space-y-1">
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
                                    rate: prod.costPrice,
                                    gstRate: prod.gstRate,
                                  }
                                : l
                            )
                          );
                        }
                      }}
                      className="!min-h-[32px] text-xs"
                    >
                      <option value="">Link SKU (optional)</option>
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
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((p) => p.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) || 0 } : l)))
                    }
                    className="!min-h-[34px] text-xs text-right font-mono"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <Input
                    type="number"
                    min={0}
                    value={line.rate}
                    onChange={(e) =>
                      setLines((p) => p.map((l, i) => (i === idx ? { ...l, rate: Number(e.target.value) || 0 } : l)))
                    }
                    placeholder="Cost"
                    className="!min-h-[34px] text-xs text-right font-mono"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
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

          <div className="flex flex-col sm:flex-row justify-between gap-4 border-t border-[#241D17] pt-4">
            <Field label="Notes" className="flex-1">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="!min-h-[56px]" />
            </Field>
            <div className="text-right space-y-1 text-xs min-w-[180px] self-end">
              <p className="text-[#8C8177]">
                Taxable: <span className="font-mono text-[#F5EFE8]">{formatINR(totals.taxableTotal)}</span>
              </p>
              <p className="text-base font-semibold font-mono text-[#D99B58]">{formatINR(totals.grandTotal)}</p>
            </div>
          </div>
        </div>
      </Modal>

      {/* Goods Receipt Modal */}
      <Modal
        open={Boolean(grnPo)}
        onClose={() => setGrnPo(null)}
        title="Receive Goods (GRN)"
        subtitle={grnPo ? `${grnPo.poNo} · Adds received quantity to ${grnPo.warehouseName || 'warehouse'}` : ''}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setGrnPo(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!grnPo) return;
                await receivePurchaseOrder(grnPo, grnQty);
                setGrnPo(null);
              }}
            >
              Confirm Receipt
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {grnPo?.items.map((it, idx) => {
            const remaining = Math.max(0, it.quantity - (it.receivedQty || 0));
            return (
              <div key={idx} className="flex items-center justify-between gap-4 p-3 rounded-md bg-[#110E0C] border border-[#241D17]">
                <div className="min-w-0">
                  <p className="text-sm text-[#F5EFE8] truncate">{it.name}</p>
                  <p className="text-xs text-[#786D63] font-mono">
                    Ordered {it.quantity} · Received {it.receivedQty || 0} · Remaining {remaining}
                  </p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={remaining}
                  value={grnQty[idx] ?? 0}
                  onChange={(e) => setGrnQty((p) => ({ ...p, [idx]: Number(e.target.value) || 0 }))}
                  className="w-24 text-right font-mono"
                />
              </div>
            );
          })}
        </div>
      </Modal>

      {/* Supplier Modal */}
      <Modal
        open={supModal}
        onClose={() => setSupModal(false)}
        title="Add Supplier"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSupModal(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveSupplier} disabled={!supName.trim()}>
              Save Supplier
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Supplier / Company Name" required>
            <Input value={supName} onChange={(e) => setSupName(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Contact Person">
              <Input value={supContact} onChange={(e) => setSupContact(e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
            </Field>
          </div>
          <Field label="Email">
            <Input type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} />
          </Field>
          <Field label="GSTIN">
            <Input
              value={supGstin}
              onChange={(e) => setSupGstin(e.target.value.toUpperCase())}
              maxLength={15}
              className="font-mono"
            />
          </Field>
          <Field label="State">
            <Select value={supStateCode} onChange={(e) => setSupStateCode(e.target.value)}>
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} - {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Address">
            <Input value={supAddress} onChange={(e) => setSupAddress(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <PrintDocumentModal
        payload={printing ? fromPurchaseOrder(printing) : null}
        settings={settings}
        onClose={() => setPrinting(null)}
      />
    </div>
  );
}
