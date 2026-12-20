import { Timestamp } from 'firebase/firestore';

export type UserRole = 'owner' | 'manager' | 'cashier' | 'customer';

export type AppRoute =
  | 'dashboard'
  | 'pos'
  | 'invoices'
  | 'quotations'
  | 'inventory'
  | 'warehouses'
  | 'purchases'
  | 'workorders'
  | 'accounting'
  | 'customers'
  | 'categories'
  | 'reports'
  | 'payments'
  | 'mcp'
  | 'infrastructure'
  | 'settings';

export interface CompanySettings {
  businessName: string;
  legalName?: string;
  gstin?: string;
  stateName?: string;
  stateCode: string;
  address?: string;
  phone?: string;
  email?: string;
  invoicePrefix: string;
  quotationPrefix?: string;
  poPrefix?: string;
  woPrefix?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  invoiceTerms?: string;
  taxSlabs: number[];
  updatedAt?: Timestamp;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AttributeType = 'text' | 'number' | 'select' | 'boolean';

export interface CategoryAttributeDef {
  id: string;
  label: string;
  type: AttributeType;
  options?: string[];
  required?: boolean;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  defaultHsn?: string;
  defaultGstRate: number;
  attributes: CategoryAttributeDef[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type WarehouseType = 'showroom' | 'warehouse' | 'transit';

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  type: WarehouseType;
  address?: string;
  managerName?: string;
  phone?: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Product {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  hsnCode?: string;
  unit: string;
  gstRate: number;
  costPrice: number;
  salePrice: number;
  mrp?: number;
  reorderLevel: number;
  totalStock: number;
  stockByWarehouse: Record<string, number>;
  attributes?: Record<string, string | number | boolean>;
  description?: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StockMovementType = 'sale' | 'purchase' | 'transfer' | 'adjustment' | 'opening';

export interface StockMovement {
  id: string;
  type: StockMovementType;
  productId: string;
  productName: string;
  sku: string;
  quantityDelta: number;
  fromWarehouseId?: string;
  toWarehouseId?: string;
  referenceNo?: string;
  note?: string;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  stateCode: string;
  gstin?: string;
  creditLimit: number;
  balanceDue: number;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson?: string;
  phone: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  stateCode: string;
  gstin?: string;
  payableBalance: number;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LineItem {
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
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export type TaxMode = 'intra' | 'inter';
export type PaymentMode = 'cash' | 'upi' | 'card' | 'bank' | 'credit' | 'split';
export type InvoiceStatus = 'paid' | 'partial' | 'unpaid' | 'cancelled';

export interface Invoice {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  customerAddress?: string;
  placeOfSupply?: string;
  placeOfSupplyCode: string;
  taxMode: TaxMode;
  warehouseId?: string;
  warehouseName?: string;
  items: LineItem[];
  subtotal?: number;
  discountTotal?: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff?: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentMode: PaymentMode;
  status: InvoiceStatus;
  quotationId?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'expired' | 'converted';

export interface Quotation {
  id: string;
  quotationNo: string;
  quotationDate: string;
  validUntil?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  customerAddress?: string;
  placeOfSupply?: string;
  placeOfSupplyCode?: string;
  taxMode: TaxMode;
  items: LineItem[];
  subtotal?: number;
  discountTotal?: number;
  taxableTotal?: number;
  cgstTotal?: number;
  sgstTotal?: number;
  igstTotal?: number;
  roundOff?: number;
  grandTotal: number;
  status: QuotationStatus;
  convertedInvoiceId?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PurchaseOrderStatus = 'draft' | 'ordered' | 'partial' | 'received' | 'cancelled';

export interface PurchaseOrder {
  id: string;
  poNo: string;
  poDate: string;
  expectedDate?: string;
  supplierId?: string;
  supplierName: string;
  supplierGstin?: string;
  supplierAddress?: string;
  supplierStateCode?: string;
  warehouseId: string;
  warehouseName?: string;
  taxMode: TaxMode;
  items: LineItem[];
  subtotal?: number;
  taxableTotal?: number;
  cgstTotal?: number;
  sgstTotal?: number;
  igstTotal?: number;
  grandTotal: number;
  status: PurchaseOrderStatus;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type WorkOrderPriority = 'low' | 'medium' | 'high';
export type WorkOrderStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

export interface WorkOrder {
  id: string;
  woNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  title: string;
  description?: string;
  productId?: string;
  productName?: string;
  invoiceNo?: string;
  assignedTo?: string;
  dueDate?: string;
  priority: WorkOrderPriority;
  materialCost: number;
  serviceCharge: number;
  gstRate: number;
  totalCost: number;
  status: WorkOrderStatus;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type LedgerEntryType = 'income' | 'expense' | 'receipt' | 'payment';
export type LedgerPartyType = 'customer' | 'supplier' | 'other';

export interface LedgerEntry {
  id: string;
  entryDate: string;
  type: LedgerEntryType;
  category: string;
  partyType: LedgerPartyType;
  partyId?: string;
  partyName?: string;
  paymentMode: 'cash' | 'upi' | 'card' | 'bank';
  amount: number;
  taxableAmount?: number;
  gstAmount?: number;
  referenceNo?: string;
  note?: string;
  createdBy: string;
  createdAt?: Timestamp;
}

export type InquiryStatus = 'new' | 'contacted' | 'quoted' | 'closed';

export interface InquiryItem {
  productId?: string;
  sku?: string;
  name: string;
  quantity: number;
  unit?: string;
  salePrice?: number;
  gstRate?: number;
}

export interface CustomerInquiry {
  id: string;
  inquiryNo: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  subject: string;
  message?: string;
  items: InquiryItem[];
  status: InquiryStatus;
  adminNote?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ServiceOffering {
  id: string;
  name: string;
  category: string;
  description: string;
  priceLabel: string;
  turnaround: string;
  active: boolean;
  createdAt: string;
}

export type McpScope =
  | 'read:store'
  | 'read:catalog'
  | 'read:inquiries'
  | 'read:customers'
  | 'read:analytics'
  | 'propose:products'
  | 'propose:services'
  | 'propose:inquiries'
  | 'propose:customers';

export interface McpTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: McpScope[];
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  requestCount: number;
  revoked: boolean;
}

export type ApprovalAction =
  | 'create_product'
  | 'create_service'
  | 'update_inquiry'
  | 'create_customer';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ApprovalRequest {
  id: string;
  approvalNo: string;
  action: ApprovalAction;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  source: 'mcp' | 'admin_api';
  tokenId: string;
  tokenName: string;
  status: ApprovalStatus;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  executionError?: string;
}

export interface AuditLogEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info' | 'warning';
  text: string;
}
