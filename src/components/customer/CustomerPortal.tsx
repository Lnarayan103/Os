import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Search,
  Plus,
  Minus,
  Trash2,
  Send,
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  LogOut,
  ArrowRight,
  Download,
  RefreshCw,
  ClipboardList,
  User as UserIcon,
  CheckCircle2,
  Package,
  Lock,
  Wrench,
  MessageCircle,
  QrCode,
  Sparkles,
  FileText,
  X,
  CreditCard,
} from 'lucide-react';
import { PaymentCheckoutModal } from './PaymentCheckoutModal';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  showroomApi,
  type ApiCatalogProduct,
  type ApiStoreProfile,
  type PublicBusinessProfile,
  type PublicShowroomPayload,
} from '../../lib/apiClient';
import type { Category, CustomerInquiry, InquiryItem, InquiryStatus, ServiceOffering } from '../../types/erp';
import { formatINR, generateDocNumber, round2 } from '../../lib/gst';
import { Button, EmptyState, Field, Input, Modal, SectionCard, StatusText, Textarea } from '../ui/Primitives';

const BACKDROP_URL = '/src/assets/images/showroom_auth_backdrop_1797729849226.jpg';
const ICON_URL = '/src/assets/images/showroom_app_icon_1797729848632.jpg';

type PortalView = 'home' | 'services' | 'catalog' | 'quote' | 'inquiries' | 'contact';

interface BasketItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  salePrice: number;
  gstRate: number;
  quantity: number;
}

const INQUIRY_STATUS_META: Record<InquiryStatus, { label: string; tone: 'neutral' | 'ok' | 'warn' | 'accent' }> = {
  new: { label: 'New', tone: 'warn' },
  contacted: { label: 'Contacted', tone: 'accent' },
  quoted: { label: 'Quoted', tone: 'ok' },
  closed: { label: 'Closed', tone: 'neutral' },
};

function safeTelHref(raw: string): string | null {
  const cleaned = raw.replace(/[^\d+]/g, '');
  return cleaned.length >= 6 ? `tel:${cleaned}` : null;
}

function safeWhatsappHref(raw: string, text?: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${query}`;
}

function safeMailtoHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes('@') || /\s/.test(trimmed)) return null;
  return `mailto:${trimmed}`;
}

export function CustomerPortal({ onSwitchToAdmin }: { onSwitchToAdmin: () => void }) {
  const {
    firebaseUser,
    profile,
    needsVerification,
    authError,
    providerSetupHint,
    isStaff,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resendVerification,
    refreshUser,
    signOut,
    clearAuthError,
  } = useAuth();

  const {
    settings: storeSettings,
    categories: storeCategories,
    products: storeProducts,
    inquiries: storeInquiries,
    isOnline,
    submitInquiry,
    notify,
  } = useStore();

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const initialView: PortalView =
    typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/services')
      ? 'services'
      : 'home';

  const [activeView, setActiveView] = useState<PortalView>(initialView);
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedServiceCategory, setSelectedServiceCategory] = useState('');
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payReceiptParam, setPayReceiptParam] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const raw = new URLSearchParams(window.location.search).get('pay') || '';
    return /^NSS-PAY-\d{4,10}$/i.test(raw.trim()) ? raw.trim().toUpperCase() : undefined;
  });

  useEffect(() => {
    if (payReceiptParam) {
      setPayModalOpen(true);
    }
  }, [payReceiptParam]);

  // Public business profile & published services (accessible WITHOUT sign-in)
  const [publicData, setPublicData] = useState<PublicShowroomPayload | null>(null);
  const [publicLoading, setPublicLoading] = useState(false);

  // Authenticated API-backed live data (synced with Admin ERP REST API)
  const [apiStore, setApiStore] = useState<ApiStoreProfile | null>(null);
  const [apiCategories, setApiCategories] = useState<Category[] | null>(null);
  const [apiProducts, setApiProducts] = useState<ApiCatalogProduct[] | null>(null);
  const [apiInquiries, setApiInquiries] = useState<CustomerInquiry[] | null>(null);
  const [apiLoading, setApiLoading] = useState(false);

  // Sign-in form state for visitors
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);

  // Inquiry / Service booking form
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [bookedService, setBookedService] = useState<ServiceOffering | null>(null);
  const [submittingInquiry, setSubmittingInquiry] = useState(false);

  const isSignedInVerified = Boolean(firebaseUser && !needsVerification);

  const loadPublicShowroom = useCallback(async () => {
    setPublicLoading(true);
    try {
      const res = await showroomApi.getPublicShowroom();
      setPublicData(res);
    } catch {
      // Quietly keep defaults / storeSettings fallback when offline
    } finally {
      setPublicLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicShowroom();
  }, [loadPublicShowroom]);

  const loadFromApi = useCallback(async () => {
    if (!isSignedInVerified || !isOnline) return;
    setApiLoading(true);
    try {
      const [storeRes, catRes, prodRes, inqRes] = await Promise.all([
        showroomApi.getStore(),
        showroomApi.getCategories(),
        showroomApi.getProducts(),
        showroomApi.getInquiries(),
      ]);
      setApiStore(storeRes);
      setApiCategories(catRes.items);
      setApiProducts(prodRes.items);
      setApiInquiries(inqRes.items);
    } catch {
      // Fall back quietly to Firestore offline-cached StoreContext
    } finally {
      setApiLoading(false);
    }
  }, [isOnline, isSignedInVerified]);

  useEffect(() => {
    if (isSignedInVerified && isOnline) {
      void loadFromApi();
    }
  }, [isSignedInVerified, isOnline, loadFromApi]);

  useEffect(() => {
    if (isSignedInVerified && authModalOpen) {
      setAuthModalOpen(false);
    }
  }, [isSignedInVerified, authModalOpen]);

  const businessProfile = useMemo<PublicBusinessProfile>(() => {
    const pub = publicData?.profile;
    return {
      businessName: pub?.businessName || apiStore?.businessName || storeSettings.businessName || 'Narayan Smart Showroom',
      legalName: pub?.legalName || apiStore?.legalName || storeSettings.legalName || '',
      tagline: pub?.tagline || 'Quality Products, Custom Orders & Trusted Local Services',
      description:
        pub?.description ||
        'Direct from our personal showroom — explore genuine products, request transparent GST quotations, and book on-site or consultation services.',
      gstin: pub?.gstin || apiStore?.gstin || storeSettings.gstin || '',
      stateName: pub?.stateName || apiStore?.stateName || storeSettings.stateName || '',
      stateCode: pub?.stateCode || apiStore?.stateCode || storeSettings.stateCode || '27',
      address: pub?.address || apiStore?.address || storeSettings.address || '',
      phone: pub?.phone || apiStore?.phone || storeSettings.phone || '',
      whatsapp: pub?.whatsapp || pub?.phone || apiStore?.phone || storeSettings.phone || '',
      email: pub?.email || apiStore?.email || storeSettings.email || '',
      hours: pub?.hours || '',
      upiId: pub?.upiId || apiStore?.upiId || storeSettings.upiId || '',
    };
  }, [apiStore, publicData?.profile, storeSettings]);

  const services = useMemo<ServiceOffering[]>(
    () => (publicData?.services || []).filter((s) => s.active !== false),
    [publicData?.services]
  );

  const serviceCategories = useMemo(() => {
    const set = new Set<string>();
    for (const s of services) {
      if (s.category?.trim()) set.add(s.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [services]);

  const filteredServices = useMemo(
    () =>
      selectedServiceCategory
        ? services.filter((s) => s.category.trim() === selectedServiceCategory)
        : services,
    [selectedServiceCategory, services]
  );

  const publicCategories = publicData?.categories || [];
  const categories = apiCategories ?? storeCategories;

  const catalogProducts = useMemo<ApiCatalogProduct[]>(() => {
    if (apiProducts) return apiProducts;
    return storeProducts
      .filter((p) => p.active !== false)
      .map((p) => {
        const gstAmount = round2((p.salePrice * p.gstRate) / 100);
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          categoryId: p.categoryId,
          categoryName: p.categoryName,
          hsnCode: p.hsnCode,
          unit: p.unit,
          gstRate: p.gstRate,
          salePrice: p.salePrice,
          mrp: p.mrp,
          gstAmount,
          priceInclGst: round2(p.salePrice + gstAmount),
          availability: p.totalStock <= 0 ? 'on_order' : p.totalStock <= p.reorderLevel ? 'low_stock' : 'in_stock',
          attributes: p.attributes,
          description: p.description,
          active: p.active,
        };
      });
  }, [apiProducts, storeProducts]);

  const myInquiries = useMemo(() => {
    const source = apiInquiries ?? storeInquiries;
    if (!firebaseUser) return [];
    return source
      .filter((i) => !isStaff || i.createdBy === firebaseUser.uid)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [apiInquiries, firebaseUser, isStaff, storeInquiries]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalogProducts
      .filter((p) => !selectedCategoryId || p.categoryId === selectedCategoryId)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.categoryName || '').toLowerCase().includes(q) ||
          (p.hsnCode || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
      );
  }, [catalogProducts, search, selectedCategoryId]);

  const basketCount = basket.reduce((s, item) => s + item.quantity, 0);
  const basketTotals = useMemo(() => {
    let taxable = 0;
    let gst = 0;
    for (const item of basket) {
      const sub = round2(item.salePrice * item.quantity);
      taxable += sub;
      gst += round2((sub * item.gstRate) / 100);
    }
    return { taxable: round2(taxable), gst: round2(gst), total: round2(taxable + gst) };
  }, [basket]);

  const categoryDefMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const telHref = safeTelHref(businessProfile.phone);
  const waHref = safeWhatsappHref(
    businessProfile.whatsapp,
    `Hello ${businessProfile.businessName}, I would like to inquire about your products or services.`
  );
  const mailHref = safeMailtoHref(businessProfile.email);

  const navigateView = (view: PortalView) => {
    setActiveView(view);
    if (typeof window !== 'undefined') {
      const targetPath = view === 'services' ? '/services' : '/customer';
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const addToBasket = (p: ApiCatalogProduct) => {
    setBasket((prev) => {
      const existing = prev.find((x) => x.productId === p.id);
      if (existing) {
        return prev.map((x) => (x.productId === p.id ? { ...x, quantity: x.quantity + 1 } : x));
      }
      return [
        ...prev,
        {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          salePrice: p.salePrice,
          gstRate: p.gstRate,
          quantity: 1,
        },
      ];
    });
    notify('success', `Added ${p.name} to quote basket.`);
  };

  const updateBasketQty = (productId: string, delta: number) => {
    setBasket((prev) =>
      prev
        .map((x) => (x.productId === productId ? { ...x, quantity: Math.max(0, x.quantity + delta) } : x))
        .filter((x) => x.quantity > 0)
    );
  };

  const startServiceBooking = (service: ServiceOffering) => {
    setBookedService(service);
    setSubject(`Service Request: ${service.name}`);
    setMessage((prev) =>
      prev.trim()
        ? prev
        : `Interested in booking "${service.name}"${service.priceLabel ? ` (${service.priceLabel})` : ''}. Preferred date/location: `
    );
    navigateView('quote');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword) return;
    setAuthBusy(true);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(authEmail, authPassword);
      } else {
        await signUpWithEmail(authName, authEmail, authPassword);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedInVerified || !firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    const cleanSubject =
      subject.trim() ||
      (bookedService
        ? `Service Request: ${bookedService.name}`
        : basket.length
          ? `Quote Request (${basketCount} items)`
          : 'Business Inquiry');
    const items: InquiryItem[] = basket.map((b) => ({
      productId: b.productId,
      sku: b.sku,
      name: b.name,
      quantity: b.quantity,
      unit: b.unit,
      salePrice: b.salePrice,
      gstRate: b.gstRate,
    }));
    const inquiryNo = generateDocNumber('INQ', myInquiries.length);
    const customerName =
      profile?.displayName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Customer';
    const customerEmail = firebaseUser.email || '';

    setSubmittingInquiry(true);
    try {
      if (isOnline) {
        try {
          await showroomApi.createInquiry({
            inquiryNo,
            customerName,
            customerEmail,
            phone: phone.trim(),
            subject: cleanSubject,
            message: message.trim(),
            items,
          });
          notify('success', `Request ${inquiryNo} sent directly to ${businessProfile.businessName}.`);
          await loadFromApi();
        } catch {
          await submitInquiry({
            inquiryNo,
            customerName,
            customerEmail,
            phone: phone.trim(),
            subject: cleanSubject,
            message: message.trim(),
            items,
          });
        }
      } else {
        await submitInquiry({
          inquiryNo,
          customerName,
          customerEmail,
          phone: phone.trim(),
          subject: cleanSubject,
          message: message.trim(),
          items,
        });
      }
      setBasket([]);
      setBookedService(null);
      setSubject('');
      setMessage('');
      navigateView('inquiries');
    } finally {
      setSubmittingInquiry(false);
    }
  };

  const renderInstallBtn = () => {
    if (isInstalled) return null;
    if (isInstallable) {
      return (
        <Button variant="secondary" size="sm" onClick={install}>
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Install App</span>
        </Button>
      );
    }
    if (isIOS) {
      return (
        <Button variant="secondary" size="sm" onClick={() => setIosGuideOpen(true)}>
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Install</span>
        </Button>
      );
    }
    return null;
  };

  const renderAuthCard = (compact = false) => {
    if (firebaseUser && needsVerification) {
      return (
        <div className={`${compact ? '' : 'bg-[#16120F] border border-[#2E251E] rounded-lg p-6'} space-y-4`}>
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-6 h-6 text-[#D99B58]" />
            <div>
              <h3 className="text-base font-semibold text-[#F5EFE8]">Verify Your Email</h3>
              <p className="text-xs text-[#8C8177]">{firebaseUser.email}</p>
            </div>
          </div>
          <p className="text-xs text-[#A69B90] leading-relaxed">
            Confirm the verification link sent to your email address to access live pricing, submit requests, and track updates.
          </p>
          {verificationSent && <p className="text-xs text-[#48C288]">Verification link resent to your inbox.</p>}
          {authError && <p className="text-xs text-[#E66B6B]">{authError}</p>}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="primary"
              className="flex-1"
              disabled={authBusy}
              onClick={async () => {
                setAuthBusy(true);
                await refreshUser();
                setAuthBusy(false);
              }}
            >
              <RefreshCw className="w-4 h-4" />
              I Verified — Continue
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await resendVerification();
                setVerificationSent(true);
              }}
            >
              Resend
            </Button>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="text-xs text-[#8C8177] hover:text-[#F5EFE8] cursor-pointer"
          >
            Sign out and use a different account
          </button>
        </div>
      );
    }

    return (
      <div className={`${compact ? '' : 'bg-[#16120F] border border-[#2E251E] rounded-lg p-6 shadow-2xl'} space-y-4`}>
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-[#F5EFE8]">
            {authMode === 'signin' ? 'Customer Sign In' : 'Create Customer Account'}
          </h3>
          <p className="text-xs text-[#8C8177]">
            Sign in to view live product pricing, book services, and track your inquiries.
          </p>
        </div>

        <button
          type="button"
          onClick={signInWithGoogle}
          className="w-full min-h-[42px] flex items-center justify-center gap-3 px-4 py-2 rounded-md bg-[#F5EFE8] hover:bg-white text-[#110E0C] text-sm font-semibold transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
          Continue with Google
        </button>

        <div className="flex items-center gap-3 text-[11px] text-[#6E6359]">
          <span className="h-px flex-1 bg-[#2A211B]" />
          <span>or with email</span>
          <span className="h-px flex-1 bg-[#2A211B]" />
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-3">
          {authMode === 'signup' && (
            <Field label="Full Name" required>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Your name"
                  className="pl-9"
                />
              </div>
            </Field>
          )}
          <Field label="Email" required>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-9"
              />
            </div>
          </Field>
          <Field label="Password" required>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="password"
                required
                minLength={6}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="pl-9"
              />
            </div>
          </Field>
          {authError && (
            <div className="bg-[#2B1717] border border-[#4E2828] rounded-md px-3 py-2 text-xs text-[#F2A6A6]">
              {authError}
              {providerSetupHint && (
                <p className="mt-1 text-[#D9C7B8]">
                  Use Google Sign-In above or enable Email/Password inside authentication settings.
                </p>
              )}
            </div>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={authBusy}>
            {authBusy ? 'Please wait...' : authMode === 'signin' ? 'Sign In' : 'Create Account'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        <p className="text-center text-xs text-[#8C8177]">
          {authMode === 'signin' ? 'New here? ' : 'Already have an account? '}
          <button
            type="button"
            onClick={() => {
              clearAuthError();
              setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
            }}
            className="text-[#D99B58] hover:text-[#F5EFE8] font-medium cursor-pointer"
          >
            {authMode === 'signin' ? 'Create account' : 'Sign in'}
          </button>
        </p>
      </div>
    );
  };

  const navItems: Array<{ id: PortalView; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'services', label: 'Services' },
    { id: 'catalog', label: 'Catalog' },
    { id: 'quote', label: `Request Quote${basketCount ? ` (${basketCount})` : ''}` },
    ...(isSignedInVerified ? [{ id: 'inquiries' as PortalView, label: 'My Inquiries' }] : []),
    { id: 'contact', label: 'Contact' },
  ];

  const renderServiceCard = (service: ServiceOffering) => (
    <article
      key={service.id}
      className="bg-[#16120F] border border-[#2A211B] rounded-lg p-5 flex flex-col justify-between gap-4 hover:border-[#4A3A2B] transition-colors"
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="w-9 h-9 rounded-md bg-[#231C16] border border-[#362B22] flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4 text-[#D99B58]" />
          </div>
          {service.category && (
            <span className="text-[11px] uppercase tracking-[0.08em] text-[#A69B90] pt-1">
              {service.category}
            </span>
          )}
        </div>
        <h3 className="text-base font-semibold text-[#F5EFE8] leading-snug">{service.name}</h3>
        {service.description && (
          <p className="text-xs sm:text-sm text-[#A69B90] leading-relaxed">{service.description}</p>
        )}
      </div>

      <div className="pt-4 border-t border-[#241D17] space-y-3">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="font-mono font-semibold text-[#D99B58] text-sm">
            {service.priceLabel || 'Custom Quote'}
          </span>
          {service.turnaround && <span className="text-[#8C8177]">{service.turnaround}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" className="flex-1" onClick={() => startServiceBooking(service)}>
            Book / Request Service
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
          {waHref && (
            <a
              href={
                safeWhatsappHref(
                  businessProfile.whatsapp,
                  `Hello ${businessProfile.businessName}, I would like to ask about "${service.name}".`
                ) || waHref
              }
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Ask on WhatsApp about ${service.name}`}
              className="inline-flex items-center justify-center w-9 h-9 rounded-md border border-[#2E3C2F] bg-[#141F16] text-[#5ED18F] hover:bg-[#1C2C1F] transition-colors shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>
    </article>
  );

  return (
    <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex flex-col">
      {/* Standalone Personal Business & Customer Header (No Admin Chrome) */}
      <header className="sticky top-0 z-30 h-16 bg-[#0C0A09]/95 backdrop-blur-sm border-b border-[#241D17] px-4 sm:px-6 lg:px-10">
        <div className="h-full max-w-7xl mx-auto flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigateView('home')}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
          >
            <img
              src={ICON_URL}
              alt={businessProfile.businessName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-md object-cover border border-[#3A2E24] shrink-0"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-base font-semibold text-[#F5EFE8] truncate">
                {businessProfile.businessName}
              </p>
              <p className="text-[11px] text-[#8C8177] truncate hidden sm:block">
                {businessProfile.tagline}
              </p>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary website navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateView(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeView === item.id
                    ? 'bg-[#261E18] text-[#D99B58]'
                    : 'text-[#A69B90] hover:text-[#F5EFE8] hover:bg-[#181411]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPayReceiptParam(undefined);
                setPayModalOpen(true);
              }}
            >
              <CreditCard className="w-3.5 h-3.5 text-[#D99B58]" />
              <span>Pay Online</span>
            </Button>
            {renderInstallBtn()}
            {basketCount > 0 && (
              <button
                type="button"
                onClick={() => navigateView('quote')}
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-md border border-[#322820] bg-[#181411] text-xs font-medium text-[#D99B58] cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span className="font-mono">{basketCount}</span>
              </button>
            )}
            {isSignedInVerified ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateView('inquiries')}
                  className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-[#2A211B] bg-[#16120F] text-xs text-[#E8DDD1] hover:border-[#4A3A2B] cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5 text-[#D99B58]" />
                  <span className="max-w-[120px] truncate">
                    {profile?.displayName || firebaseUser?.displayName || 'My Account'}
                  </span>
                </button>
                <Button variant="secondary" size="sm" onClick={signOut} title="Sign Out">
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </Button>
              </div>
            ) : (
              <Button variant="primary" size="sm" onClick={() => setAuthModalOpen(true)}>
                <UserIcon className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile & Tablet Compact Navigation Strip */}
      <div className="lg:hidden sticky top-16 z-20 bg-[#110E0C]/95 backdrop-blur-sm border-b border-[#241D17] px-3 py-2 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateView(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                activeView === item.id
                  ? 'bg-[#261E18] text-[#D99B58]'
                  : 'text-[#A69B90] hover:text-[#F5EFE8]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1">
        {/* HOME — Public Personal Business Showcase */}
        {activeView === 'home' && (
          <div>
            <section className="relative overflow-hidden border-b border-[#241D17]">
              <img
                src={BACKDROP_URL}
                alt={businessProfile.businessName}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center opacity-40"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0C0A09] via-[#0C0A09]/88 to-[#0C0A09]/65" />

              <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 sm:py-20 lg:py-24 grid lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-7 space-y-6">
                  <p className="text-xs font-medium uppercase tracking-[0.16em] text-[#D99B58]">
                    {businessProfile.legalName || businessProfile.businessName}
                  </p>
                  <h1 className="text-3xl sm:text-5xl font-semibold text-[#F5EFE8] leading-[1.12] tracking-tight">
                    {businessProfile.tagline}
                  </h1>
                  <p className="text-sm sm:text-base text-[#C5B9AD] max-w-2xl leading-relaxed">
                    {businessProfile.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button variant="primary" size="md" onClick={() => navigateView('services')}>
                      <Wrench className="w-4 h-4" />
                      Explore Services
                    </Button>
                    <Button variant="secondary" size="md" onClick={() => navigateView('catalog')}>
                      <Package className="w-4 h-4" />
                      Browse Catalog
                    </Button>
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-md border border-[#2E4C36] bg-[#132117] hover:bg-[#192D1F] text-[#6BE09D] text-sm font-medium transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        WhatsApp Us
                      </a>
                    )}
                    {telHref && (
                      <a
                        href={telHref}
                        className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-md border border-[#322820] bg-[#16120F] hover:border-[#4E3E30] text-[#E8DDD1] text-sm font-medium transition-colors"
                      >
                        <Phone className="w-4 h-4 text-[#D99B58]" />
                        Call Now
                      </a>
                    )}
                  </div>

                  {/* Clean horizontal business summary strip (no pill badges) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-6 border-t border-[#241D17] max-w-xl">
                    <div>
                      <p className="text-2xl font-mono font-semibold text-[#F5EFE8] tabular-nums">
                        {services.length}
                      </p>
                      <p className="text-xs text-[#8C8177] mt-0.5">Published Services</p>
                    </div>
                    <div>
                      <p className="text-2xl font-mono font-semibold text-[#F5EFE8] tabular-nums">
                        {publicData?.catalogCount ?? catalogProducts.length}
                      </p>
                      <p className="text-xs text-[#8C8177] mt-0.5">Catalog Products</p>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <p className="text-sm font-semibold text-[#D99B58] mt-1">
                        {businessProfile.gstin ? 'GST Verified' : 'Direct Service'}
                      </p>
                      <p className="text-xs text-[#8C8177] mt-0.5">
                        {businessProfile.stateName || 'Personal Business'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Business Quick Card on right */}
                <div className="lg:col-span-5">
                  <div className="bg-[#14100D]/95 border border-[#2E251E] rounded-lg p-6 space-y-5 shadow-2xl">
                    <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#241D17]">
                      <div>
                        <p className="text-[11px] uppercase tracking-[0.12em] text-[#D99B58]">Direct Business Desk</p>
                        <h2 className="text-lg font-semibold text-[#F5EFE8] mt-0.5">
                          Need a quote or service visit?
                        </h2>
                      </div>
                      <Sparkles className="w-5 h-5 text-[#D99B58] shrink-0" />
                    </div>

                    <div className="space-y-3 text-sm text-[#C5B9AD]">
                      {businessProfile.phone && (
                        <div className="flex items-center gap-3">
                          <Phone className="w-4 h-4 text-[#D99B58] shrink-0" />
                          <span className="font-mono">{businessProfile.phone}</span>
                        </div>
                      )}
                      {businessProfile.email && (
                        <div className="flex items-center gap-3">
                          <Mail className="w-4 h-4 text-[#D99B58] shrink-0" />
                          <span className="truncate">{businessProfile.email}</span>
                        </div>
                      )}
                      {businessProfile.hours && (
                        <div className="flex items-center gap-3">
                          <Clock className="w-4 h-4 text-[#D99B58] shrink-0" />
                          <span>{businessProfile.hours}</span>
                        </div>
                      )}
                      {businessProfile.address && (
                        <div className="flex items-start gap-3">
                          <MapPin className="w-4 h-4 text-[#D99B58] shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{businessProfile.address}</span>
                        </div>
                      )}
                      {!businessProfile.phone && !businessProfile.email && !businessProfile.address && (
                        <p className="text-xs text-[#8C8177] leading-relaxed">
                          Send an online service or quotation request below and our team will respond directly with pricing and availability.
                        </p>
                      )}
                    </div>

                    <Button variant="primary" className="w-full" onClick={() => navigateView('quote')}>
                      <FileText className="w-4 h-4" />
                      Request a Quote or Service
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            {/* Featured Services Preview */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#241D17] pb-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[#D99B58]">Services We Provide</p>
                  <h2 className="text-2xl font-semibold text-[#F5EFE8] mt-1">
                    Personal &amp; Business Services
                  </h2>
                </div>
                {services.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigateView('services')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D99B58] hover:text-[#F5EFE8] cursor-pointer"
                  >
                    View all services ({services.length})
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {publicLoading && services.length === 0 ? (
                <p className="text-sm text-[#8C8177] py-8 text-center">Loading published services...</p>
              ) : services.length === 0 ? (
                <SectionCard>
                  <EmptyState
                    icon={<Wrench className="w-5 h-5" />}
                    title="Services are being updated"
                    description="You can still send a custom service or project inquiry directly and we will share an estimate promptly."
                    actionLabel="Request Custom Service"
                    onAction={() => navigateView('quote')}
                  />
                </SectionCard>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {services.slice(0, 6).map(renderServiceCard)}
                </div>
              )}
            </section>

            {/* Product Categories Highlight */}
            {(publicCategories.length > 0 || categories.length > 0) && (
              <section className="border-t border-[#241D17] bg-[#100D0B]">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.14em] text-[#D99B58]">Product Range</p>
                      <h2 className="text-2xl font-semibold text-[#F5EFE8] mt-1">Showroom Categories</h2>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => navigateView('catalog')}>
                      Open Live Catalog
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {(isSignedInVerified && categories.length > 0 ? categories : publicCategories).slice(0, 8).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategoryId(cat.id);
                          navigateView('catalog');
                        }}
                        className="text-left bg-[#16120F] border border-[#2A211B] hover:border-[#4A3A2B] rounded-lg p-4 transition-colors cursor-pointer space-y-1.5"
                      >
                        <h3 className="text-sm font-semibold text-[#F5EFE8]">{cat.name}</h3>
                        {cat.description && (
                          <p className="text-xs text-[#8C8177] line-clamp-2">{cat.description}</p>
                        )}
                        <p className="text-[11px] font-mono text-[#D99B58] pt-1">
                          GST {cat.defaultGstRate}%
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* How It Works */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 border-t border-[#241D17]">
              <div className="grid md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[#D99B58]">01</p>
                  <h3 className="text-base font-semibold text-[#F5EFE8]">Choose Service or Products</h3>
                  <p className="text-xs text-[#8C8177] leading-relaxed">
                    Browse published services openly or sign in to inspect live showroom catalog prices with GST breakdown.
                  </p>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[#D99B58]">02</p>
                  <h3 className="text-base font-semibold text-[#F5EFE8]">Send Direct Request</h3>
                  <p className="text-xs text-[#8C8177] leading-relaxed">
                    Share your phone number, project location, and requirements via our request form, call, or WhatsApp.
                  </p>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[#D99B58]">03</p>
                  <h3 className="text-base font-semibold text-[#F5EFE8]">Track Updates &amp; Replies</h3>
                  <p className="text-xs text-[#8C8177] leading-relaxed">
                    Receive status updates, GST quotations, and direct replies inside your My Inquiries dashboard.
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* SERVICES — Publicly viewable & bookable */}
        {activeView === 'services' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#241D17] pb-5">
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#D99B58]">Our Offerings</p>
                <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5EFE8] mt-1">
                  Services We Provide
                </h1>
                <p className="text-sm text-[#8C8177] mt-1.5 max-w-2xl">
                  Select a service below to request scheduling, consultation, or a custom quotation directly from {businessProfile.businessName}.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void loadPublicShowroom()} disabled={publicLoading}>
                <RefreshCw className={`w-3.5 h-3.5 ${publicLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>

            {serviceCategories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedServiceCategory('')}
                  className={`px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                    selectedServiceCategory === ''
                      ? 'bg-[#261E18] border-[#C88A4B]/60 text-[#F5EFE8]'
                      : 'bg-[#14100D] border-[#2A211B] text-[#8C8177] hover:text-[#F5EFE8]'
                  }`}
                >
                  All Services ({services.length})
                </button>
                {serviceCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedServiceCategory(cat)}
                    className={`px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                      selectedServiceCategory === cat
                        ? 'bg-[#261E18] border-[#C88A4B]/60 text-[#F5EFE8]'
                        : 'bg-[#14100D] border-[#2A211B] text-[#8C8177] hover:text-[#F5EFE8]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {filteredServices.length === 0 ? (
              <SectionCard>
                <EmptyState
                  icon={<Wrench className="w-5 h-5" />}
                  title="No services published yet"
                  description="Custom service bookings are always welcome. Tell us what you need and we will get back to you promptly."
                  actionLabel="Request Custom Service"
                  onAction={() => navigateView('quote')}
                />
              </SectionCard>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredServices.map(renderServiceCard)}
              </div>
            )}
          </div>
        )}

        {/* CATALOG — Live Authenticated Showroom Pricing */}
        {activeView === 'catalog' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 space-y-6">
            {!isSignedInVerified ? (
              <div className="grid lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-7 space-y-5">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.14em] text-[#D99B58]">Live Showroom Catalog</p>
                    <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5EFE8] mt-1">
                      Sign in to browse live GST pricing &amp; build a quote basket
                    </h1>
                    <p className="text-sm text-[#8C8177] mt-2 leading-relaxed">
                      For accurate stock availability and verified business quotations, product pricing and quote requests are unlocked after quick sign-in.
                    </p>
                  </div>
                  {publicCategories.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-3 pt-2">
                      {publicCategories.map((c) => (
                        <div key={c.id} className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4">
                          <p className="text-sm font-semibold text-[#F5EFE8]">{c.name}</p>
                          {c.description && <p className="text-xs text-[#8C8177] mt-1">{c.description}</p>}
                          <p className="text-[11px] font-mono text-[#D99B58] mt-2">Default GST {c.defaultGstRate}%</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="lg:col-span-5">{renderAuthCard()}</div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-semibold text-[#F5EFE8]">Live Catalog</h1>
                    <p className="text-sm text-[#8C8177] mt-1">
                      GST-inclusive pricing synced directly with our showroom inventory.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void loadFromApi()} disabled={apiLoading || !isOnline}>
                      <RefreshCw className={`w-3.5 h-3.5 ${apiLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => navigateView('quote')}>
                      <ShoppingBag className="w-3.5 h-3.5" />
                      Quote Basket ({basketCount})
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col md:flex-row gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-[#786D63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search product name, SKU, HSN, or category..."
                      className="pl-9"
                    />
                  </div>
                  {categories.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId('')}
                        className={`px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                          selectedCategoryId === ''
                            ? 'bg-[#261E18] border-[#C88A4B]/60 text-[#F5EFE8]'
                            : 'bg-[#14100D] border-[#2A211B] text-[#8C8177] hover:text-[#F5EFE8]'
                        }`}
                      >
                        All Categories
                      </button>
                      {categories.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedCategoryId(c.id)}
                          className={`px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                            selectedCategoryId === c.id
                              ? 'bg-[#261E18] border-[#C88A4B]/60 text-[#F5EFE8]'
                              : 'bg-[#14100D] border-[#2A211B] text-[#8C8177] hover:text-[#F5EFE8]'
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {catalogProducts.length === 0 ? (
                  <SectionCard>
                    <EmptyState
                      icon={<Package className="w-5 h-5" />}
                      title="Catalog is being updated"
                      description="Products published by the business will appear here automatically. You can send a custom product request anytime."
                      actionLabel="Send Custom Request"
                      onAction={() => navigateView('quote')}
                    />
                  </SectionCard>
                ) : filteredProducts.length === 0 ? (
                  <SectionCard>
                    <p className="py-10 text-center text-sm text-[#8C8177]">
                      No products matched your search or selected category.
                    </p>
                  </SectionCard>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredProducts.map((p) => {
                      const catDef = p.categoryId ? categoryDefMap.get(p.categoryId) : undefined;
                      const attrEntries = Object.entries(p.attributes || {}).filter(([, v]) => v !== '' && v !== undefined);
                      const availMeta =
                        p.availability === 'in_stock'
                          ? { label: 'In Stock', tone: 'ok' as const }
                          : p.availability === 'low_stock'
                            ? { label: 'Limited Stock', tone: 'warn' as const }
                            : { label: 'On Order', tone: 'neutral' as const };

                      return (
                        <div
                          key={p.id}
                          className="bg-[#16120F] border border-[#2A211B] rounded-lg p-5 flex flex-col justify-between gap-4 hover:border-[#3D3127] transition-colors"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[11px] font-mono text-[#8C8177]">{p.sku}</span>
                              <StatusText label={availMeta.label} tone={availMeta.tone} />
                            </div>
                            <div>
                              <h3 className="text-base font-semibold text-[#F5EFE8] leading-snug">{p.name}</h3>
                              <p className="text-xs text-[#8C8177] mt-0.5">
                                {[p.categoryName || 'General', p.hsnCode ? `HSN ${p.hsnCode}` : ''].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            {p.description && (
                              <p className="text-xs text-[#A69B90] line-clamp-2 leading-relaxed">{p.description}</p>
                            )}
                            {attrEntries.length > 0 && (
                              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] text-[#A69B90]">
                                {attrEntries.slice(0, 4).map(([k, v]) => {
                                  const label = catDef?.attributes.find((a) => a.id === k)?.label || k;
                                  return (
                                    <span key={k}>
                                      <span className="text-[#786D63]">{label}:</span> {String(v)}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="pt-3 border-t border-[#241D17] flex items-end justify-between gap-3">
                            <div>
                              <p className="text-lg font-mono font-semibold text-[#D99B58] tabular-nums">
                                {formatINR(p.priceInclGst)}
                              </p>
                              <p className="text-[11px] text-[#786D63] font-mono">
                                {formatINR(p.salePrice)} + {p.gstRate}% GST / {p.unit}
                              </p>
                            </div>
                            <Button variant="primary" size="sm" onClick={() => addToBasket(p)}>
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* REQUEST QUOTE / BOOK SERVICE */}
        {activeView === 'quote' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10">
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-5">
                {bookedService && (
                  <SectionCard
                    title="Selected Service"
                    subtitle="Included in your request below."
                    action={
                      <button
                        type="button"
                        onClick={() => setBookedService(null)}
                        className="text-xs text-[#8C8177] hover:text-[#F5EFE8] cursor-pointer inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    }
                  >
                    <div className="space-y-1.5">
                      <p className="text-base font-semibold text-[#F5EFE8]">{bookedService.name}</p>
                      <p className="text-xs text-[#A69B90]">{bookedService.description}</p>
                      <p className="text-xs font-mono text-[#D99B58] pt-1">
                        {[bookedService.priceLabel || 'Custom Quote', bookedService.turnaround].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </SectionCard>
                )}

                <SectionCard
                  title="Quote Basket"
                  subtitle="Optional — include catalog products for a formal GST quotation."
                >
                  {basket.length === 0 ? (
                    <div className="py-8 text-center space-y-3">
                      <p className="text-sm text-[#8C8177]">
                        No catalog products added yet. You can still submit a direct service booking or custom inquiry.
                      </p>
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <Button variant="secondary" size="sm" onClick={() => navigateView('services')}>
                          Browse Services
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => navigateView('catalog')}>
                          Browse Catalog
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="divide-y divide-[#241D17]">
                        {basket.map((item) => {
                          const lineBase = round2(item.salePrice * item.quantity);
                          const lineTotal = round2(lineBase + (lineBase * item.gstRate) / 100);
                          return (
                            <div key={item.productId} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#F5EFE8] truncate">{item.name}</p>
                                <p className="text-xs text-[#786D63] font-mono">
                                  {item.sku} · {formatINR(item.salePrice)} + {item.gstRate}% GST / {item.unit}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="inline-flex items-center border border-[#322820] rounded-md bg-[#110E0C]">
                                  <button
                                    type="button"
                                    onClick={() => updateBasketQty(item.productId, -1)}
                                    className="p-1.5 text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="w-8 text-center text-xs font-mono tabular-nums">{item.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateBasketQty(item.productId, 1)}
                                    className="p-1.5 text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <span className="w-24 text-right font-mono text-sm text-[#F5EFE8] tabular-nums">
                                  {formatINR(lineTotal)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setBasket((p) => p.filter((x) => x.productId !== item.productId))}
                                  className="p-1 text-[#786D63] hover:text-[#E66B6B] cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="pt-3 border-t border-[#241D17] space-y-1 text-sm">
                        <div className="flex justify-between text-[#A69B90]">
                          <span>Taxable Subtotal</span>
                          <span className="font-mono tabular-nums">{formatINR(basketTotals.taxable)}</span>
                        </div>
                        <div className="flex justify-between text-[#A69B90]">
                          <span>Estimated GST</span>
                          <span className="font-mono tabular-nums">{formatINR(basketTotals.gst)}</span>
                        </div>
                        <div className="flex justify-between text-[#F5EFE8] font-semibold text-base pt-1">
                          <span>Estimated Total</span>
                          <span className="font-mono text-[#D99B58] tabular-nums">{formatINR(basketTotals.total)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </SectionCard>
              </div>

              <div className="lg:col-span-5 space-y-4">
                {!isSignedInVerified ? (
                  <SectionCard
                    title="Sign in to Submit Request"
                    subtitle="Your selected service or items stay saved while you sign in."
                  >
                    {renderAuthCard(true)}
                  </SectionCard>
                ) : (
                  <SectionCard
                    title="Send Request"
                    subtitle={`Delivered directly to ${businessProfile.businessName}.`}
                  >
                    <form onSubmit={handleSubmitInquiry} className="space-y-3.5">
                      <Field label="Phone Number" required>
                        <Input
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98XXXXXXXX"
                        />
                      </Field>
                      <Field label="Subject" required={basket.length === 0 && !bookedService}>
                        <Input
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          placeholder={
                            bookedService
                              ? `Service Request: ${bookedService.name}`
                              : basket.length
                                ? `Quote Request (${basketCount} items)`
                                : 'e.g. Service booking or bulk quote'
                          }
                        />
                      </Field>
                      <Field label="Details / Message">
                        <Textarea
                          value={message}
                          onChange={(e) => setMessage(e.target.value)}
                          placeholder="Share preferred date, city/address, quantities, or custom specifications..."
                        />
                      </Field>
                      <Button type="submit" variant="primary" className="w-full" disabled={submittingInquiry}>
                        <Send className="w-4 h-4" />
                        {submittingInquiry ? 'Sending...' : 'Submit Request'}
                      </Button>
                    </form>
                  </SectionCard>
                )}

                {(waHref || telHref) && (
                  <div className="bg-[#14100D] border border-[#241D17] rounded-lg p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#A69B90]">Prefer instant messaging or call?</span>
                    <div className="flex items-center gap-2">
                      {telHref && (
                        <a
                          href={telHref}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#322820] text-[#E8DDD1] hover:border-[#4A3A2B]"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#D99B58]" />
                          Call
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={
                            safeWhatsappHref(
                              businessProfile.whatsapp,
                              subject.trim()
                                ? `Hello ${businessProfile.businessName}, regarding: ${subject.trim()}`
                                : `Hello ${businessProfile.businessName}, I have a quick inquiry.`
                            ) || waHref
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2E4C36] bg-[#132117] text-[#6BE09D]"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* MY INQUIRIES — Authenticated status tracker */}
        {activeView === 'inquiries' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-10">
            {!isSignedInVerified ? (
              <div className="max-w-md mx-auto">{renderAuthCard()}</div>
            ) : (
              <SectionCard
                title="My Inquiries & Bookings"
                subtitle="Live status updates and replies from our business team."
                action={
                  <Button variant="secondary" size="sm" onClick={() => void loadFromApi()} disabled={apiLoading || !isOnline}>
                    <RefreshCw className={`w-3.5 h-3.5 ${apiLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </Button>
                }
              >
                {myInquiries.length === 0 ? (
                  <EmptyState
                    icon={<ClipboardList className="w-5 h-5" />}
                    title="No requests yet"
                    description="Book a service or add products to your quote basket to receive pricing and availability."
                    actionLabel="Request a Quote"
                    onAction={() => navigateView('quote')}
                  />
                ) : (
                  <div className="divide-y divide-[#241D17]">
                    {myInquiries.map((inq) => {
                      const meta = INQUIRY_STATUS_META[inq.status] || INQUIRY_STATUS_META.new;
                      return (
                        <div key={inq.id} className="py-4 space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-[#F5EFE8]">{inq.subject}</p>
                              <p className="text-xs text-[#786D63] font-mono mt-0.5">{inq.inquiryNo}</p>
                            </div>
                            <StatusText label={meta.label} tone={meta.tone} />
                          </div>
                          {inq.message && <p className="text-xs text-[#A69B90] leading-relaxed">{inq.message}</p>}
                          {inq.items && inq.items.length > 0 && (
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#C5B9AD]">
                              {inq.items.map((item, idx) => (
                                <span key={`${inq.id}-${idx}`}>
                                  {item.name} × {item.quantity} {item.unit || ''}
                                </span>
                              ))}
                            </div>
                          )}
                          {inq.adminNote && (
                            <div className="bg-[#1B1612] border border-[#322820] rounded-md px-3 py-2 text-xs text-[#E3C19A] flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#D99B58] shrink-0 mt-0.5" />
                              <span>
                                <strong>Business Reply:</strong> {inq.adminNote}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </SectionCard>
            )}
          </div>
        )}

        {/* CONTACT — Public direct business info + account info if signed in */}
        {activeView === 'contact' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-10 space-y-6">
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-[#D99B58]">Get In Touch</p>
              <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5EFE8] mt-1">
                Contact {businessProfile.businessName}
              </h1>
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              <SectionCard title="Business Details" subtitle="Direct phone, WhatsApp, email, and showroom hours.">
                <div className="space-y-4 text-sm text-[#C5B9AD]">
                  {businessProfile.phone && (
                    <div className="flex items-center justify-between gap-3 py-2 border-b border-[#241D17]">
                      <div className="flex items-center gap-3">
                        <Phone className="w-4 h-4 text-[#D99B58] shrink-0" />
                        <span className="font-mono">{businessProfile.phone}</span>
                      </div>
                      {telHref && (
                        <a href={telHref} className="text-xs text-[#D99B58] hover:text-[#F5EFE8]">
                          Call
                        </a>
                      )}
                    </div>
                  )}
                  {businessProfile.whatsapp && (
                    <div className="flex items-center justify-between gap-3 py-2 border-b border-[#241D17]">
                      <div className="flex items-center gap-3">
                        <MessageCircle className="w-4 h-4 text-[#5ED18F] shrink-0" />
                        <span className="font-mono">{businessProfile.whatsapp}</span>
                      </div>
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#5ED18F] hover:text-[#F5EFE8]"
                        >
                          Chat
                        </a>
                      )}
                    </div>
                  )}
                  {businessProfile.email && (
                    <div className="flex items-center justify-between gap-3 py-2 border-b border-[#241D17]">
                      <div className="flex items-center gap-3 min-w-0">
                        <Mail className="w-4 h-4 text-[#D99B58] shrink-0" />
                        <span className="truncate">{businessProfile.email}</span>
                      </div>
                      {mailHref && (
                        <a href={mailHref} className="text-xs text-[#D99B58] hover:text-[#F5EFE8] shrink-0">
                          Email
                        </a>
                      )}
                    </div>
                  )}
                  {businessProfile.hours && (
                    <div className="flex items-center gap-3 py-2 border-b border-[#241D17]">
                      <Clock className="w-4 h-4 text-[#D99B58] shrink-0" />
                      <span>{businessProfile.hours}</span>
                    </div>
                  )}
                  {businessProfile.address && (
                    <div className="flex items-start gap-3 py-2 border-b border-[#241D17]">
                      <MapPin className="w-4 h-4 text-[#D99B58] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{businessProfile.address}</span>
                    </div>
                  )}
                  {businessProfile.upiId && (
                    <div className="flex items-center gap-3 py-2 border-b border-[#241D17]">
                      <QrCode className="w-4 h-4 text-[#D99B58] shrink-0" />
                      <span className="font-mono text-xs">{businessProfile.upiId}</span>
                    </div>
                  )}
                  {businessProfile.gstin && (
                    <p className="text-xs text-[#8C8177] font-mono pt-1">
                      GSTIN: {businessProfile.gstin}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-5">
                  {telHref && (
                    <a
                      href={telHref}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#C88A4B] hover:bg-[#D99B58] text-[#110E0C] text-xs font-semibold"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call Now
                    </a>
                  )}
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#2E4C36] bg-[#132117] hover:bg-[#192D1F] text-[#6BE09D] text-xs font-semibold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => navigateView('quote')}>
                    Send Online Inquiry
                  </Button>
                </div>
              </SectionCard>

              <SectionCard
                title={isSignedInVerified ? 'Your Account' : 'Customer Account'}
                subtitle={isSignedInVerified ? 'Signed in to your customer profile.' : 'Sign in to track quotes and bookings.'}
              >
                {isSignedInVerified ? (
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between py-2 border-b border-[#241D17]">
                      <span className="text-[#8C8177]">Name</span>
                      <span className="text-[#F5EFE8] font-medium">
                        {profile?.displayName || firebaseUser?.displayName || 'Customer'}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-[#241D17]">
                      <span className="text-[#8C8177]">Email</span>
                      <span className="text-[#F5EFE8] truncate max-w-[220px]">{firebaseUser?.email}</span>
                    </div>
                    <div className="pt-3 flex flex-wrap gap-2">
                      <Button variant="primary" size="sm" onClick={() => navigateView('inquiries')}>
                        <ClipboardList className="w-3.5 h-3.5" />
                        My Inquiries
                      </Button>
                      <Button variant="secondary" size="sm" onClick={signOut}>
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </Button>
                    </div>
                  </div>
                ) : (
                  renderAuthCard(true)
                )}
              </SectionCard>
            </div>
          </div>
        )}
      </main>

      {/* Clean Standalone Footer (subtle owner link only) */}
      <footer className="border-t border-[#241D17] bg-[#110E0C] px-4 sm:px-6 lg:px-10 py-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#8C8177]">
          <div className="space-y-1">
            <p className="text-[#C5B9AD] font-medium">{businessProfile.businessName}</p>
            <p>
              {[businessProfile.address, businessProfile.hours].filter(Boolean).join(' · ') ||
                businessProfile.tagline}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => navigateView('services')} className="hover:text-[#F5EFE8] cursor-pointer">
              Services
            </button>
            <button type="button" onClick={() => navigateView('catalog')} className="hover:text-[#F5EFE8] cursor-pointer">
              Catalog
            </button>
            <button type="button" onClick={() => navigateView('quote')} className="hover:text-[#F5EFE8] cursor-pointer">
              Request Quote
            </button>
            <button type="button" onClick={() => navigateView('contact')} className="hover:text-[#F5EFE8] cursor-pointer">
              Contact
            </button>
            <button
              type="button"
              onClick={() => {
                setPayReceiptParam(undefined);
                setPayModalOpen(true);
              }}
              className="text-[#D99B58] hover:text-[#F5EFE8] cursor-pointer"
            >
              Pay Online
            </button>
            <span className="text-[#3A2E24]">|</span>
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="text-[#786D63] hover:text-[#D99B58] cursor-pointer"
            >
              Owner / Admin Sign In
            </button>
          </div>
        </div>
      </footer>

      {/* Customer Sign-In Modal */}
      <Modal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        title="Customer Account"
        size="sm"
      >
        {renderAuthCard(true)}
      </Modal>

      <Modal
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title="Install on iPhone or iPad"
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setIosGuideOpen(false)}>
            Got it
          </Button>
        }
      >
        <ol className="list-decimal list-inside space-y-2 text-sm text-[#C5B9AD] leading-relaxed">
          <li>Tap the Share icon in Safari.</li>
          <li>Select Add to Home Screen.</li>
          <li>Launch {businessProfile.businessName} directly from your home screen.</li>
        </ol>
      </Modal>
      <PaymentCheckoutModal
        open={payModalOpen}
        onClose={() => {
          setPayModalOpen(false);
          setPayReceiptParam(undefined);
        }}
        initialReceipt={payReceiptParam}
        defaultAmountINR={basketTotals.total > 0 ? basketTotals.total : undefined}
        defaultPurpose={
          bookedService
            ? `Service: ${bookedService.name}`
            : basket.length > 0
              ? `Order quote (${basket.length} item${basket.length > 1 ? 's' : ''})`
              : undefined
        }
        defaultName={profile?.displayName || firebaseUser?.displayName || ''}
        defaultEmail={firebaseUser?.email || ''}
        defaultPhone={phone}
        businessName={businessProfile.businessName}
      />
    </div>
  );
}
