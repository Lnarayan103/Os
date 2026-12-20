import { Printer, X } from 'lucide-react';
import type { CompanySettings, Invoice, Quotation, PurchaseOrder, TaxMode } from '../../types/erp';
import { amountToWordsINR, buildHsnSummary, formatINR } from '../../lib/gst';
import { Button } from '../ui/Primitives';

interface PrintPayload {
  kind: 'invoice' | 'quotation' | 'po';
  docNo: string;
  date: string;
  secondaryLabel?: string;
  secondaryValue?: string;
  partyTitle: string;
  partyName: string;
  partyPhone?: string;
  partyGstin?: string;
  partyAddress?: string;
  placeOfSupply?: string;
  placeOfSupplyCode?: string;
  taxMode: TaxMode;
  items: Invoice['items'];
  subtotal?: number;
  discountTotal?: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff?: number;
  grandTotal: number;
  paidAmount?: number;
  balanceDue?: number;
  paymentMode?: string;
  notes?: string;
}

export function fromInvoice(inv: Invoice): PrintPayload {
  return {
    kind: 'invoice',
    docNo: inv.invoiceNo,
    date: inv.invoiceDate,
    secondaryLabel: 'Payment Mode',
    secondaryValue: inv.paymentMode.toUpperCase(),
    partyTitle: 'Bill To',
    partyName: inv.customerName,
    partyPhone: inv.customerPhone,
    partyGstin: inv.customerGstin,
    partyAddress: inv.customerAddress,
    placeOfSupply: inv.placeOfSupply,
    placeOfSupplyCode: inv.placeOfSupplyCode,
    taxMode: inv.taxMode,
    items: inv.items,
    subtotal: inv.subtotal,
    discountTotal: inv.discountTotal,
    taxableTotal: inv.taxableTotal,
    cgstTotal: inv.cgstTotal,
    sgstTotal: inv.sgstTotal,
    igstTotal: inv.igstTotal,
    roundOff: inv.roundOff,
    grandTotal: inv.grandTotal,
    paidAmount: inv.paidAmount,
    balanceDue: inv.balanceDue,
    paymentMode: inv.paymentMode,
    notes: inv.notes,
  };
}

export function fromQuotation(qtn: Quotation): PrintPayload {
  return {
    kind: 'quotation',
    docNo: qtn.quotationNo,
    date: qtn.quotationDate,
    secondaryLabel: qtn.validUntil ? 'Valid Until' : undefined,
    secondaryValue: qtn.validUntil,
    partyTitle: 'Quotation For',
    partyName: qtn.customerName,
    partyPhone: qtn.customerPhone,
    partyGstin: qtn.customerGstin,
    partyAddress: qtn.customerAddress,
    placeOfSupply: qtn.placeOfSupply,
    placeOfSupplyCode: qtn.placeOfSupplyCode,
    taxMode: qtn.taxMode,
    items: qtn.items,
    subtotal: qtn.subtotal,
    discountTotal: qtn.discountTotal,
    taxableTotal: qtn.taxableTotal ?? qtn.grandTotal,
    cgstTotal: qtn.cgstTotal ?? 0,
    sgstTotal: qtn.sgstTotal ?? 0,
    igstTotal: qtn.igstTotal ?? 0,
    roundOff: qtn.roundOff,
    grandTotal: qtn.grandTotal,
    notes: qtn.notes,
  };
}

export function fromPurchaseOrder(po: PurchaseOrder): PrintPayload {
  return {
    kind: 'po',
    docNo: po.poNo,
    date: po.poDate,
    secondaryLabel: po.expectedDate ? 'Expected Delivery' : undefined,
    secondaryValue: po.expectedDate,
    partyTitle: 'Supplier',
    partyName: po.supplierName,
    partyGstin: po.supplierGstin,
    partyAddress: po.supplierAddress,
    placeOfSupplyCode: po.supplierStateCode,
    taxMode: po.taxMode,
    items: po.items,
    subtotal: po.subtotal,
    taxableTotal: po.taxableTotal ?? po.grandTotal,
    cgstTotal: po.cgstTotal ?? 0,
    sgstTotal: po.sgstTotal ?? 0,
    igstTotal: po.igstTotal ?? 0,
    grandTotal: po.grandTotal,
    notes: po.notes,
  };
}

export function PrintDocumentModal({
  payload,
  settings,
  onClose,
}: {
  payload: PrintPayload | null;
  settings: CompanySettings;
  onClose: () => void;
}) {
  if (!payload) return null;

  const heading =
    payload.kind === 'invoice'
      ? 'TAX INVOICE'
      : payload.kind === 'quotation'
        ? 'GST QUOTATION / ESTIMATE'
        : 'PURCHASE ORDER';

  const hsnRows = buildHsnSummary(payload.items, payload.taxMode);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-3 sm:p-6 flex flex-col items-center">
      {/* Toolbar hidden on print */}
      <div className="no-print w-full max-w-[210mm] mb-3 flex items-center justify-between gap-3 bg-[#181411] border border-[#2E251E] rounded-md px-4 py-2.5">
        <span className="text-sm font-medium text-[#F5EFE8] font-mono">{payload.docNo}</span>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4" />
            Print / Save PDF
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="w-4 h-4" />
            Close
          </Button>
        </div>
      </div>

      {/* Crisp A4 Print Sheet */}
      <div className="print-sheet w-full max-w-[210mm] bg-white text-neutral-900 rounded-md shadow-2xl p-6 sm:p-8 text-[12px] leading-snug">
        {/* Top Title */}
        <div className="flex items-start justify-between border-b-2 border-neutral-900 pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-neutral-900">
              {settings.businessName || 'Narayan Smart Showroom'}
            </h1>
            {settings.legalName && settings.legalName !== settings.businessName && (
              <p className="text-xs text-neutral-600">{settings.legalName}</p>
            )}
            {settings.address && <p className="text-xs text-neutral-700 max-w-sm">{settings.address}</p>}
            <p className="text-xs text-neutral-700">
              {[
                settings.stateName ? `${settings.stateName} (${settings.stateCode})` : settings.stateCode ? `State Code: ${settings.stateCode}` : '',
                settings.phone ? `Ph: ${settings.phone}` : '',
                settings.email || '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {settings.gstin && (
              <p className="text-xs font-semibold font-mono text-neutral-900">GSTIN: {settings.gstin}</p>
            )}
          </div>
          <div className="text-right space-y-1">
            <p className="text-sm font-bold tracking-wider text-neutral-900">{heading}</p>
            <p className="text-xs font-mono font-semibold text-neutral-800">{payload.docNo}</p>
            <p className="text-xs text-neutral-600">Date: {payload.date}</p>
            {payload.secondaryLabel && payload.secondaryValue && (
              <p className="text-xs text-neutral-600">
                {payload.secondaryLabel}: {payload.secondaryValue}
              </p>
            )}
          </div>
        </div>

        {/* Party Details */}
        <div className="grid grid-cols-2 gap-6 py-4 border-b border-neutral-300">
          <div className="space-y-0.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
              {payload.partyTitle}
            </p>
            <p className="text-sm font-semibold text-neutral-900">{payload.partyName}</p>
            {payload.partyAddress && <p className="text-xs text-neutral-700">{payload.partyAddress}</p>}
            {payload.partyPhone && <p className="text-xs text-neutral-700">Phone: {payload.partyPhone}</p>}
            {payload.partyGstin && (
              <p className="text-xs font-mono font-semibold text-neutral-900">GSTIN: {payload.partyGstin}</p>
            )}
          </div>
          <div className="text-right space-y-0.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
              Tax Jurisdiction
            </p>
            <p className="text-xs text-neutral-800">
              Place of Supply: {payload.placeOfSupply || settings.stateName || '—'}
              {payload.placeOfSupplyCode ? ` (${payload.placeOfSupplyCode})` : ''}
            </p>
            <p className="text-xs font-medium text-neutral-800">
              Supply Type: {payload.taxMode === 'intra' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}
            </p>
          </div>
        </div>

        {/* Line Items */}
        <table className="w-full mt-4 border-collapse text-[11px]">
          <thead>
            <tr className="bg-neutral-100 border-y border-neutral-900 text-neutral-800">
              <th className="py-2 px-2 text-left w-7">#</th>
              <th className="py-2 px-2 text-left">Description</th>
              <th className="py-2 px-2 text-left">HSN/SAC</th>
              <th className="py-2 px-2 text-right">Qty</th>
              <th className="py-2 px-2 text-right">Rate</th>
              <th className="py-2 px-2 text-right">Disc%</th>
              <th className="py-2 px-2 text-right">Taxable</th>
              <th className="py-2 px-2 text-right">GST%</th>
              <th className="py-2 px-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {payload.items.map((item, idx) => (
              <tr key={idx}>
                <td className="py-2 px-2 text-neutral-600 tabular-nums">{idx + 1}</td>
                <td className="py-2 px-2 font-medium text-neutral-900">
                  {item.name}
                  {item.sku ? <span className="block text-[10px] font-mono text-neutral-500">{item.sku}</span> : null}
                </td>
                <td className="py-2 px-2 font-mono text-neutral-700">{item.hsnCode || '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                  {item.quantity} {item.unit}
                </td>
                <td className="py-2 px-2 text-right tabular-nums">{formatINR(item.rate)}</td>
                <td className="py-2 px-2 text-right tabular-nums">{item.discountPercent || 0}%</td>
                <td className="py-2 px-2 text-right tabular-nums">{formatINR(item.taxableValue)}</td>
                <td className="py-2 px-2 text-right tabular-nums">{item.gstRate}%</td>
                <td className="py-2 px-2 text-right font-medium tabular-nums">{formatINR(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals & Amount in Words */}
        <div className="mt-5 grid grid-cols-12 gap-5 border-t border-neutral-900 pt-4">
          <div className="col-span-7 space-y-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                Amount in Words
              </p>
              <p className="text-xs font-semibold text-neutral-900 mt-0.5">
                {amountToWordsINR(payload.grandTotal)}
              </p>
            </div>
            {(settings.bankName || settings.accountNumber || settings.upiId) && (
              <div className="text-[11px] text-neutral-700 space-y-0.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                  Bank &amp; Payment Details
                </p>
                {settings.bankName && <p>Bank: {settings.bankName}</p>}
                {settings.accountNumber && (
                  <p className="font-mono">
                    A/C: {settings.accountNumber}
                    {settings.ifscCode ? ` · IFSC: ${settings.ifscCode}` : ''}
                  </p>
                )}
                {settings.upiId && <p className="font-mono">UPI: {settings.upiId}</p>}
              </div>
            )}
          </div>

          <div className="col-span-5 text-xs space-y-1.5">
            {payload.discountTotal != null && payload.discountTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-neutral-600">Discount</span>
                <span className="font-mono tabular-nums">-{formatINR(payload.discountTotal)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-neutral-600">Taxable Value</span>
              <span className="font-mono tabular-nums">{formatINR(payload.taxableTotal)}</span>
            </div>
            {payload.taxMode === 'intra' ? (
              <>
                <div className="flex justify-between">
                  <span className="text-neutral-600">CGST</span>
                  <span className="font-mono tabular-nums">{formatINR(payload.cgstTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">SGST</span>
                  <span className="font-mono tabular-nums">{formatINR(payload.sgstTotal)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between">
                <span className="text-neutral-600">IGST</span>
                <span className="font-mono tabular-nums">{formatINR(payload.igstTotal)}</span>
              </div>
            )}
            {payload.roundOff != null && Math.abs(payload.roundOff) > 0.001 && (
              <div className="flex justify-between">
                <span className="text-neutral-600">Round Off</span>
                <span className="font-mono tabular-nums">{formatINR(payload.roundOff)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-900 pt-2 text-sm font-bold text-neutral-900">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatINR(payload.grandTotal)}</span>
            </div>
            {payload.kind === 'invoice' && payload.paidAmount != null && (
              <>
                <div className="flex justify-between text-neutral-700 pt-1">
                  <span>Paid Amount</span>
                  <span className="font-mono tabular-nums">{formatINR(payload.paidAmount)}</span>
                </div>
                <div className="flex justify-between font-semibold text-neutral-900">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">{formatINR(payload.balanceDue ?? 0)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* HSN-wise Tax Breakup */}
        {hsnRows.length > 0 && (
          <div className="mt-5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 mb-1.5">
              HSN / SAC Tax Summary
            </p>
            <table className="w-full border border-neutral-300 border-collapse text-[10px]">
              <thead>
                <tr className="bg-neutral-100">
                  <th className="border border-neutral-300 py-1 px-2 text-left">HSN/SAC</th>
                  <th className="border border-neutral-300 py-1 px-2 text-right">Taxable Value</th>
                  {payload.taxMode === 'intra' ? (
                    <>
                      <th className="border border-neutral-300 py-1 px-2 text-right">CGST Rate</th>
                      <th className="border border-neutral-300 py-1 px-2 text-right">CGST Amt</th>
                      <th className="border border-neutral-300 py-1 px-2 text-right">SGST Rate</th>
                      <th className="border border-neutral-300 py-1 px-2 text-right">SGST Amt</th>
                    </>
                  ) : (
                    <>
                      <th className="border border-neutral-300 py-1 px-2 text-right">IGST Rate</th>
                      <th className="border border-neutral-300 py-1 px-2 text-right">IGST Amt</th>
                    </>
                  )}
                  <th className="border border-neutral-300 py-1 px-2 text-right">Total Tax</th>
                </tr>
              </thead>
              <tbody>
                {hsnRows.map((row) => (
                  <tr key={`${row.hsnCode}-${row.gstRate}`}>
                    <td className="border border-neutral-300 py-1 px-2 font-mono">{row.hsnCode}</td>
                    <td className="border border-neutral-300 py-1 px-2 text-right font-mono tabular-nums">
                      {formatINR(row.taxableValue)}
                    </td>
                    {payload.taxMode === 'intra' ? (
                      <>
                        <td className="border border-neutral-300 py-1 px-2 text-right tabular-nums">{row.cgstRate}%</td>
                        <td className="border border-neutral-300 py-1 px-2 text-right font-mono tabular-nums">
                          {formatINR(row.cgstAmount)}
                        </td>
                        <td className="border border-neutral-300 py-1 px-2 text-right tabular-nums">{row.sgstRate}%</td>
                        <td className="border border-neutral-300 py-1 px-2 text-right font-mono tabular-nums">
                          {formatINR(row.sgstAmount)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="border border-neutral-300 py-1 px-2 text-right tabular-nums">{row.igstRate}%</td>
                        <td className="border border-neutral-300 py-1 px-2 text-right font-mono tabular-nums">
                          {formatINR(row.igstAmount)}
                        </td>
                      </>
                    )}
                    <td className="border border-neutral-300 py-1 px-2 text-right font-mono font-semibold tabular-nums">
                      {formatINR(row.totalTax)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer Terms & Signatory */}
        <div className="mt-6 pt-4 border-t border-neutral-300 grid grid-cols-12 gap-4 items-end">
          <div className="col-span-8 text-[10px] text-neutral-600 space-y-1">
            {payload.notes && (
              <p>
                <span className="font-semibold text-neutral-800">Notes:</span> {payload.notes}
              </p>
            )}
            <p className="font-semibold text-neutral-800">Terms &amp; Conditions</p>
            <p>{settings.invoiceTerms || 'Thank you for your business.'}</p>
          </div>
          <div className="col-span-4 text-right pt-8">
            <p className="text-[11px] font-semibold text-neutral-900 border-t border-neutral-700 pt-1 inline-block min-w-[140px]">
              Authorized Signatory
            </p>
            <p className="text-[10px] text-neutral-500 mt-0.5">For {settings.businessName}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
