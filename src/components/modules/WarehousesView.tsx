import { useState } from 'react';
import { Warehouse as WarehouseIcon, Plus, ArrowLeftRight, Trash2, Pencil } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { Warehouse, WarehouseType } from '../../types/erp';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatusText } from '../ui/Primitives';

export function WarehousesView() {
  const { warehouses, products, stockMovements, saveWarehouse, deleteWarehouse, transferStock } = useStore();
  const { isOwner } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<WarehouseType>('showroom');
  const [address, setAddress] = useState('');
  const [managerName, setManagerName] = useState('');
  const [phone, setPhone] = useState('');

  // Stock transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [trProductId, setTrProductId] = useState('');
  const [trFrom, setTrFrom] = useState('');
  const [trTo, setTrTo] = useState('');
  const [trQty, setTrQty] = useState('');
  const [trNote, setTrNote] = useState('');

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode('');
    setType('showroom');
    setAddress('');
    setManagerName('');
    setPhone('');
    setModalOpen(true);
  };

  const openEdit = (w: Warehouse) => {
    setEditing(w);
    setName(w.name);
    setCode(w.code);
    setType(w.type);
    setAddress(w.address || '');
    setManagerName(w.managerName || '');
    setPhone(w.phone || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !code.trim()) return;
    await saveWarehouse(
      {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        type,
        address: address.trim(),
        managerName: managerName.trim(),
        phone: phone.trim(),
        active: true,
      },
      editing?.id
    );
    setModalOpen(false);
  };

  const handleTransfer = async () => {
    const product = products.find((p) => p.id === trProductId);
    const qty = Number(trQty);
    if (!product || !trFrom || !trTo || trFrom === trTo || !Number.isFinite(qty) || qty <= 0) return;
    await transferStock({ product, fromWarehouseId: trFrom, toWarehouseId: trTo, quantity: qty, note: trNote });
    setTransferOpen(false);
    setTrQty('');
    setTrNote('');
  };

  const getWhName = (id?: string) => warehouses.find((w) => w.id === id)?.name || id || '—';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Warehouses & Transfers"
        subtitle="Track stock across showrooms, godowns, and transit hubs with full movement history."
        action={
          <>
            {warehouses.length >= 2 && products.length > 0 && (
              <Button
                variant="secondary"
                onClick={() => {
                  setTrProductId(products[0].id);
                  setTrFrom(warehouses[0].id);
                  setTrTo(warehouses[1].id);
                  setTransferOpen(true);
                }}
              >
                <ArrowLeftRight className="w-4 h-4" />
                Transfer Stock
              </Button>
            )}
            <Button variant="primary" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              Add Warehouse
            </Button>
          </>
        }
      />

      <SectionCard title="Locations">
        {warehouses.length === 0 ? (
          <EmptyState
            icon={<WarehouseIcon className="w-5 h-5" />}
            title="No locations configured yet"
            description="Add your main showroom floor and storage warehouses to track item-level availability and inter-warehouse transfers."
            actionLabel="Add First Location"
            onAction={openCreate}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {warehouses.map((w) => {
              const totalUnits = products.reduce((s, p) => s + Math.max(0, p.stockByWarehouse?.[w.id] || 0), 0);
              const skuCount = products.filter((p) => (p.stockByWarehouse?.[w.id] || 0) > 0).length;
              return (
                <div key={w.id} className="bg-[#110E0C] border border-[#2A211B] rounded-lg p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-[#F5EFE8] truncate">{w.name}</p>
                      <p className="text-xs text-[#786D63] font-mono">
                        {w.code} · {w.type.charAt(0).toUpperCase() + w.type.slice(1)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(w)}
                        className="p-1.5 rounded hover:bg-[#211B16] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => deleteWarehouse(w.id)}
                          className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {w.address && <p className="text-xs text-[#A69B90]">{w.address}</p>}
                  <div className="pt-2 border-t border-[#241D17] flex items-center justify-between text-xs">
                    <span className="text-[#8C8177]">{skuCount} active SKUs</span>
                    <span className="font-mono font-semibold text-[#D99B58] tabular-nums">{totalUnits} units</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Stock Movement Ledger" subtitle="Immutable log of sales, purchases, adjustments, and transfers.">
        {stockMovements.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#8C8177]">No stock movements logged yet.</p>
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                  <th className="py-2.5 text-left font-medium">Type</th>
                  <th className="py-2.5 text-left font-medium">Product</th>
                  <th className="py-2.5 text-left font-medium">Route</th>
                  <th className="py-2.5 text-right font-medium">Qty</th>
                  <th className="py-2.5 text-left font-medium pl-4">Reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1814]">
                {stockMovements.slice(0, 40).map((m) => (
                  <tr key={m.id} className="hover:bg-[#1B1612]">
                    <td className="py-2.5">
                      <StatusText
                        label={m.type.charAt(0).toUpperCase() + m.type.slice(1)}
                        tone={
                          m.type === 'purchase' || m.type === 'opening'
                            ? 'ok'
                            : m.type === 'sale'
                              ? 'accent'
                              : m.type === 'transfer'
                                ? 'warn'
                                : 'neutral'
                        }
                      />
                    </td>
                    <td className="py-2.5">
                      <p className="text-[#F5EFE8] truncate max-w-[200px]">{m.productName}</p>
                      <p className="text-[11px] font-mono text-[#786D63]">{m.sku}</p>
                    </td>
                    <td className="py-2.5 text-xs text-[#A69B90]">
                      {m.type === 'transfer'
                        ? `${getWhName(m.fromWarehouseId)} → ${getWhName(m.toWarehouseId)}`
                        : m.toWarehouseId
                          ? getWhName(m.toWarehouseId)
                          : m.fromWarehouseId
                            ? getWhName(m.fromWarehouseId)
                            : '—'}
                    </td>
                    <td
                      className={`py-2.5 text-right font-mono tabular-nums ${
                        m.quantityDelta < 0 ? 'text-[#E66B6B]' : 'text-[#48C288]'
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2.5 pl-4 text-xs font-mono text-[#8C8177]">{m.referenceNo || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Location' : 'Add Showroom / Warehouse'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!name.trim() || !code.trim()}>
              Save Location
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <Field label="Location Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Main Showroom" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code" required>
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. SH-01" className="font-mono" />
            </Field>
            <Field label="Type">
              <Select value={type} onChange={(e) => setType(e.target.value as WarehouseType)}>
                <option value="showroom">Showroom</option>
                <option value="warehouse">Warehouse</option>
                <option value="transit">Transit</option>
              </Select>
            </Field>
          </div>
          <Field label="Address">
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Manager">
              <Input value={managerName} onChange={(e) => setManagerName(e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Inter-Warehouse Stock Transfer"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTransferOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleTransfer}
              disabled={!trProductId || !trFrom || !trTo || trFrom === trTo || !Number(trQty)}
            >
              Execute Transfer
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <Field label="Product" required>
            <Select value={trProductId} onChange={(e) => setTrProductId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.totalStock} {p.unit})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From Warehouse" required>
            <Select value={trFrom} onChange={(e) => setTrFrom(e.target.value)}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="To Warehouse" required>
            <Select value={trTo} onChange={(e) => setTrTo(e.target.value)}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Quantity" required>
            <Input type="number" min={1} value={trQty} onChange={(e) => setTrQty(e.target.value)} className="font-mono" />
          </Field>
          <Field label="Note">
            <Input value={trNote} onChange={(e) => setTrNote(e.target.value)} placeholder="Restock showroom floor" />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
