import { useState } from 'react';
import { Tags, Plus, Trash2, Pencil } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { AttributeType, Category, CategoryAttributeDef } from '../../types/erp';
import { makeDocId } from '../../lib/firebase';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, Textarea } from '../ui/Primitives';

export function CategoriesView() {
  const { settings, categories, products, saveCategory, deleteCategory } = useStore();
  const { isOwner } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultHsn, setDefaultHsn] = useState('');
  const [defaultGstRate, setDefaultGstRate] = useState(String(settings.taxSlabs[3] ?? 18));
  const [attributes, setAttributes] = useState<CategoryAttributeDef[]>([]);

  // New attribute inline builder
  const [attrLabel, setAttrLabel] = useState('');
  const [attrType, setAttrType] = useState<AttributeType>('text');
  const [attrOptions, setAttrOptions] = useState('');

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setDefaultHsn('');
    setDefaultGstRate(String(settings.taxSlabs[3] ?? 18));
    setAttributes([]);
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description || '');
    setDefaultHsn(cat.defaultHsn || '');
    setDefaultGstRate(String(cat.defaultGstRate));
    setAttributes(cat.attributes || []);
    setModalOpen(true);
  };

  const addAttr = () => {
    if (!attrLabel.trim()) return;
    const opts =
      attrType === 'select'
        ? attrOptions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    setAttributes((prev) => [
      ...prev.slice(0, 19),
      {
        id: makeDocId('attr'),
        label: attrLabel.trim(),
        type: attrType,
        options: opts,
        required: false,
      },
    ]);
    setAttrLabel('');
    setAttrOptions('');
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    await saveCategory(
      {
        name: name.trim(),
        description: description.trim(),
        defaultHsn: defaultHsn.trim(),
        defaultGstRate: Number(defaultGstRate) || 0,
        attributes,
      },
      editing?.id
    );
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Configurable Categories"
        subtitle="Expand into new showroom product lines over time with custom fields, default HSN codes, and GST rates."
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            New Category
          </Button>
        }
      />

      <SectionCard>
        {categories.length === 0 ? (
          <EmptyState
            icon={<Tags className="w-5 h-5" />}
            title="No product categories defined"
            description="Create categories such as Furniture, Lighting, Tiles, Hardware, or Electronics — and attach custom specification fields like Finish, Size, Wattage, or Warranty."
            actionLabel="Create First Category"
            onAction={openCreate}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {categories.map((cat) => {
              const count = products.filter((p) => p.categoryId === cat.id).length;
              return (
                <div key={cat.id} className="bg-[#110E0C] border border-[#2A211B] rounded-lg p-4 space-y-3 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-[#F5EFE8] truncate">{cat.name}</h3>
                      <p className="text-xs font-mono text-[#786D63]">
                        HSN {cat.defaultHsn || '—'} · GST {cat.defaultGstRate}%
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(cat)}
                        className="p-1.5 rounded hover:bg-[#211B16] text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => deleteCategory(cat.id)}
                          className="p-1.5 rounded hover:bg-[#2B1717] text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {cat.description && <p className="text-xs text-[#A69B90]">{cat.description}</p>}
                  <div className="mt-auto pt-3 border-t border-[#241D17] flex items-center justify-between text-xs text-[#8C8177]">
                    <span>{cat.attributes?.length || 0} custom fields</span>
                    <span className="font-mono text-[#D99B58]">{count} SKUs</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Create Product Category'}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!name.trim()}>
              Save Category
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category Name" required className="sm:col-span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lighting & Fixtures" />
            </Field>
            <Field label="Default HSN Code">
              <Input value={defaultHsn} onChange={(e) => setDefaultHsn(e.target.value)} placeholder="e.g. 9405" className="font-mono" />
            </Field>
            <Field label="Default GST Rate (%)">
              <Select value={defaultGstRate} onChange={(e) => setDefaultGstRate(e.target.value)}>
                {settings.taxSlabs.map((slab) => (
                  <option key={slab} value={slab}>
                    {slab}%
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Description">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="!min-h-[60px]" />
          </Field>

          <div className="border-t border-[#241D17] pt-4 space-y-3">
            <h4 className="text-xs font-semibold text-[#D99B58]">Custom Product Fields ({attributes.length}/20)</h4>
            {attributes.length > 0 && (
              <div className="divide-y divide-[#241D17] border border-[#2A211B] rounded-md bg-[#110E0C]">
                {attributes.map((a) => (
                  <div key={a.id} className="px-3 py-2 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-[#F5EFE8] font-medium">{a.label}</span>
                      <span className="text-[#786D63] ml-2">
                        {a.type}
                        {a.options?.length ? ` · ${a.options.join(', ')}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttributes((p) => p.filter((x) => x.id !== a.id))}
                      className="text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-5">
                <Input
                  value={attrLabel}
                  onChange={(e) => setAttrLabel(e.target.value)}
                  placeholder="Field name (e.g. Finish)"
                  className="!min-h-[36px] text-xs"
                />
              </div>
              <div className="col-span-4">
                <Select
                  value={attrType}
                  onChange={(e) => setAttrType(e.target.value as AttributeType)}
                  className="!min-h-[36px] text-xs"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="select">Dropdown</option>
                  <option value="boolean">Yes / No</option>
                </Select>
              </div>
              <div className="col-span-3">
                <Button variant="secondary" size="sm" className="w-full !min-h-[36px]" onClick={addAttr}>
                  Add
                </Button>
              </div>
              {attrType === 'select' && (
                <div className="col-span-12">
                  <Input
                    value={attrOptions}
                    onChange={(e) => setAttrOptions(e.target.value)}
                    placeholder="Comma-separated options (e.g. Matte Black, Walnut, Brass)"
                    className="!min-h-[36px] text-xs"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
