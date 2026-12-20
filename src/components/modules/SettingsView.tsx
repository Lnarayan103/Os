import { useEffect, useState } from 'react';
import { Plus, X, Save, Shield, Server, Smartphone, RefreshCw } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { showroomApi, type ApiHealth } from '../../lib/apiClient';
import type { UserRole } from '../../types/erp';
import { GSTIN_REGEX, INDIAN_STATES, getStateName } from '../../lib/gst';
import { Button, Field, Input, PageHeader, SectionCard, Select, Textarea } from '../ui/Primitives';
import { SmtpSettingsPanel } from './SmtpSettingsPanel';

export function SettingsView() {
  const { settings, teamUsers, saveSettings, updateTeamMember, notify } = useStore();
  const { firebaseUser } = useAuth();

  const [businessName, setBusinessName] = useState(settings.businessName);
  const [legalName, setLegalName] = useState(settings.legalName || '');
  const [gstin, setGstin] = useState(settings.gstin || '');
  const [stateCode, setStateCode] = useState(settings.stateCode || '27');
  const [address, setAddress] = useState(settings.address || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [email, setEmail] = useState(settings.email || '');
  const [invoicePrefix, setInvoicePrefix] = useState(settings.invoicePrefix || 'NSS');
  const [quotationPrefix, setQuotationPrefix] = useState(settings.quotationPrefix || 'QTN');
  const [poPrefix, setPoPrefix] = useState(settings.poPrefix || 'PO');
  const [woPrefix, setWoPrefix] = useState(settings.woPrefix || 'WO');
  const [bankName, setBankName] = useState(settings.bankName || '');
  const [accountNumber, setAccountNumber] = useState(settings.accountNumber || '');
  const [ifscCode, setIfscCode] = useState(settings.ifscCode || '');
  const [upiId, setUpiId] = useState(settings.upiId || '');
  const [invoiceTerms, setInvoiceTerms] = useState(settings.invoiceTerms || '');
  const [taxSlabs, setTaxSlabs] = useState<number[]>(settings.taxSlabs || [0, 5, 12, 18, 28]);
  const [newSlab, setNewSlab] = useState('');
  const [saving, setSaving] = useState(false);
  const [apiHealth, setApiHealth] = useState<ApiHealth | null>(null);
  const [checkingApi, setCheckingApi] = useState(false);

  const checkApiHealth = async () => {
    setCheckingApi(true);
    try {
      const h = await showroomApi.health();
      setApiHealth(h);
      notify('success', `API connected (${h.service}).`);
    } catch (err) {
      setApiHealth(null);
      notify('error', err instanceof Error ? err.message : 'Unable to reach API.');
    } finally {
      setCheckingApi(false);
    }
  };

  useEffect(() => {
    setBusinessName(settings.businessName);
    setLegalName(settings.legalName || '');
    setGstin(settings.gstin || '');
    setStateCode(settings.stateCode || '27');
    setAddress(settings.address || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setInvoicePrefix(settings.invoicePrefix || 'NSS');
    setQuotationPrefix(settings.quotationPrefix || 'QTN');
    setPoPrefix(settings.poPrefix || 'PO');
    setWoPrefix(settings.woPrefix || 'WO');
    setBankName(settings.bankName || '');
    setAccountNumber(settings.accountNumber || '');
    setIfscCode(settings.ifscCode || '');
    setUpiId(settings.upiId || '');
    setInvoiceTerms(settings.invoiceTerms || '');
    setTaxSlabs(settings.taxSlabs || [0, 5, 12, 18, 28]);
  }, [settings]);

  const handleSave = async () => {
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      notify('error', 'GSTIN format looks invalid. Expected 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5).');
      return;
    }
    if (!businessName.trim() || !invoicePrefix.trim()) {
      notify('warning', 'Business name and invoice prefix are required.');
      return;
    }
    setSaving(true);
    try {
      await saveSettings({
        businessName: businessName.trim(),
        legalName: legalName.trim(),
        gstin: cleanGstin,
        stateName: getStateName(stateCode),
        stateCode,
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        invoicePrefix: invoicePrefix.trim().toUpperCase(),
        quotationPrefix: quotationPrefix.trim().toUpperCase(),
        poPrefix: poPrefix.trim().toUpperCase(),
        woPrefix: woPrefix.trim().toUpperCase(),
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        ifscCode: ifscCode.trim().toUpperCase(),
        upiId: upiId.trim(),
        invoiceTerms: invoiceTerms.trim(),
        taxSlabs: taxSlabs.length ? [...new Set(taxSlabs)].sort((a, b) => a - b) : [0, 5, 12, 18, 28],
      });
    } finally {
      setSaving(false);
    }
  };

  const addSlab = () => {
    const val = Number(newSlab);
    if (!Number.isFinite(val) || val < 0 || val > 100 || taxSlabs.includes(val) || taxSlabs.length >= 12) return;
    setTaxSlabs((prev) => [...prev, val].sort((a, b) => a - b));
    setNewSlab('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Team Roles"
        subtitle="Configure showroom GSTIN, printable invoice bank details, custom tax slabs, and staff permissions."
        action={
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </Button>
        }
      />

      <SectionCard title="Company & GST Profile" subtitle="Appears on printable GST Tax Invoices, Quotations, and Purchase Orders.">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Field label="Showroom Display Name" required>
            <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
          </Field>
          <Field label="Legal Entity Name">
            <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} />
          </Field>
          <Field label="GSTIN" hint="15-character Indian GSTIN (leave blank if unregistered)">
            <Input
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="27ABCDE1234F1Z5"
              className="font-mono"
            />
          </Field>
          <Field label="Home State (Tax Jurisdiction)" required>
            <Select value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} - {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Business Phone">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Business Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Registered Address" className="sm:col-span-2 lg:col-span-3">
            <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, area, city, PIN code" />
          </Field>
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Document Prefixes & Tax Slabs">
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Field label="Invoice Prefix" required>
                <Input value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())} className="font-mono" />
              </Field>
              <Field label="Quote Prefix">
                <Input value={quotationPrefix} onChange={(e) => setQuotationPrefix(e.target.value.toUpperCase())} className="font-mono" />
              </Field>
              <Field label="PO Prefix">
                <Input value={poPrefix} onChange={(e) => setPoPrefix(e.target.value.toUpperCase())} className="font-mono" />
              </Field>
              <Field label="WO Prefix">
                <Input value={woPrefix} onChange={(e) => setWoPrefix(e.target.value.toUpperCase())} className="font-mono" />
              </Field>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#241D17]">
              <p className="text-xs font-medium text-[#C5B9AD]">Configured GST Tax Slabs (%)</p>
              <div className="flex flex-wrap gap-2">
                {taxSlabs.map((slab) => (
                  <span
                    key={slab}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#211B16] border border-[#322820] text-xs font-mono text-[#F5EFE8]"
                  >
                    {slab}%
                    {taxSlabs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTaxSlabs((p) => p.filter((x) => x !== slab))}
                        className="text-[#8C8177] hover:text-[#E66B6B] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div className="flex gap-2 max-w-[240px] pt-1">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={newSlab}
                  onChange={(e) => setNewSlab(e.target.value)}
                  placeholder="Custom rate %"
                  className="font-mono !min-h-[36px] text-xs"
                />
                <Button variant="secondary" size="sm" onClick={addSlab}>
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </Button>
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Bank & UPI Details" subtitle="Printed on customer tax invoices.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Bank Name">
              <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </Field>
            <Field label="Account Number">
              <Input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="font-mono" />
            </Field>
            <Field label="IFSC Code">
              <Input value={ifscCode} onChange={(e) => setIfscCode(e.target.value.toUpperCase())} className="font-mono" />
            </Field>
            <Field label="UPI ID">
              <Input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="showroom@upi" className="font-mono" />
            </Field>
            <Field label="Invoice Terms & Conditions" className="sm:col-span-2">
              <Textarea value={invoiceTerms} onChange={(e) => setInvoiceTerms(e.target.value)} className="!min-h-[70px]" />
            </Field>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Team Access & Roles"
        subtitle="Manage Owner/Admin, Manager, and Cashier permissions for staff accounts."
      >
        <div className="space-y-4">
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#241D17] text-xs text-[#8C8177]">
                  <th className="py-2.5 text-left font-medium">Staff Member</th>
                  <th className="py-2.5 text-left font-medium">Email</th>
                  <th className="py-2.5 text-left font-medium">Role</th>
                  <th className="py-2.5 text-right font-medium">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1814]">
                {teamUsers.map((u) => {
                  const isSelf = u.uid === firebaseUser?.uid;
                  return (
                    <tr key={u.uid}>
                      <td className="py-3 font-medium text-[#F5EFE8]">
                        {u.displayName} {isSelf && <span className="text-xs text-[#786D63]">(You)</span>}
                      </td>
                      <td className="py-3 text-xs text-[#A69B90]">{u.email}</td>
                      <td className="py-3">
                        <Select
                          disabled={isSelf}
                          value={u.role}
                          onChange={(e) => updateTeamMember(u.uid, { role: e.target.value as UserRole })}
                          className="!min-h-[34px] text-xs w-36"
                        >
                          <option value="owner">Owner / Admin</option>
                          <option value="manager">Manager</option>
                          <option value="cashier">Cashier</option>
                          <option value="customer">Customer</option>
                        </Select>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => updateTeamMember(u.uid, { active: !u.active })}
                          className={`text-xs font-medium cursor-pointer disabled:opacity-40 ${
                            u.active ? 'text-[#48C288]' : 'text-[#E66B6B]'
                          }`}
                        >
                          {u.active ? 'Active' : 'Suspended'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-start gap-2.5 text-xs text-[#8C8177] pt-2 border-t border-[#241D17]">
            <Shield className="w-4 h-4 text-[#C88A4B] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              New sign-ups start with Customer access (for the separate Customer Showroom page) and appear here for promotion to Cashier, Manager, or Owner/Admin. To enable Email/Password login, turn on the Email/Password provider inside Firebase Console → Authentication → Sign-in method.
            </p>
          </div>
        </div>
      </SectionCard>

      <SmtpSettingsPanel />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard
          title="Connected REST API"
          subtitle="Shared backend linking Admin ERP, Customer Website, and Flutter apps."
          action={
            <Button variant="secondary" size="sm" onClick={checkApiHealth} disabled={checkingApi}>
              <RefreshCw className={`w-3.5 h-3.5 ${checkingApi ? 'animate-spin' : ''}`} />
              Test API
            </Button>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 text-[#C5B9AD]">
              <Server className="w-4 h-4 text-[#D99B58]" />
              <span>
                Status:{' '}
                <strong className={apiHealth ? 'text-[#48C288]' : 'text-[#8C8177]'}>
                  {apiHealth ? `Online (${apiHealth.version})` : 'Click Test API to verify'}
                </strong>
              </span>
            </div>
            <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-3 font-mono text-[11px] text-[#A69B90] space-y-1">
              <p>GET  /api/health</p>
              <p>GET  /api/auth/me</p>
              <p>GET  /api/store · /api/categories · /api/products</p>
              <p>GET  /api/inquiries · POST /api/inquiries</p>
              <p>GET  /api/admin/summary · /api/admin/customers</p>
              <p>PATCH /api/admin/inquiries/:id</p>
            </div>
            <p className="text-[#8C8177] leading-relaxed">
              Separate URLs: <span className="font-mono text-[#D99B58]">?portal=customer</span> for customers and{' '}
              <span className="font-mono text-[#D99B58]">?portal=admin</span> for staff ERP.
            </p>
          </div>
        </SectionCard>

        <SectionCard
          title="Flutter App (PC, Android, iOS)"
          subtitle="Cross-platform native client ready inside /flutter_app."
        >
          <div className="space-y-3 text-xs text-[#A69B90] leading-relaxed">
            <div className="flex items-center gap-2 text-[#F5EFE8]">
              <Smartphone className="w-4 h-4 text-[#D99B58]" />
              <span className="font-medium">Windows · macOS · Linux · Android · iOS</span>
            </div>
            <p>
              The Flutter project in <span className="font-mono text-[#D99B58]">/flutter_app</span> connects directly to these same REST API endpoints with Firebase Authentication and runtime <span className="font-mono">dart-define</span> configuration.
            </p>
            <div className="bg-[#110E0C] border border-[#241D17] rounded-md p-3 font-mono text-[11px] text-[#C5B9AD] overflow-x-auto">
              flutter run --dart-define=API_BASE_URL=YOUR_APP_URL --dart-define=FIREBASE_WEB_API_KEY=YOUR_KEY
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
