import { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { Download, Printer } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { buildHsnSummary, exportToCSV, formatCompactINR, formatINR, round2 } from '../../lib/gst';
import { Button, PageHeader, SectionCard, StatTile } from '../ui/Primitives';

export function ReportsView() {
  const { invoices, products, ledgerEntries, purchaseOrders } = useStore();
  const [tab, setTab] = useState<'gst' | 'stock' | 'pnl'>('gst');

  const activeInvoices = useMemo(() => invoices.filter((i) => i.status !== 'cancelled'), [invoices]);

  const gstData = useMemo(() => {
    const allItems = activeInvoices.flatMap((i) => i.items);
    const intraItems = activeInvoices.filter((i) => i.taxMode === 'intra').flatMap((i) => i.items);
    const interItems = activeInvoices.filter((i) => i.taxMode === 'inter').flatMap((i) => i.items);
    const taxable = round2(activeInvoices.reduce((s, i) => s + i.taxableTotal, 0));
    const cgst = round2(activeInvoices.reduce((s, i) => s + i.cgstTotal, 0));
    const sgst = round2(activeInvoices.reduce((s, i) => s + i.sgstTotal, 0));
    const igst = round2(activeInvoices.reduce((s, i) => s + i.igstTotal, 0));
    const hsn = [
      ...buildHsnSummary(intraItems, 'intra').map((r) => ({ ...r, mode: 'Intra-State' })),
      ...buildHsnSummary(interItems, 'inter').map((r) => ({ ...r, mode: 'Inter-State' })),
    ];
    return { taxable, cgst, sgst, igst, totalTax: round2(cgst + sgst + igst), hsn, itemCount: allItems.length };
  }, [activeInvoices]);

  const stockData = useMemo(() => {
    const rows = products.map((p) => ({
      sku: p.sku,
      name: p.name,
      category: p.categoryName || 'Uncategorized',
      qty: p.totalStock,
      unit: p.unit,
      costValue: round2(Math.max(0, p.totalStock) * p.costPrice),
      saleValue: round2(Math.max(0, p.totalStock) * p.salePrice),
    }));
    const totalCost = round2(rows.reduce((s, r) => s + r.costValue, 0));
    const totalRetail = round2(rows.reduce((s, r) => s + r.saleValue, 0));
    return { rows, totalCost, totalRetail, potentialMargin: round2(totalRetail - totalCost) };
  }, [products]);

  const pnlData = useMemo(() => {
    const sales = round2(activeInvoices.reduce((s, i) => s + i.taxableTotal, 0));
    const purchases = round2(
      purchaseOrders.filter((p) => p.status !== 'cancelled').reduce((s, p) => s + (p.taxableTotal || 0), 0)
    );
    const expenses = round2(
      ledgerEntries.filter((l) => l.type === 'expense').reduce((s, l) => s + l.amount, 0)
    );
    const otherIncome = round2(
      ledgerEntries.filter((l) => l.type === 'income' && l.category !== 'Showroom Sales').reduce((s, l) => s + l.amount, 0)
    );
    const netProfit = round2(sales + otherIncome - purchases - expenses);
    return {
      sales,
      purchases,
      expenses,
      otherIncome,
      netProfit,
      chart: [
        { name: 'Sales', amount: sales },
        { name: 'Other Income', amount: otherIncome },
        { name: 'Purchases', amount: purchases },
        { name: 'Expenses', amount: expenses },
      ],
    };
  }, [activeInvoices, ledgerEntries, purchaseOrders]);

  const handleExport = () => {
    if (tab === 'gst') {
      exportToCSV(
        'gstr1-hsn-summary',
        ['HSN/SAC', 'Supply Type', 'GST%', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Tax'],
        gstData.hsn.map((r) => [r.hsnCode, r.mode, r.gstRate, r.taxableValue, r.cgstAmount, r.sgstAmount, r.igstAmount, r.totalTax])
      );
    } else if (tab === 'stock') {
      exportToCSV(
        'stock-valuation',
        ['SKU', 'Product', 'Category', 'Qty', 'Unit', 'Cost Value', 'Retail Value'],
        stockData.rows.map((r) => [r.sku, r.name, r.category, r.qty, r.unit, r.costValue, r.saleValue])
      );
    } else {
      exportToCSV('profit-loss', ['Metric', 'Amount (INR)'], [
        ['Taxable Sales', pnlData.sales],
        ['Other Income', pnlData.otherIncome],
        ['Purchases (Taxable)', pnlData.purchases],
        ['Operating Expenses', pnlData.expenses],
        ['Net Profit / Loss', pnlData.netProfit],
      ]);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & GST Filing"
        subtitle="GSTR-1 HSN summaries, stock valuation reports, and Profit & Loss snapshots."
        action={
          <>
            <Button variant="secondary" onClick={handleExport}>
              <Download className="w-4 h-4" />
              Export CSV
            </Button>
            <Button variant="primary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" />
              Print Report
            </Button>
          </>
        }
      />

      <div className="no-print flex items-center gap-1 bg-[#16120F] border border-[#2A211B] rounded-md p-1 w-fit overflow-x-auto">
        {[
          { id: 'gst' as const, label: 'GSTR-1 Summary' },
          { id: 'stock' as const, label: 'Stock Valuation' },
          { id: 'pnl' as const, label: 'Profit & Loss' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-1.5 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === t.id ? 'bg-[#261E18] text-[#F5EFE8]' : 'text-[#8C8177] hover:text-[#F5EFE8]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'gst' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatTile label="Taxable Turnover" value={formatINR(gstData.taxable, false)} meta={`${activeInvoices.length} invoices`} />
            <StatTile label="CGST Collected" value={formatINR(gstData.cgst, false)} meta="Central tax" />
            <StatTile label="SGST Collected" value={formatINR(gstData.sgst, false)} meta="State tax" />
            <StatTile label="IGST Collected" value={formatINR(gstData.igst, false)} meta="Inter-state tax" tone="accent" />
          </div>

          <SectionCard title="HSN / SAC Tax Summary (GSTR-1 Table 12)">
            {gstData.hsn.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#8C8177]">No GST invoices recorded yet to summarize.</p>
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                      <th className="py-2.5 text-left font-medium">HSN / SAC</th>
                      <th className="py-2.5 text-left font-medium">Supply</th>
                      <th className="py-2.5 text-right font-medium">Rate</th>
                      <th className="py-2.5 text-right font-medium">Taxable</th>
                      <th className="py-2.5 text-right font-medium">CGST</th>
                      <th className="py-2.5 text-right font-medium">SGST</th>
                      <th className="py-2.5 text-right font-medium">IGST</th>
                      <th className="py-2.5 text-right font-medium">Total Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E1814]">
                    {gstData.hsn.map((r, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 font-mono text-xs text-[#F5EFE8]">{r.hsnCode}</td>
                        <td className="py-2.5 text-xs text-[#A69B90]">{r.mode}</td>
                        <td className="py-2.5 text-right font-mono text-xs text-[#C5B9AD]">{r.gstRate}%</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#F5EFE8]">{formatINR(r.taxableValue)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#A69B90]">{formatINR(r.cgstAmount)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#A69B90]">{formatINR(r.sgstAmount)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#A69B90]">{formatINR(r.igstAmount)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-[#D99B58]">
                          {formatINR(r.totalTax)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === 'stock' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatTile label="Cost Valuation" value={formatINR(stockData.totalCost, false)} meta={`${stockData.rows.length} SKUs`} />
            <StatTile label="Retail Valuation" value={formatINR(stockData.totalRetail, false)} meta="At selling price" tone="accent" />
            <StatTile label="Potential Margin" value={formatINR(stockData.potentialMargin, false)} meta="Retail minus cost" tone="ok" />
          </div>
          <SectionCard title="SKU Valuation Breakdown">
            {stockData.rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#8C8177]">No inventory SKUs available yet.</p>
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                      <th className="py-2.5 text-left font-medium">SKU</th>
                      <th className="py-2.5 text-left font-medium">Product</th>
                      <th className="py-2.5 text-left font-medium">Category</th>
                      <th className="py-2.5 text-right font-medium">Stock</th>
                      <th className="py-2.5 text-right font-medium">Cost Value</th>
                      <th className="py-2.5 text-right font-medium">Retail Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E1814]">
                    {stockData.rows.map((r) => (
                      <tr key={r.sku}>
                        <td className="py-2.5 font-mono text-xs text-[#A69B90]">{r.sku}</td>
                        <td className="py-2.5 text-[#F5EFE8]">{r.name}</td>
                        <td className="py-2.5 text-xs text-[#A69B90]">{r.category}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#F5EFE8]">
                          {r.qty} {r.unit}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#C5B9AD]">{formatINR(r.costValue)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#D99B58]">{formatINR(r.saleValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === 'pnl' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatTile label="Taxable Sales" value={formatINR(pnlData.sales, false)} tone="ok" />
            <StatTile label="Purchases" value={formatINR(pnlData.purchases, false)} tone="warn" />
            <StatTile label="Expenses" value={formatINR(pnlData.expenses, false)} tone="danger" />
            <StatTile
              label="Net Profit / Loss"
              value={formatINR(pnlData.netProfit, false)}
              tone={pnlData.netProfit >= 0 ? 'accent' : 'danger'}
            />
          </div>
          <SectionCard title="Income vs. Outflow Summary">
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pnlData.chart} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#241D17" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" stroke="#8C8177" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    stroke="#8C8177"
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
                    formatter={(val) => [formatINR(Number(val)), 'Amount']}
                  />
                  <Bar dataKey="amount" fill="#C88A4B" radius={[4, 4, 0, 0]} barSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
