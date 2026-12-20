import { useMemo, useState } from 'react';
import { Boxes, Plus, Search, SlidersHorizontal, Download, Trash2, Pencil } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { Product } from '../../types/erp';
import { COMMON_UNITS, exportToCSV, formatINR, round2 } from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatusText, Textarea } from '../ui/Primitives';

export function InventoryView() {
  const { settings, products, categories, warehouses, saveProduct, adjustStock, deleteProduct } = useStore();
  const { isManagerOrOwner, isOwner } = useAuth();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [adjProduct, setAdjProduct] = useState<Product | null>(null);
  const [adjWhId, setAdjWhId] = useState('');
  const [adjDelta, setAdjDelta] = useState('');
  const [adjNote, setAdjNote] = useState('');

  // Form state
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [unit, setUnit] = useState('PCS');
  const [gstRate, setGstRate] = useState(String(settings.taxSlabs[3] ?? 18));
  const [costPrice, setCostPrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [openingWhId, setOpeningWhId] = useState('');
  const [openingQty, setOpeningQty] = useState('0');
  const [description, setDescription] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string | number | boolean>>({});

  const selectedCategory = categories.find((c) => c.id === categoryId);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => catFilter === 'all' || p.categoryId === catFilter)
      .filter((p) => !lowOnly || p.totalStock <= p.reorderLevel)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q) ||
          (p.hsnCode || '').toLowerCase().includes(q)
      );
  }, [products, search, catFilter, lowOnly]);

  const openCreate = () => {
    setEditing(null);
    setSku('');
    setBarcode('');
    setName('');
    setCategoryId(categories[0]?.id || '');
    setHsnCode(categories[0]?.defaultHsn || '');
    setUnit('PCS');
    setGstRate(String(categories[0]?.defaultGstRate ?? settings.taxSlabs[3] ?? 18));
    setCostPrice('');
    setSalePrice('');
    setMrp('');
    setReorderLevel('5');
    setOpeningWhId(warehouses[0]?.id || 'default');
    setOpeningQty('0');
    setDescription('');
    setAttrs({});
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setSku(p.sku);
    setBarcode(p.barcode || '');
    setName(p.name);
    setCategoryId(p.categoryId || '');
    setHsnCode(p.hsnCode || '');
    setUnit(p.unit);
    setGstRate(String(p.gstRate));
    setCostPrice(String(p.costPrice));
    setSalePrice(String(p.salePrice));
    setMrp(p.mrp != null ? String(p.mrp) : '');
    setReorderLevel(String(p.reorderLevel));
    setDescription(p.description || '');
    setAttrs(p.attributes || {});
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!sku.trim() || !name.trim()) return;
    const cat = categories.find((c) => c.id === categoryId);
    let stockByWarehouse: Record<string, number> = editing?.stockByWarehouse || {};
    let totalStock = editing?.totalStock ?? 0;

    if (!editing) {
      const whKey = openingWhId || warehouses[0]?.id || 'default';
      const qty = Math.max(0, Number(openingQty) || 0);
      stockByWarehouse = qty > 0 ? { [whKey]: qty } : {};
      totalStock = qty;
    }

    await saveProduct(
      {
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim(),
        name: name.trim(),
        categoryId: cat?.id || '',
        categoryName: cat?.name || '',
        hsnCode: hsnCode.trim(),
        unit,
        gstRate: Number(gstRate) || 0,
        costPrice: Math.max(0, round2(Number(costPrice) || 0)),
        salePrice: Math.max(0, round2(Number(salePrice) || 0)),
        mrp: mrp !== '' ? Math.max(0, round2(Number(mrp) || 0)) : undefined,
        reorderLevel: Math.max(0, Number(reorderLevel) || 0),
        totalStock,
        stockByWarehouse,
        attributes: attrs,
        description: description.trim(),
        active: true,
      },
      editing?.id
    );
    setModalOpen(false);
  };

  const handleAdjust = async () => {
    if (!adjProduct) return;
    const delta = Number(adjDelta);
    if (!Number.isFinite(delta) || delta === 0) return;
    const whId = adjWhId || warehouses[0]?.id || Object.keys(adjProduct.stockByWarehouse || {})[0] || 'default';
    await adjustStock({ product: adjProduct, warehouseId: whId, quantityDelta: delta, note: adjNote });
    setAdjProduct(null);
    setAdjDelta('');
    setAdjNote('');
  };

  const handleExport = () => {
    exportToCSV(
      'inventory-stock',
      ['SKU', 'Name', 'Category', 'HSN', 'Unit', 'GST%', 'Cost Price', 'Sale Price', 'Stock', 'Reorder Level'],
      filtered.map((p) => [
        p.sku,
        p.name,
        p.categoryName || '',
        p.hsnCode || '',
        p.unit,
        p.gstRate,
        p.costPrice,
        p.salePrice,
        p.totalStock,
        p.reorderLevel,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory & Stock"
        subtitle="Manage multi-category SKUs, HSN codes, GST slabs, custom attributes, and reorder alerts."
        action={
          <>
            {products.length > 0 && (
              <Button variant="secondary" onClick={handleExport}>
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            )}
            {isManagerOrOwner && (
              <Button variant="primary" onClick={openCreate}>
                <Plus className="w-4 h-4" />
                Add Product
              </Button>
            )}
          </>
        }
      />

      <SectionCard>
        {products.length === 0 ? (
          <EmptyState
            icon={<Boxes className="w-5 h-5" />}
            title="Your inventory is empty"
            description="Add your first showroom product with SKU, HSN code, GST slab, pricing, and opening warehouse stock. Custom category fields appear automatically."
            actionLabel={isManagerOrOwner ? 'Add First Product' : undefined}
            onAction={isManagerOrOwner ? openCreate : undefined}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#786D63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search SKU, barcode, name, or HSN..."
                  className="pl-9"
                />
              </div>
              <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="sm:w-48">
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                onClick={() => setLowOnly((v) => !v)}
                className={`px-3.5 py-2 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer min-h-[40px] ${
                  lowOnly
                    ? 'bg-[#362212] border-[#6E441A] text-[#E5A33E]'
                    : 'bg-[#110E0C] border-[#2E251E] text-[#A69B90] hover:text-[#F5EFE8]'
                }`}
              >
                Low Stock Only
              </button>
            </div>

            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Product</th>
                    <th className="py-2.5 text-left font-medium">Category</th>
                    <th className="py-2.5 text-left font-medium">HSN / GST</th>
                    <th className="py-2.5 text-right font-medium">Sale Price</th>
                    <th className="py-2.5 text-right font-medium">Stock</th>
                    <th className="py-2.5 text-left font-medium pl-4">Health</th>
                    {isManagerOrOwner && <th className="py-2.5 text-right font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {filtered.map((p) => {
                    const isOut = p.totalStock <= 0;
                    const isLow = p.totalStock <= p.reorderLevel;
                    return (
                      <tr key={p.id} className="hover:bg-[#1B1612]">
                        <td className="py-3 pr-3">
                          <p className="text-[#F5EFE8] font-medium truncate max-w-[220px]">{p.name}</p>
                          <p className="text-[11px] font-mono text-[#786D63]">{p.sku}</p>
                        </td>
                        <td className="py-3 text-xs text-[#A69B90]">{p.categoryName || '—'}</td>
                        <td className="py-3 text-xs font-mono text-[#A69B90] whitespace-nowrap">
                          {p.hsnCode || '—'} · {p.gstRate}%
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8] whitespace-nowrap">
                          {formatINR(p.salePrice)}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8] whitespace-nowrap">
                          {p.totalStock} {p.unit}
                        </td>
                        <td className="py-3 pl-4">
                          <StatusText
                            label={isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'In Stock'}
                            tone={isOut ? 'danger' : isLow ? 'warn' : 'ok'}
                          />
                        </td>
                        {isManagerOrOwner && (
                          <td className="py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjProduct(p);
                                  setAdjWhId(warehouses[0]?.id || Object.keys(p.stockByWarehouse || {})[0] || 'default');
                                  setAdjDelta('');
                                  setAdjNote('');
                                }}
                                title="Adjust Stock"
                                className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#D99B58] cursor-pointer"
                              >
                                <SlidersHorizontal className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(p)}
                                title="Edit Product"
                                className="p-1.5 rounded hover:bg-[#261E18] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => deleteProduct(p.id)}
                                  title="Delete Product"
                                  className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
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

      {/* Product Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.sku}` : 'Add New Product'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!sku.trim() || !name.trim()}>
              {editing ? 'Update Product' : 'Save Product'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Product Name" required className="sm:col-span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Teak Lounge Chair" />
            </Field>
            <Field label="SKU" required>
              <Input value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="e.g. FRN-001" className="font-mono" />
            </Field>
            <Field label="Category">
              <Select
                value={categoryId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCategoryId(id);
                  const c = categories.find((x) => x.id === id);
                  if (c && !editing) {
                    if (c.defaultHsn) setHsnCode(c.defaultHsn);
                    setGstRate(String(c.defaultGstRate));
                  }
                }}
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="HSN / SAC Code">
              <Input value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} placeholder="e.g. 9403" className="font-mono" />
            </Field>
            <Field label="Barcode">
              <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Optional barcode" className="font-mono" />
            </Field>
            <Field label="Unit">
              <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="GST Rate (%)">
              <Select value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
                {settings.taxSlabs.map((slab) => (
                  <option key={slab} value={slab}>
                    {slab}%
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reorder Level">
              <Input type="number" min={0} value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} className="font-mono" />
            </Field>
            <Field label="Cost Price (₹)" required>
              <Input type="number" min={0} value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className="font-mono" />
            </Field>
            <Field label="Selling Price (₹)" required>
              <Input type="number" min={0} value={salePrice} onChange={(e) => setSalePrice(e.target.value)} className="font-mono" />
            </Field>
            <Field label="MRP (₹)">
              <Input type="number" min={0} value={mrp} onChange={(e) => setMrp(e.target.value)} className="font-mono" />
            </Field>
            {!editing && (
              <>
                <Field label="Opening Stock Qty">
                  <Input type="number" min={0} value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} className="font-mono" />
                </Field>
                {warehouses.length > 0 && (
                  <Field label="Opening Warehouse" className="sm:col-span-2">
                    <Select value={openingWhId} onChange={(e) => setOpeningWhId(e.target.value)}>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </>
            )}
          </div>

          {/* Dynamic Category Custom Fields */}
          {selectedCategory && selectedCategory.attributes.length > 0 && (
            <div className="border-t border-[#241D17] pt-4 space-y-3">
              <h4 className="text-xs font-semibold text-[#D99B58]">
                {selectedCategory.name} Attributes
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {selectedCategory.attributes.map((def) => (
                  <Field key={def.id} label={def.label} required={def.required}>
                    {def.type === 'select' ? (
                      <Select
                        value={String(attrs[def.id] ?? '')}
                        onChange={(e) => setAttrs((p) => ({ ...p, [def.id]: e.target.value }))}
                      >
                        <option value="">Select...</option>
                        {(def.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </Select>
                    ) : def.type === 'boolean' ? (
                      <Select
                        value={String(Boolean(attrs[def.id]))}
                        onChange={(e) => setAttrs((p) => ({ ...p, [def.id]: e.target.value === 'true' }))}
                      >
                        <option value="false">No</option>
                        <option value="true">Yes</option>
                      </Select>
                    ) : (
                      <Input
                        type={def.type === 'number' ? 'number' : 'text'}
                        value={String(attrs[def.id] ?? '')}
                        onChange={(e) =>
                          setAttrs((p) => ({
                            ...p,
                            [def.id]: def.type === 'number' ? Number(e.target.value) : e.target.value,
                          }))
                        }
                      />
                    )}
                  </Field>
                ))}
              </div>
            </div>
          )}

          <Field label="Description / Specs">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="!min-h-[68px]" />
          </Field>
        </div>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal
        open={Boolean(adjProduct)}
        onClose={() => setAdjProduct(null)}
        title="Adjust Stock"
        subtitle={adjProduct ? `${adjProduct.name} (${adjProduct.sku})` : ''}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjProduct(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleAdjust} disabled={!adjDelta || Number(adjDelta) === 0}>
              Apply Adjustment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {warehouses.length > 0 && (
            <Field label="Warehouse">
              <Select value={adjWhId} onChange={(e) => setAdjWhId(e.target.value)}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({adjProduct?.stockByWarehouse?.[w.id] || 0} {adjProduct?.unit})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Quantity Change" hint="Use positive numbers to add stock, negative to deduct (e.g. -2 for damage).">
            <Input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              placeholder="e.g. 10 or -2"
              className="font-mono"
            />
          </Field>
          <Field label="Reason / Note">
            <Input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="Cycle count, damage, return..." />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
