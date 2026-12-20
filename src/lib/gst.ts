import type { LineItem, TaxMode } from '../types/erp';

export interface IndianState {
  code: string;
  name: string;
}

export const INDIAN_STATES: IndianState[] = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export const DEFAULT_TAX_SLABS = [0, 5, 12, 18, 28];

export const COMMON_UNITS = ['PCS', 'NOS', 'SET', 'BOX', 'SQFT', 'SQM', 'MTR', 'KG', 'LTR', 'PKT', 'PAIR', 'ROLL'];

export const GSTIN_REGEX = /^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})?$/;

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function getStateName(code: string): string {
  return INDIAN_STATES.find((s) => s.code === code)?.name || '';
}

export function computeLineItem(
  base: {
    productId?: string;
    sku?: string;
    name: string;
    hsnCode: string;
    unit: string;
    quantity: number;
    receivedQty?: number;
    rate: number;
    discountPercent: number;
    gstRate: number;
  },
  taxMode: TaxMode
): LineItem {
  const gross = round2(Math.max(0, base.quantity) * Math.max(0, base.rate));
  const discPct = Math.min(100, Math.max(0, base.discountPercent));
  const discAmt = round2(gross * (discPct / 100));
  const taxableValue = round2(gross - discAmt);
  const taxRate = Math.max(0, base.gstRate);

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (taxMode === 'intra') {
    cgstAmount = round2(taxableValue * (taxRate / 200));
    sgstAmount = round2(taxableValue * (taxRate / 200));
  } else {
    igstAmount = round2(taxableValue * (taxRate / 100));
  }

  const lineTotal = round2(taxableValue + cgstAmount + sgstAmount + igstAmount);

  return {
    ...base,
    discountPercent: discPct,
    taxableValue,
    cgstAmount,
    sgstAmount,
    igstAmount,
    lineTotal,
  };
}

export interface InvoiceTotals {
  subtotal: number;
  discountTotal: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  rawTotal: number;
  roundOff: number;
  grandTotal: number;
}

export function computeDocumentTotals(items: LineItem[]): InvoiceTotals {
  let subtotal = 0;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  for (const it of items) {
    subtotal += round2(it.quantity * it.rate);
    taxableTotal += it.taxableValue;
    cgstTotal += it.cgstAmount;
    sgstTotal += it.sgstAmount;
    igstTotal += it.igstAmount;
  }

  subtotal = round2(subtotal);
  taxableTotal = round2(taxableTotal);
  const discountTotal = round2(Math.max(0, subtotal - taxableTotal));
  cgstTotal = round2(cgstTotal);
  sgstTotal = round2(sgstTotal);
  igstTotal = round2(igstTotal);
  const taxTotal = round2(cgstTotal + sgstTotal + igstTotal);
  const rawTotal = round2(taxableTotal + taxTotal);
  const grandTotal = Math.round(rawTotal);
  const roundOff = round2(grandTotal - rawTotal);

  return {
    subtotal,
    discountTotal,
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    taxTotal,
    rawTotal,
    roundOff,
    grandTotal,
  };
}

export interface HsnSummaryRow {
  hsnCode: string;
  gstRate: number;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
}

export function buildHsnSummary(items: LineItem[], taxMode: TaxMode): HsnSummaryRow[] {
  const map = new Map<string, HsnSummaryRow>();
  for (const it of items) {
    const hsn = (it.hsnCode || 'N/A').trim();
    const key = `${hsn}::${it.gstRate}`;
    const existing = map.get(key) || {
      hsnCode: hsn,
      gstRate: it.gstRate,
      taxableValue: 0,
      cgstRate: taxMode === 'intra' ? it.gstRate / 2 : 0,
      cgstAmount: 0,
      sgstRate: taxMode === 'intra' ? it.gstRate / 2 : 0,
      sgstAmount: 0,
      igstRate: taxMode === 'inter' ? it.gstRate : 0,
      igstAmount: 0,
      totalTax: 0,
    };
    existing.taxableValue = round2(existing.taxableValue + it.taxableValue);
    existing.cgstAmount = round2(existing.cgstAmount + it.cgstAmount);
    existing.sgstAmount = round2(existing.sgstAmount + it.sgstAmount);
    existing.igstAmount = round2(existing.igstAmount + it.igstAmount);
    existing.totalTax = round2(existing.cgstAmount + existing.sgstAmount + existing.igstAmount);
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => a.hsnCode.localeCompare(b.hsnCode));
}

export function formatINR(value: number, showDecimals = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
}

export function formatCompactINR(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 10000000) return `₹${(safe / 10000000).toFixed(2)}Cr`;
  if (Math.abs(safe) >= 100000) return `₹${(safe / 100000).toFixed(2)}L`;
  if (Math.abs(safe) >= 1000) return `₹${(safe / 1000).toFixed(1)}k`;
  return `₹${safe.toFixed(0)}`;
}

// Convert numeric INR amount to Indian Rupees words format (Crore / Lakh / Thousand / Hundred)
const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ' ' + ONES[o] : ''}`;
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h === 0) return twoDigitsToWords(rem);
  return `${ONES[h]} Hundred${rem ? ' ' + twoDigitsToWords(rem) : ''}`;
}

export function amountToWordsINR(amount: number): string {
  const safe = Math.max(0, round2(amount));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);

  if (rupees === 0 && paise === 0) return 'Rupees Zero Only';

  const parts: string[] = [];
  let rem = rupees;
  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;

  if (crore > 0) parts.push(`${twoDigitsToWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rem > 0) parts.push(threeDigitsToWords(rem));

  let result = parts.length ? `Rupees ${parts.join(' ')}` : 'Rupees Zero';
  if (paise > 0) {
    result += ` and ${twoDigitsToWords(paise)} Paise`;
  }
  return `${result} Only`;
}

export function generateDocNumber(prefix: string, existingCount: number): string {
  const cleanPrefix = (prefix || 'DOC').replace(/[^A-Z0-9-]/gi, '').toUpperCase() || 'DOC';
  const yr = new Date().getFullYear().toString().slice(-2);
  const seq = String(existingCount + 1).padStart(4, '0');
  const suffix = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `${cleanPrefix}-${yr}-${seq}${existingCount >= 0 ? `-${suffix}` : ''}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportToCSV(filename: string, headers: string[], rows: (string | number | undefined | null)[][]): void {
  const escape = (val: string | number | undefined | null) => {
    const s = val == null ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
