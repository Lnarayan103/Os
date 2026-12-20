import { useMemo, useState } from 'react';
import { Wrench, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { WorkOrderPriority, WorkOrderStatus } from '../../types/erp';
import { formatINR, generateDocNumber, round2 } from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, PageHeader, SectionCard, Select, StatusText, Textarea } from '../ui/Primitives';

export function WorkOrdersView() {
  const { settings, workOrders, customers, products, saveWorkOrder, updateWorkOrderStatus, deleteWorkOrder } = useStore();
  const { isOwner } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [productId, setProductId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<WorkOrderPriority>('medium');
  const [materialCost, setMaterialCost] = useState('0');
  const [serviceCharge, setServiceCharge] = useState('0');
  const [gstRate, setGstRate] = useState(String(settings.taxSlabs[3] ?? 18));

  const filtered = useMemo(
    () => workOrders.filter((w) => statusFilter === 'all' || w.status === statusFilter),
    [workOrders, statusFilter]
  );

  const previewTotal = useMemo(() => {
    const sub = Math.max(0, Number(materialCost) || 0) + Math.max(0, Number(serviceCharge) || 0);
    return round2(sub * (1 + (Number(gstRate) || 0) / 100));
  }, [materialCost, serviceCharge, gstRate]);

  const handleSave = async () => {
    if (!customerName.trim() || !title.trim()) return;
    const prod = products.find((p) => p.id === productId);
    await saveWorkOrder({
      woNo: generateDocNumber(settings.woPrefix || 'WO', workOrders.length),
      customerId: customerId || undefined,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      title: title.trim(),
      description: description.trim(),
      productId: prod?.id || '',
      productName: prod?.name || '',
      invoiceNo: invoiceNo.trim(),
      assignedTo: assignedTo.trim(),
      dueDate,
      priority,
      materialCost: Math.max(0, Number(materialCost) || 0),
      serviceCharge: Math.max(0, Number(serviceCharge) || 0),
      gstRate: Math.max(0, Number(gstRate) || 0),
      totalCost: previewTotal,
      status: 'open',
    });
    setModalOpen(false);
    setTitle('');
    setDescription('');
    setMaterialCost('0');
    setServiceCharge('0');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Work Orders & Job Cards"
        subtitle="Track assembly, customization, delivery installation, and repair jobs."
        action={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            <Plus className="w-4 h-4" />
            New Work Order
          </Button>
        }
      />

      <SectionCard>
        {workOrders.length === 0 ? (
          <EmptyState
            icon={<Wrench className="w-5 h-5" />}
            title="No work orders scheduled"
            description="Create job cards for installations, custom fabrication, or service requests with technician assignment and GST cost totals."
            actionLabel="Create First Work Order"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-1 bg-[#110E0C] border border-[#2A211B] rounded-md p-1 w-fit overflow-x-auto">
              {['all', 'open', 'in_progress', 'completed', 'cancelled'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded text-xs font-medium capitalize whitespace-nowrap cursor-pointer ${
                    statusFilter === st ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Job No.</th>
                    <th className="py-2.5 text-left font-medium">Task &amp; Customer</th>
                    <th className="py-2.5 text-left font-medium">Assignee</th>
                    <th className="py-2.5 text-left font-medium">Due</th>
                    <th className="py-2.5 text-right font-medium">Estimate</th>
                    <th className="py-2.5 text-left font-medium pl-4">Status</th>
                    <th className="py-2.5 text-right font-medium">Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {filtered.map((wo) => (
                    <tr key={wo.id} className="hover:bg-[#1B1612]">
                      <td className="py-3 font-mono text-xs text-[#F5EFE8] whitespace-nowrap">{wo.woNo}</td>
                      <td className="py-3">
                        <p className="text-[#F5EFE8] font-medium truncate max-w-[220px]">{wo.title}</p>
                        <p className="text-xs text-[#786D63]">{wo.customerName} · {wo.priority} priority</p>
                      </td>
                      <td className="py-3 text-xs text-[#A69B90]">{wo.assignedTo || 'Unassigned'}</td>
                      <td className="py-3 text-xs text-[#8C8177] whitespace-nowrap">{wo.dueDate || '—'}</td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#F5EFE8]">
                        {formatINR(wo.totalCost)}
                      </td>
                      <td className="py-3 pl-4">
                        <StatusText
                          label={wo.status.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase())}
                          tone={
                            wo.status === 'completed'
                              ? 'ok'
                              : wo.status === 'in_progress'
                                ? 'accent'
                                : wo.status === 'open'
                                  ? 'warn'
                                  : 'neutral'
                          }
                        />
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Select
                            value={wo.status}
                            onChange={(e) => updateWorkOrderStatus(wo.id, e.target.value as WorkOrderStatus)}
                            className="!min-h-[30px] !py-0.5 !px-2 text-[11px] w-[112px]"
                          >
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                          </Select>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => deleteWorkOrder(wo.id)}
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
        title="New Work Order"
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSave} disabled={!customerName.trim() || !title.trim()}>
              Create Job Card
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <Field label="Job Title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Dining table installation" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Select Customer">
              <Select
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  const c = customers.find((x) => x.id === id);
                  if (c) {
                    setCustomerName(c.name);
                    setCustomerPhone(c.phone);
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
            <Field label="Phone">
              <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            </Field>
            <Field label="Linked Product">
              <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">None</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Assigned Technician">
              <Input value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} placeholder="Staff name" />
            </Field>
            <Field label="Due Date">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label="Priority">
              <Select value={priority} onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </Field>
            <Field label="Ref Invoice No.">
              <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="font-mono" />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Material (₹)">
              <Input type="number" min={0} value={materialCost} onChange={(e) => setMaterialCost(e.target.value)} className="font-mono" />
            </Field>
            <Field label="Service (₹)">
              <Input type="number" min={0} value={serviceCharge} onChange={(e) => setServiceCharge(e.target.value)} className="font-mono" />
            </Field>
            <Field label="GST %">
              <Select value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
                {settings.taxSlabs.map((slab) => (
                  <option key={slab} value={slab}>
                    {slab}%
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="text-right text-xs text-[#A69B90]">
            Total incl. GST: <span className="font-mono font-semibold text-[#D99B58]">{formatINR(previewTotal)}</span>
          </p>
          <Field label="Scope & Notes">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="!min-h-[68px]" />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
