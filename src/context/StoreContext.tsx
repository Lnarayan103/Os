import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  serverTimestamp,
  waitForPendingWrites,
} from 'firebase/firestore';
import { db, handleFirestoreError, makeDocId, OperationType } from '../lib/firebase';
import { DEFAULT_TAX_SLABS, round2 } from '../lib/gst';
import { useAuth } from './AuthContext';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  CompanySettings,
  UserProfile,
  Category,
  Warehouse,
  Product,
  StockMovement,
  Customer,
  Supplier,
  Invoice,
  Quotation,
  PurchaseOrder,
  WorkOrder,
  LedgerEntry,
  CustomerInquiry,
  InquiryStatus,
  ToastMessage,
  UserRole,
  InvoiceStatus,
  QuotationStatus,
  PurchaseOrderStatus,
  WorkOrderStatus,
  LineItem,
} from '../types/erp';

const DEFAULT_SETTINGS: CompanySettings = {
  businessName: 'Narayan Smart Showroom',
  legalName: '',
  gstin: '',
  stateName: 'Maharashtra',
  stateCode: '27',
  address: '',
  phone: '',
  email: '',
  invoicePrefix: 'NSS',
  quotationPrefix: 'QTN',
  poPrefix: 'PO',
  woPrefix: 'WO',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  upiId: '',
  invoiceTerms: 'Goods once sold will not be taken back without prior approval. Subject to local jurisdiction.',
  taxSlabs: DEFAULT_TAX_SLABS,
};

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) clean[key] = value;
  }
  return clean;
}

interface StoreContextValue {
  settings: CompanySettings;
  settingsConfigured: boolean;
  loading: boolean;
  isOnline: boolean;
  pendingWritesCount: number;
  lastSyncedAt: Date | null;
  fromCache: boolean;
  syncingNow: boolean;
  syncNow: () => Promise<void>;

  teamUsers: UserProfile[];
  categories: Category[];
  warehouses: Warehouse[];
  products: Product[];
  stockMovements: StockMovement[];
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  quotations: Quotation[];
  purchaseOrders: PurchaseOrder[];
  workOrders: WorkOrder[];
  ledgerEntries: LedgerEntry[];
  inquiries: CustomerInquiry[];

  toasts: ToastMessage[];
  notify: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;

  // Settings & Users
  saveSettings: (data: Omit<CompanySettings, 'updatedAt'>) => Promise<void>;
  updateTeamMember: (uid: string, patch: { displayName?: string; role?: UserRole; active?: boolean }) => Promise<void>;

  // Categories
  saveCategory: (data: Omit<Category, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  deleteCategory: (id: string) => Promise<void>;

  // Warehouses & Transfers
  saveWarehouse: (data: Omit<Warehouse, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  deleteWarehouse: (id: string) => Promise<void>;
  transferStock: (params: {
    product: Product;
    fromWarehouseId: string;
    toWarehouseId: string;
    quantity: number;
    note?: string;
  }) => Promise<void>;

  // Products & Adjustments
  saveProduct: (data: Omit<Product, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  adjustStock: (params: {
    product: Product;
    warehouseId: string;
    quantityDelta: number;
    note?: string;
  }) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;

  // Customers & Suppliers
  saveCustomer: (data: Omit<Customer, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  deleteCustomer: (id: string) => Promise<void>;
  saveSupplier: (data: Omit<Supplier, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  deleteSupplier: (id: string) => Promise<void>;

  // Invoices & Payments
  createInvoice: (data: Omit<Invoice, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>) => Promise<Invoice>;
  recordInvoicePayment: (invoice: Invoice, addAmount: number, paymentMode: 'cash' | 'upi' | 'card' | 'bank') => Promise<void>;
  updateInvoiceStatus: (invoice: Invoice, status: InvoiceStatus) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;

  // Quotations
  saveQuotation: (data: Omit<Quotation, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  updateQuotationStatus: (id: string, status: QuotationStatus, convertedInvoiceId?: string) => Promise<void>;
  deleteQuotation: (id: string) => Promise<void>;

  // Purchase Orders
  savePurchaseOrder: (data: Omit<PurchaseOrder, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  receivePurchaseOrder: (po: PurchaseOrder, receivedMap: Record<number, number>) => Promise<void>;
  updatePurchaseOrderStatus: (id: string, status: PurchaseOrderStatus) => Promise<void>;
  deletePurchaseOrder: (id: string) => Promise<void>;

  // Work Orders
  saveWorkOrder: (data: Omit<WorkOrder, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string>;
  updateWorkOrderStatus: (id: string, status: WorkOrderStatus) => Promise<void>;
  deleteWorkOrder: (id: string) => Promise<void>;

  // Accounting Ledger
  addLedgerEntry: (data: Omit<LedgerEntry, 'id' | 'createdBy' | 'createdAt'>) => Promise<void>;
  deleteLedgerEntry: (id: string) => Promise<void>;

  // Customer Portal Inquiries
  submitInquiry: (data: Omit<CustomerInquiry, 'id' | 'status' | 'adminNote' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateInquiryStatus: (id: string, status: InquiryStatus, adminNote?: string) => Promise<void>;
  deleteInquiry: (id: string) => Promise<void>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile, authReady, needsVerification, isOwner, isStaff } = useAuth();
  const isOnline = useOnlineStatus();

  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_SETTINGS);
  const [settingsConfigured, setSettingsConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingSources, setPendingSources] = useState<Record<string, boolean>>({});
  const [cacheSources, setCacheSources] = useState<Record<string, boolean>>({});
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [inquiries, setInquiries] = useState<CustomerInquiry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = makeDocId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const markSyncMeta = useCallback((source: string, hasPending: boolean, isCached: boolean) => {
    setPendingSources((prev) => (prev[source] === hasPending ? prev : { ...prev, [source]: hasPending }));
    setCacheSources((prev) => (prev[source] === isCached ? prev : { ...prev, [source]: isCached }));
    if (!hasPending && !isCached) {
      setLastSyncedAt(new Date());
    }
  }, []);

  const uid = firebaseUser?.uid;
  const canSubscribe = Boolean(authReady && uid && profile && !needsVerification);

  useEffect(() => {
    if (!canSubscribe) {
      setTeamUsers([]);
      setCategories([]);
      setWarehouses([]);
      setProducts([]);
      setStockMovements([]);
      setCustomers([]);
      setSuppliers([]);
      setInvoices([]);
      setQuotations([]);
      setPurchaseOrders([]);
      setWorkOrders([]);
      setLedgerEntries([]);
      setInquiries([]);
      setSettings(DEFAULT_SETTINGS);
      setSettingsConfigured(false);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubs: Array<() => void> = [];

    const onSubError = (path: string) => (error: unknown) => {
      console.error(`Snapshot error on ${path}:`, error);
      // Do not hard crash UI on offline cache errors; report structured error if permission denied
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    };

    // Company settings
    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'company'),
        { includeMetadataChanges: true },
        (snap) => {
          markSyncMeta('settings', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          if (snap.exists()) {
            setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as CompanySettings) });
            setSettingsConfigured(true);
          } else {
            setSettings(DEFAULT_SETTINGS);
            setSettingsConfigured(false);
          }
          setLoading(false);
        },
        onSubError('settings/company')
      )
    );

    const bindCollection = <T extends { id: string }>(
      path: string,
      maxDocs: number,
      setter: React.Dispatch<React.SetStateAction<T[]>>
    ) => {
      const q = query(collection(db, path), limit(maxDocs));
      unsubs.push(
        onSnapshot(
          q,
          { includeMetadataChanges: true },
          (snap) => {
            markSyncMeta(path, snap.metadata.hasPendingWrites, snap.metadata.fromCache);
            const rows = snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id } as T));
            setter(rows);
          },
          onSubError(path)
        )
      );
    };

    bindCollection<Category>('categories', 100, setCategories);

    // Customers only browse active catalog & their own inquiries; staff access full ERP
    if (isStaff) {
      bindCollection<Product>('products', 500, setProducts);
      bindCollection<Warehouse>('warehouses', 50, setWarehouses);
      bindCollection<StockMovement>('stockMovements', 250, setStockMovements);
      bindCollection<Customer>('customers', 300, setCustomers);
      bindCollection<Supplier>('suppliers', 200, setSuppliers);
      bindCollection<Invoice>('invoices', 300, setInvoices);
      bindCollection<Quotation>('quotations', 200, setQuotations);
      bindCollection<PurchaseOrder>('purchaseOrders', 200, setPurchaseOrders);
      bindCollection<WorkOrder>('workOrders', 200, setWorkOrders);
      bindCollection<LedgerEntry>('ledgerEntries', 300, setLedgerEntries);
      bindCollection<CustomerInquiry>('inquiries', 200, setInquiries);
    } else {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'products'), where('active', '==', true), limit(300)),
          { includeMetadataChanges: true },
          (snap) => {
            markSyncMeta('products', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
            setProducts(snap.docs.map((d) => ({ ...(d.data() as Omit<Product, 'id'>), id: d.id })));
          },
          onSubError('products')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'inquiries'), where('createdBy', '==', uid), limit(100)),
          { includeMetadataChanges: true },
          (snap) => {
            markSyncMeta('inquiries', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
            setInquiries(snap.docs.map((d) => ({ ...(d.data() as Omit<CustomerInquiry, 'id'>), id: d.id })));
          },
          onSubError('inquiries')
        )
      );
      setWarehouses([]);
      setStockMovements([]);
      setCustomers([]);
      setSuppliers([]);
      setInvoices([]);
      setQuotations([]);
      setPurchaseOrders([]);
      setWorkOrders([]);
      setLedgerEntries([]);
    }

    if (isOwner) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          { includeMetadataChanges: true },
          (snap) => {
            markSyncMeta('users', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
            setTeamUsers(snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
          },
          onSubError('users')
        )
      );
    } else {
      setTeamUsers(profile ? [profile] : []);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [canSubscribe, isOwner, isStaff, markSyncMeta, profile, uid]);

  const syncNow = useCallback(async () => {
    if (!isOnline) {
      notify('warning', 'Device is currently offline. Changes are saved locally and will sync automatically when connected.');
      return;
    }
    setSyncingNow(true);
    try {
      await waitForPendingWrites(db);
      setLastSyncedAt(new Date());
      notify('success', 'All local records are synchronized with the cloud.');
    } catch {
      notify('warning', 'Sync is still queued. Please check connectivity and try again.');
    } finally {
      setSyncingNow(false);
    }
  }, [isOnline, notify]);

  const pendingWritesCount = Object.values(pendingSources).filter(Boolean).length;
  const fromCache = Object.values(cacheSources).some(Boolean);

  // Helper to get user UID safely
  const requireUid = () => {
    if (!uid) throw new Error('You must be signed in to perform this action.');
    return uid;
  };

  // ── Settings & Users ───────────────────────────────────────────────────────
  const saveSettings = useCallback(
    async (data: Omit<CompanySettings, 'updatedAt'>) => {
      const ref = doc(db, 'settings', 'company');
      try {
        await setDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
        notify('success', isOnline ? 'Company GST settings saved.' : 'Settings queued offline and will sync automatically.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'settings/company');
      }
    },
    [isOnline, notify]
  );

  const updateTeamMember = useCallback(
    async (targetUid: string, patch: { displayName?: string; role?: UserRole; active?: boolean }) => {
      const existing = teamUsers.find((u) => u.uid === targetUid);
      if (!existing) return;
      const ref = doc(db, 'users', targetUid);
      try {
        await updateDoc(ref, stripUndefined({ ...patch, updatedAt: serverTimestamp() }));
        notify('success', 'Team member updated.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [notify, teamUsers]
  );

  // ── Categories ─────────────────────────────────────────────────────────────
  const saveCategory = useCallback(
    async (data: Omit<Category, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('cat');
      const ref = doc(db, 'categories', id);
      try {
        if (existingId) {
          await updateDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Category updated.');
        } else {
          await setDoc(
            ref,
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', 'Category added.');
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `categories/${id}`);
      }
    },
    [notify, uid]
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'categories', id));
        notify('success', 'Category removed.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `categories/${id}`);
      }
    },
    [notify]
  );

  // ── Warehouses ─────────────────────────────────────────────────────────────
  const saveWarehouse = useCallback(
    async (data: Omit<Warehouse, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('wh');
      const ref = doc(db, 'warehouses', id);
      try {
        if (existingId) {
          await updateDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Warehouse updated.');
        } else {
          await setDoc(
            ref,
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', 'Warehouse created.');
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `warehouses/${id}`);
      }
    },
    [notify, uid]
  );

  const deleteWarehouse = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'warehouses', id));
        notify('success', 'Warehouse deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `warehouses/${id}`);
      }
    },
    [notify]
  );

  const transferStock = useCallback(
    async ({
      product,
      fromWarehouseId,
      toWarehouseId,
      quantity,
      note,
    }: {
      product: Product;
      fromWarehouseId: string;
      toWarehouseId: string;
      quantity: number;
      note?: string;
    }) => {
      const actor = requireUid();
      if (fromWarehouseId === toWarehouseId || quantity <= 0) return;
      const batch = writeBatch(db);
      const nextMap = { ...(product.stockByWarehouse || {}) };
      nextMap[fromWarehouseId] = round2((nextMap[fromWarehouseId] || 0) - quantity);
      nextMap[toWarehouseId] = round2((nextMap[toWarehouseId] || 0) + quantity);
      const nextTotal = round2(Object.values(nextMap).reduce((s, v) => s + (Number(v) || 0), 0));

      batch.update(doc(db, 'products', product.id), {
        stockByWarehouse: nextMap,
        totalStock: nextTotal,
        updatedAt: serverTimestamp(),
      });

      const mvId = makeDocId('mov');
      batch.set(
        doc(db, 'stockMovements', mvId),
        stripUndefined({
          type: 'transfer',
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantityDelta: quantity,
          fromWarehouseId,
          toWarehouseId,
          referenceNo: `TR-${Date.now().toString().slice(-6)}`,
          note: (note || '').slice(0, 240),
          createdBy: actor,
          createdAt: serverTimestamp(),
        })
      );

      try {
        await batch.commit();
        notify('success', `Transferred ${quantity} ${product.unit} of ${product.name}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
      }
    },
    [notify, uid]
  );

  // ── Products ───────────────────────────────────────────────────────────────
  const saveProduct = useCallback(
    async (data: Omit<Product, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('prd');
      const ref = doc(db, 'products', id);
      try {
        if (existingId) {
          await updateDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Product updated.');
        } else {
          const batch = writeBatch(db);
          batch.set(
            ref,
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          if (data.totalStock > 0) {
            const firstWh = Object.keys(data.stockByWarehouse || {}).find((k) => data.stockByWarehouse[k] > 0);
            batch.set(
              doc(db, 'stockMovements', makeDocId('mov')),
              stripUndefined({
                type: 'opening',
                productId: id,
                productName: data.name,
                sku: data.sku,
                quantityDelta: data.totalStock,
                toWarehouseId: firstWh || '',
                referenceNo: 'OPENING',
                note: 'Opening stock balance',
                createdBy: actor,
                createdAt: serverTimestamp(),
              })
            );
          }
          await batch.commit();
          notify('success', 'Product added to inventory.');
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `products/${id}`);
      }
    },
    [notify, uid]
  );

  const adjustStock = useCallback(
    async ({
      product,
      warehouseId,
      quantityDelta,
      note,
    }: {
      product: Product;
      warehouseId: string;
      quantityDelta: number;
      note?: string;
    }) => {
      const actor = requireUid();
      if (quantityDelta === 0) return;
      const batch = writeBatch(db);
      const nextMap = { ...(product.stockByWarehouse || {}) };
      nextMap[warehouseId] = round2((nextMap[warehouseId] || 0) + quantityDelta);
      const nextTotal = round2(Object.values(nextMap).reduce((s, v) => s + (Number(v) || 0), 0));

      batch.update(doc(db, 'products', product.id), {
        stockByWarehouse: nextMap,
        totalStock: nextTotal,
        updatedAt: serverTimestamp(),
      });

      batch.set(
        doc(db, 'stockMovements', makeDocId('mov')),
        stripUndefined({
          type: 'adjustment',
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantityDelta,
          toWarehouseId: quantityDelta > 0 ? warehouseId : '',
          fromWarehouseId: quantityDelta < 0 ? warehouseId : '',
          referenceNo: `ADJ-${Date.now().toString().slice(-6)}`,
          note: (note || 'Manual stock adjustment').slice(0, 240),
          createdBy: actor,
          createdAt: serverTimestamp(),
        })
      );

      try {
        await batch.commit();
        notify('success', 'Stock adjusted and logged.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
      }
    },
    [notify, uid]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'products', id));
        notify('success', 'Product deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `products/${id}`);
      }
    },
    [notify]
  );

  // ── Customers & Suppliers ──────────────────────────────────────────────────
  const saveCustomer = useCallback(
    async (data: Omit<Customer, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('cus');
      const ref = doc(db, 'customers', id);
      try {
        if (existingId) {
          await updateDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Customer updated.');
        } else {
          await setDoc(
            ref,
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', 'Customer added.');
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `customers/${id}`);
      }
    },
    [notify, uid]
  );

  const deleteCustomer = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'customers', id));
        notify('success', 'Customer removed.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `customers/${id}`);
      }
    },
    [notify]
  );

  const saveSupplier = useCallback(
    async (data: Omit<Supplier, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('sup');
      const ref = doc(db, 'suppliers', id);
      try {
        if (existingId) {
          await updateDoc(ref, stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Supplier updated.');
        } else {
          await setDoc(
            ref,
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', 'Supplier added.');
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `suppliers/${id}`);
      }
    },
    [notify, uid]
  );

  const deleteSupplier = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'suppliers', id));
        notify('success', 'Supplier removed.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `suppliers/${id}`);
      }
    },
    [notify]
  );

  // ── Invoices ───────────────────────────────────────────────────────────────
  const createInvoice = useCallback(
    async (data: Omit<Invoice, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>): Promise<Invoice> => {
      const actor = requireUid();
      const id = makeDocId('inv');
      const batch = writeBatch(db);
      const actorName = (profile?.displayName || firebaseUser?.displayName || 'Staff').slice(0, 100);

      const invoicePayload = stripUndefined({
        ...data,
        createdBy: actor,
        createdByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'invoices', id), invoicePayload);

      // Atomic stock deduction per linked product
      const whId = data.warehouseId || '';
      for (const item of data.items) {
        if (!item.productId) continue;
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) continue;
        const nextMap = { ...(prod.stockByWarehouse || {}) };
        if (whId) {
          nextMap[whId] = round2((nextMap[whId] || 0) - item.quantity);
        } else {
          const fallbackWh = Object.keys(nextMap)[0] || 'default';
          nextMap[fallbackWh] = round2((nextMap[fallbackWh] || 0) - item.quantity);
        }
        const nextTotal = round2(Object.values(nextMap).reduce((s, v) => s + (Number(v) || 0), 0));
        batch.update(doc(db, 'products', prod.id), {
          stockByWarehouse: nextMap,
          totalStock: nextTotal,
          updatedAt: serverTimestamp(),
        });
        batch.set(
          doc(db, 'stockMovements', makeDocId('mov')),
          stripUndefined({
            type: 'sale',
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            quantityDelta: -item.quantity,
            fromWarehouseId: whId || undefined,
            referenceNo: data.invoiceNo,
            note: `Invoice to ${data.customerName}`.slice(0, 240),
            createdBy: actor,
            createdAt: serverTimestamp(),
          })
        );
      }

      // Update customer balance due if linked & unpaid/partial
      if (data.customerId && data.balanceDue > 0) {
        const cust = customers.find((c) => c.id === data.customerId);
        if (cust) {
          batch.update(doc(db, 'customers', cust.id), {
            balanceDue: round2((cust.balanceDue || 0) + data.balanceDue),
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Post receipt/income ledger entry if paid > 0
      if (data.paidAmount > 0) {
        const ledgerMode: 'cash' | 'upi' | 'card' | 'bank' =
          data.paymentMode === 'upi' || data.paymentMode === 'card' || data.paymentMode === 'bank'
            ? data.paymentMode
            : 'cash';
        batch.set(
          doc(db, 'ledgerEntries', makeDocId('led')),
          stripUndefined({
            entryDate: data.invoiceDate,
            type: 'income',
            category: 'Showroom Sales',
            partyType: 'customer',
            partyId: data.customerId || undefined,
            partyName: data.customerName,
            paymentMode: ledgerMode,
            amount: data.paidAmount,
            taxableAmount: data.taxableTotal,
            gstAmount: round2(data.cgstTotal + data.sgstTotal + data.igstTotal),
            referenceNo: data.invoiceNo,
            note: `POS GST Invoice (${data.taxMode === 'intra' ? 'CGST+SGST' : 'IGST'})`,
            createdBy: actor,
            createdAt: serverTimestamp(),
          })
        );
      }

      // Mark source quotation converted if provided
      if (data.quotationId) {
        batch.update(doc(db, 'quotations', data.quotationId), {
          status: 'converted',
          convertedInvoiceId: id,
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
        notify('success', isOnline ? `Invoice ${data.invoiceNo} generated.` : `Invoice ${data.invoiceNo} saved offline.`);
        return { ...(data as Invoice), id, createdBy: actor, createdByName: actorName };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `invoices/${id}`);
      }
    },
    [customers, firebaseUser?.displayName, isOnline, notify, products, profile?.displayName, uid]
  );

  const recordInvoicePayment = useCallback(
    async (invoice: Invoice, addAmount: number, paymentMode: 'cash' | 'upi' | 'card' | 'bank') => {
      const actor = requireUid();
      if (addAmount <= 0) return;
      const batch = writeBatch(db);
      const nextPaid = round2(Math.min(invoice.grandTotal, (invoice.paidAmount || 0) + addAmount));
      const nextBalance = round2(Math.max(0, invoice.grandTotal - nextPaid));
      const nextStatus: InvoiceStatus = nextBalance <= 0.01 ? 'paid' : 'partial';

      batch.update(doc(db, 'invoices', invoice.id), {
        paidAmount: nextPaid,
        balanceDue: nextBalance,
        paymentMode,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      if (invoice.customerId) {
        const cust = customers.find((c) => c.id === invoice.customerId);
        if (cust) {
          batch.update(doc(db, 'customers', cust.id), {
            balanceDue: round2(Math.max(0, (cust.balanceDue || 0) - addAmount)),
            updatedAt: serverTimestamp(),
          });
        }
      }

      batch.set(
        doc(db, 'ledgerEntries', makeDocId('led')),
        stripUndefined({
          entryDate: new Date().toISOString().slice(0, 10),
          type: 'receipt',
          category: 'Invoice Payment',
          partyType: 'customer',
          partyId: invoice.customerId || undefined,
          partyName: invoice.customerName,
          paymentMode,
          amount: round2(addAmount),
          referenceNo: invoice.invoiceNo,
          note: `Payment received against ${invoice.invoiceNo}`,
          createdBy: actor,
          createdAt: serverTimestamp(),
        })
      );

      try {
        await batch.commit();
        notify('success', `Recorded payment for ${invoice.invoiceNo}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `invoices/${invoice.id}`);
      }
    },
    [customers, notify, uid]
  );

  const updateInvoiceStatus = useCallback(
    async (invoice: Invoice, status: InvoiceStatus) => {
      try {
        await updateDoc(doc(db, 'invoices', invoice.id), { status, updatedAt: serverTimestamp() });
        notify('success', `Invoice marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `invoices/${invoice.id}`);
      }
    },
    [notify]
  );

  const deleteInvoice = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'invoices', id));
        notify('success', 'Invoice deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `invoices/${id}`);
      }
    },
    [notify]
  );

  // ── Quotations ─────────────────────────────────────────────────────────────
  const saveQuotation = useCallback(
    async (data: Omit<Quotation, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('qtn');
      const actorName = (profile?.displayName || firebaseUser?.displayName || 'Staff').slice(0, 100);
      try {
        if (existingId) {
          await updateDoc(doc(db, 'quotations', id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Quotation updated.');
        } else {
          await setDoc(
            doc(db, 'quotations', id),
            stripUndefined({
              ...data,
              createdBy: actor,
              createdByName: actorName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          notify('success', `Quotation ${data.quotationNo} created.`);
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `quotations/${id}`);
      }
    },
    [firebaseUser?.displayName, notify, profile?.displayName, uid]
  );

  const updateQuotationStatus = useCallback(
    async (id: string, status: QuotationStatus, convertedInvoiceId?: string) => {
      try {
        await updateDoc(
          doc(db, 'quotations', id),
          stripUndefined({ status, convertedInvoiceId, updatedAt: serverTimestamp() })
        );
        notify('success', `Quotation marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `quotations/${id}`);
      }
    },
    [notify]
  );

  const deleteQuotation = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'quotations', id));
        notify('success', 'Quotation deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `quotations/${id}`);
      }
    },
    [notify]
  );

  // ── Purchase Orders ────────────────────────────────────────────────────────
  const savePurchaseOrder = useCallback(
    async (data: Omit<PurchaseOrder, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('po');
      try {
        if (existingId) {
          await updateDoc(doc(db, 'purchaseOrders', id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Purchase order updated.');
        } else {
          await setDoc(
            doc(db, 'purchaseOrders', id),
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', `Purchase Order ${data.poNo} created.`);
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `purchaseOrders/${id}`);
      }
    },
    [notify, uid]
  );

  const receivePurchaseOrder = useCallback(
    async (po: PurchaseOrder, receivedMap: Record<number, number>) => {
      const actor = requireUid();
      const batch = writeBatch(db);
      let allReceived = true;
      let anyReceived = false;
      let receivedValue = 0;

      const updatedItems: LineItem[] = po.items.map((item, idx) => {
        const addQty = Math.max(0, Number(receivedMap[idx] || 0));
        const prevQty = Number(item.receivedQty || 0);
        const nextReceived = Math.min(item.quantity, round2(prevQty + addQty));
        if (nextReceived < item.quantity) allReceived = false;
        if (addQty > 0) {
          anyReceived = true;
          const unitTotal = item.quantity > 0 ? item.lineTotal / item.quantity : 0;
          receivedValue += unitTotal * addQty;
          if (item.productId) {
            const prod = products.find((p) => p.id === item.productId);
            if (prod) {
              const nextMap = { ...(prod.stockByWarehouse || {}) };
              nextMap[po.warehouseId] = round2((nextMap[po.warehouseId] || 0) + addQty);
              const nextTotal = round2(Object.values(nextMap).reduce((s, v) => s + (Number(v) || 0), 0));
              batch.update(doc(db, 'products', prod.id), {
                stockByWarehouse: nextMap,
                totalStock: nextTotal,
                updatedAt: serverTimestamp(),
              });
              batch.set(
                doc(db, 'stockMovements', makeDocId('mov')),
                stripUndefined({
                  type: 'purchase',
                  productId: prod.id,
                  productName: prod.name,
                  sku: prod.sku,
                  quantityDelta: addQty,
                  toWarehouseId: po.warehouseId,
                  referenceNo: po.poNo,
                  note: `GRN from ${po.supplierName}`.slice(0, 240),
                  createdBy: actor,
                  createdAt: serverTimestamp(),
                })
              );
            }
          }
        }
        return { ...item, receivedQty: nextReceived };
      });

      const nextStatus: PurchaseOrderStatus = allReceived ? 'received' : anyReceived ? 'partial' : po.status;
      batch.update(doc(db, 'purchaseOrders', po.id), {
        items: updatedItems,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      if (anyReceived && po.supplierId && receivedValue > 0) {
        const sup = suppliers.find((s) => s.id === po.supplierId);
        if (sup) {
          batch.update(doc(db, 'suppliers', sup.id), {
            payableBalance: round2((sup.payableBalance || 0) + receivedValue),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
        notify('success', `Goods received updated for ${po.poNo}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `purchaseOrders/${po.id}`);
      }
    },
    [notify, products, suppliers, uid]
  );

  const updatePurchaseOrderStatus = useCallback(
    async (id: string, status: PurchaseOrderStatus) => {
      try {
        await updateDoc(doc(db, 'purchaseOrders', id), { status, updatedAt: serverTimestamp() });
        notify('success', `Purchase order marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `purchaseOrders/${id}`);
      }
    },
    [notify]
  );

  const deletePurchaseOrder = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'purchaseOrders', id));
        notify('success', 'Purchase order deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `purchaseOrders/${id}`);
      }
    },
    [notify]
  );

  // ── Work Orders ────────────────────────────────────────────────────────────
  const saveWorkOrder = useCallback(
    async (data: Omit<WorkOrder, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      const actor = requireUid();
      const id = existingId || makeDocId('wo');
      try {
        if (existingId) {
          await updateDoc(doc(db, 'workOrders', id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
          notify('success', 'Work order updated.');
        } else {
          await setDoc(
            doc(db, 'workOrders', id),
            stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
          notify('success', `Work order ${data.woNo} created.`);
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `workOrders/${id}`);
      }
    },
    [notify, uid]
  );

  const updateWorkOrderStatus = useCallback(
    async (id: string, status: WorkOrderStatus) => {
      try {
        await updateDoc(doc(db, 'workOrders', id), { status, updatedAt: serverTimestamp() });
        notify('success', `Work order marked as ${status.replace('_', ' ')}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `workOrders/${id}`);
      }
    },
    [notify]
  );

  const deleteWorkOrder = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'workOrders', id));
        notify('success', 'Work order deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `workOrders/${id}`);
      }
    },
    [notify]
  );

  // ── Ledger ─────────────────────────────────────────────────────────────────
  const addLedgerEntry = useCallback(
    async (data: Omit<LedgerEntry, 'id' | 'createdBy' | 'createdAt'>) => {
      const actor = requireUid();
      const id = makeDocId('led');
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'ledgerEntries', id),
        stripUndefined({ ...data, createdBy: actor, createdAt: serverTimestamp() })
      );

      // Keep party balances synchronized when recording receipts/payments
      if (data.type === 'receipt' && data.partyType === 'customer' && data.partyId) {
        const cust = customers.find((c) => c.id === data.partyId);
        if (cust) {
          batch.update(doc(db, 'customers', cust.id), {
            balanceDue: round2(Math.max(0, (cust.balanceDue || 0) - data.amount)),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (data.type === 'payment' && data.partyType === 'supplier' && data.partyId) {
        const sup = suppliers.find((s) => s.id === data.partyId);
        if (sup) {
          batch.update(doc(db, 'suppliers', sup.id), {
            payableBalance: round2(Math.max(0, (sup.payableBalance || 0) - data.amount)),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
        notify('success', 'Ledger entry posted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `ledgerEntries/${id}`);
      }
    },
    [customers, notify, suppliers, uid]
  );

  const deleteLedgerEntry = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'ledgerEntries', id));
        notify('success', 'Ledger entry removed.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `ledgerEntries/${id}`);
      }
    },
    [notify]
  );

  // ── Customer Inquiries ─────────────────────────────────────────────────────
  const submitInquiry = useCallback(
    async (data: Omit<CustomerInquiry, 'id' | 'status' | 'adminNote' | 'createdBy' | 'createdAt' | 'updatedAt'>) => {
      const actor = requireUid();
      const id = makeDocId('inq');
      try {
        await setDoc(
          doc(db, 'inquiries', id),
          stripUndefined({
            ...data,
            status: 'new',
            createdBy: actor,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        notify('success', `Inquiry ${data.inquiryNo} submitted. Our team will reach out shortly.`);
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `inquiries/${id}`);
      }
    },
    [notify, uid]
  );

  const updateInquiryStatus = useCallback(
    async (id: string, status: InquiryStatus, adminNote?: string) => {
      try {
        await updateDoc(
          doc(db, 'inquiries', id),
          stripUndefined({ status, adminNote, updatedAt: serverTimestamp() })
        );
        notify('success', `Inquiry marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `inquiries/${id}`);
      }
    },
    [notify]
  );

  const deleteInquiry = useCallback(
    async (id: string) => {
      try {
        await deleteDoc(doc(db, 'inquiries', id));
        notify('success', 'Inquiry deleted.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `inquiries/${id}`);
      }
    },
    [notify]
  );

  return (
    <StoreContext.Provider
      value={{
        settings,
        settingsConfigured,
        loading,
        isOnline,
        pendingWritesCount,
        lastSyncedAt,
        fromCache,
        syncingNow,
        syncNow,
        teamUsers,
        categories,
        warehouses,
        products,
        stockMovements,
        customers,
        suppliers,
        invoices,
        quotations,
        purchaseOrders,
        workOrders,
        ledgerEntries,
        inquiries,
        toasts,
        notify,
        dismissToast,
        saveSettings,
        updateTeamMember,
        saveCategory,
        deleteCategory,
        saveWarehouse,
        deleteWarehouse,
        transferStock,
        saveProduct,
        adjustStock,
        deleteProduct,
        saveCustomer,
        deleteCustomer,
        saveSupplier,
        deleteSupplier,
        createInvoice,
        recordInvoicePayment,
        updateInvoiceStatus,
        deleteInvoice,
        saveQuotation,
        updateQuotationStatus,
        deleteQuotation,
        savePurchaseOrder,
        receivePurchaseOrder,
        updatePurchaseOrderStatus,
        deletePurchaseOrder,
        saveWorkOrder,
        updateWorkOrderStatus,
        deleteWorkOrder,
        addLedgerEntry,
        deleteLedgerEntry,
        submitInquiry,
        updateInquiryStatus,
        deleteInquiry,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
