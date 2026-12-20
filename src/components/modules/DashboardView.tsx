import { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ArrowRight, ReceiptText, AlertTriangle, CheckCircle2, Circle } from 'lucide-react';
import type { AppRoute } from '../../types/erp';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { formatCompactINR, formatINR, round2 } from '../../lib/gst';
import { Button, PageHeader, SectionCard, StatTile, StatusText } from '../ui/Primitives';

export function DashboardView({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const {
    settingsConfigured,
    categories,
    warehouses,
    products,
    customers,
    invoices,
    workOrders,
    ledgerEntries,
  } = useStore();
  const { isOwner, isManagerOrOwner } = useAuth();

  const metrics = useMemo(() => {
    const activeInvoices = invoices.filter((i) => i.status !== 'cancelled');
    const totalSales = round2(activeInvoices.reduce((s, i) => s + (i.grandTotal || 0), 0));
    const totalReceivables = round2(activeInvoices.reduce((s, i) => s + (i.balanceDue || 0), 0));
    const gstOutput = round2(
      activeInvoices.reduce((s, i) => s + (i.cgstTotal || 0) + (i.sgstTotal || 0) + (i.igstTotal || 0), 0)
    );
    const lowStock = products.filter((p) => p.active && p.totalStock <= p.reorderLevel);
    const stockValue = round2(products.reduce((s, p) => s + Math.max(0, p.totalStock) * (p.costPrice || 0), 0));
    const openWorkOrders = workOrders.filter((w) => w.status === 'open' || w.status === 'in_progress').length;
    const totalExpenses = round2(
      ledgerEntries.filter((l) => l.type === 'expense' || l.type === 'payment').reduce((s, l) => s + l.amount, 0)
    );

    // Revenue trend by date
    const byDate = new Map<string, number>();
    for (const inv of activeInvoices) {
      byDate.set(inv.invoiceDate, round2((byDate.get(inv.invoiceDate) || 0) + inv.grandTotal));
    }
    const salesTrend = Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, amount]) => ({ date: date.slice(5), amount }));

    // Payment mode breakdown
    const payMap = new Map<string, number>();
    for (const inv of activeInvoices) {
      const label = inv.paymentMode.toUpperCase();
      payMap.set(label, round2((payMap.get(label) || 0) + inv.grandTotal));
    }
    const paymentMix = Array.from(payMap.entries()).map(([mode, amount]) => ({ mode, amount }));

    const recentInvoices = [...invoices]
      .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''))
      .slice(0, 6);

    return {
      activeCount: activeInvoices.length,
      totalSales,
      totalReceivables,
      gstOutput,
      lowStock,
      stockValue,
      openWorkOrders,
      totalExpenses,
      salesTrend,
      paymentMix,
      recentInvoices,
    };
  }, [invoices, ledgerEntries, products, workOrders]);

  const setupSteps = [
    { done: settingsConfigured, label: 'Business GST profile', route: 'settings' as AppRoute, show: isOwner },
    { done: warehouses.length > 0, label: 'Add showroom / warehouse', route: 'warehouses' as AppRoute, show: isManagerOrOwner },
    { done: categories.length > 0, label: 'Create product category', route: 'categories' as AppRoute, show: isManagerOrOwner },
    { done: products.length > 0, label: 'Add inventory product', route: 'inventory' as AppRoute, show: true },
    { done: customers.length > 0, label: 'Add customer profile', route: 'customers' as AppRoute, show: true },
    { done: invoices.length > 0, label: 'Create first GST invoice', route: 'pos' as AppRoute, show: true },
  ].filter((s) => s.show);

  const pendingSetupCount = setupSteps.filter((s) => !s.done).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Executive Overview"
        subtitle="Live sales, GST liabilities, inventory health, and open showroom operations."
        action={
          <>
            <Button variant="secondary" onClick={() => onNavigate('reports')}>
              View Reports
            </Button>
            <Button variant="primary" onClick={() => onNavigate('pos')}>
              Open POS Billing
            </Button>
          </>
        }
      />

      {/* Setup Checklist (inline, non-blocking, vanishes once setup complete) */}
      {pendingSetupCount > 0 && invoices.length === 0 && (
        <SectionCard
          title="Workspace Setup"
          subtitle={`${setupSteps.length - pendingSetupCount} of ${setupSteps.length} steps complete — starting fresh with zero preloaded records.`}
        >
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {setupSteps.map((step) => (
              <button
                key={step.label}
                type="button"
                onClick={() => onNavigate(step.route)}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-[#2A211B] bg-[#110E0C] hover:border-[#4A3A2D] hover:bg-[#1B1612] text-left transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-sm min-w-0">
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-[#48C288] shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#6E6359] shrink-0" />
                  )}
                  <span className={`truncate ${step.done ? 'text-[#8C8177] line-through' : 'text-[#F5EFE8]'}`}>
                    {step.label}
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#786D63] shrink-0" />
              </button>
            ))}
          </div>
        </SectionCard>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatTile
          label="Total Sales Revenue"
          value={formatINR(metrics.totalSales, false)}
          meta={`${metrics.activeCount} active invoices`}
          tone="accent"
          onClick={() => onNavigate('invoices')}
        />
        <StatTile
          label="Output GST Collected"
          value={formatINR(metrics.gstOutput, false)}
          meta="CGST + SGST + IGST"
          onClick={() => onNavigate('reports')}
        />
        <StatTile
          label="Customer Receivables"
          value={formatINR(metrics.totalReceivables, false)}
          meta={`${customers.length} customers registered`}
          tone={metrics.totalReceivables > 0 ? 'warn' : 'default'}
          onClick={() => onNavigate('customers')}
        />
        <StatTile
          label="Inventory Valuation"
          value={formatINR(metrics.stockValue, false)}
          meta={`${products.length} SKUs · ${metrics.lowStock.length} low stock`}
          tone={metrics.lowStock.length > 0 ? 'danger' : 'ok'}
          onClick={() => onNavigate('inventory')}
        />
      </div>

      {/* Charts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SectionCard
          title="Sales Revenue Trend"
          subtitle="Daily invoice totals across active GST bills."
          className="lg:col-span-8"
        >
          {metrics.salesTrend.length === 0 ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-medium text-[#C5B9AD]">No sales data yet</p>
              <p className="text-xs text-[#786D63] mt-1 max-w-sm">
                Create your first GST invoice in POS Billing to plot live revenue trends.
              </p>
              <Button variant="secondary" size="sm" className="mt-4" onClick={() => onNavigate('pos')}>
                Create First Invoice
              </Button>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.salesTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="bronzeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C88A4B" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#C88A4B" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#241D17" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" stroke="#786D63" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis
                    stroke="#786D63"
                    tick={{ fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCompactINR(Number(v))}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1B1612',
                      border: '1px solid #382D24',
                      borderRadius: '6px',
                      color: '#F5EFE8',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [formatINR(Number(val)), 'Revenue']}
                  />
                  <Area type="monotone" dataKey="amount" stroke="#D99B58" strokeWidth={2} fill="url(#bronzeFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Payment Mode Mix"
          subtitle="Breakdown by settlement method."
          className="lg:col-span-4"
        >
          {metrics.paymentMix.length === 0 ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-medium text-[#C5B9AD]">No payments recorded</p>
              <p className="text-xs text-[#786D63] mt-1">Cash, UPI, card, bank, and credit splits appear here.</p>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.paymentMix} layout="vertical" margin={{ top: 6, right: 16, left: 4, bottom: 6 }}>
                  <CartesianGrid stroke="#241D17" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis
                    dataKey="mode"
                    type="category"
                    stroke="#A69B90"
                    tick={{ fontSize: 11 }}
                    width={58}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1B1612',
                      border: '1px solid #382D24',
                      borderRadius: '6px',
                      color: '#F5EFE8',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [formatINR(Number(val)), 'Volume']}
                  />
                  <Bar dataKey="amount" fill="#C88A4B" radius={[0, 4, 4, 0]} barSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Bottom Split: Recent Invoices & Operational Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SectionCard
          title="Recent GST Invoices"
          action={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('invoices')}>
              View all
            </Button>
          }
          className="lg:col-span-7"
        >
          {metrics.recentInvoices.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <ReceiptText className="w-6 h-6 text-[#6E6359] mx-auto" />
              <p className="text-sm text-[#A69B90]">No invoices generated yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                    <th className="py-2.5 text-left font-medium">Invoice</th>
                    <th className="py-2.5 text-left font-medium">Customer</th>
                    <th className="py-2.5 text-left font-medium">Date</th>
                    <th className="py-2.5 text-right font-medium">Total</th>
                    <th className="py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {metrics.recentInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#1B1612] transition-colors">
                      <td className="py-2.5 font-mono text-xs text-[#F5EFE8] whitespace-nowrap">{inv.invoiceNo}</td>
                      <td className="py-2.5 text-[#C5B9AD] truncate max-w-[160px]">{inv.customerName}</td>
                      <td className="py-2.5 text-xs text-[#8C8177] whitespace-nowrap">{inv.invoiceDate}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#F5EFE8] whitespace-nowrap">
                        {formatINR(inv.grandTotal)}
                      </td>
                      <td className="py-2.5 text-right">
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Stock & Job Alerts"
          subtitle={`${metrics.openWorkOrders} active work orders · ${formatINR(metrics.totalExpenses, false)} recorded expenses`}
          className="lg:col-span-5"
        >
          {metrics.lowStock.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-[#A69B90]">
                {products.length === 0 ? 'Add inventory SKUs to track reorder levels.' : 'All active SKUs are above reorder level.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1E1814]">
              {metrics.lowStock.slice(0, 6).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#E5A33E] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm text-[#F5EFE8] truncate">{p.name}</p>
                      <p className="text-xs text-[#786D63] font-mono">{p.sku}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono tabular-nums text-[#E66B6B]">
                      {p.totalStock} {p.unit}
                    </p>
                    <p className="text-[11px] text-[#786D63]">Min {p.reorderLevel}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
