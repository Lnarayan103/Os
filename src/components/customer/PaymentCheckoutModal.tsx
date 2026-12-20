import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CreditCard,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  showroomApi,
  type PaymentMethod,
  type PublicPaymentConfig,
  type PublicPaymentRequest,
} from '../../lib/apiClient';
import { formatINR } from '../../lib/gst';
import { Button, Field, Input, Modal } from '../ui/Primitives';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: unknown) => void) => void;
    };
  }
}

function loadRazorpaySdk(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.getElementById('razorpay-checkout-sdk');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.id = 'razorpay-checkout-sdk';
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function isSafeUpiHref(uri: string): boolean {
  return typeof uri === 'string' && uri.startsWith('upi://pay?');
}

export function PaymentCheckoutModal({
  open,
  onClose,
  initialReceipt,
  defaultAmountINR,
  defaultPurpose,
  defaultName,
  defaultEmail,
  defaultPhone,
  businessName,
}: {
  open: boolean;
  onClose: () => void;
  initialReceipt?: string;
  defaultAmountINR?: number;
  defaultPurpose?: string;
  defaultName?: string;
  defaultEmail?: string;
  defaultPhone?: string;
  businessName: string;
}) {
  const [config, setConfig] = useState<PublicPaymentConfig | null>(null);
  const [linkedReq, setLinkedReq] = useState<PublicPaymentRequest | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Form fields (used when not paying an existing link)
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('razorpay');

  // Active UPI step
  const [busy, setBusy] = useState(false);
  const [upiSession, setUpiSession] = useState<{
    receipt: string;
    amountINR: number;
    upiId: string;
    upiUri: string;
    payeeName: string;
  } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [utrRef, setUtrRef] = useState('');
  const [copied, setCopied] = useState(false);

  // Final result
  const [doneState, setDoneState] = useState<{
    kind: 'verified' | 'pending';
    receipt: string;
    amountINR: number;
    refId: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setDoneState(null);
    setUpiSession(null);
    setUtrRef('');
    setLinkedReq(null);
    setAmount(defaultAmountINR && defaultAmountINR > 0 ? String(Number(defaultAmountINR.toFixed(2))) : '');
    setPurpose(defaultPurpose || '');
    setInvoiceRef('');
    setName(defaultName || '');
    setEmail(defaultEmail || '');
    setPhone(defaultPhone || '');

    let active = true;
    setLoading(true);
    Promise.all([
      showroomApi.getPublicPaymentConfig(),
      initialReceipt ? showroomApi.getPublicPaymentRequest(initialReceipt) : Promise.resolve(null),
    ])
      .then(([cfg, reqItem]) => {
        if (!active) return;
        setConfig(cfg);
        if (cfg.razorpayEnabled) setMethod('razorpay');
        else if (cfg.upiEnabled) setMethod('upi_manual');

        if (reqItem) {
          setLinkedReq(reqItem);
          if (reqItem.status === 'captured') {
            setDoneState({
              kind: 'verified',
              receipt: reqItem.receipt,
              amountINR: reqItem.amountINR,
              refId: reqItem.utrRef || reqItem.razorpayOrderId || '',
            });
          } else if (reqItem.status === 'pending_verification') {
            setDoneState({
              kind: 'pending',
              receipt: reqItem.receipt,
              amountINR: reqItem.amountINR,
              refId: reqItem.utrRef || '',
            });
          }
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, initialReceipt, defaultAmountINR, defaultPurpose, defaultName, defaultEmail, defaultPhone]);

  useEffect(() => {
    if (!upiSession?.upiUri) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(upiSession.upiUri, {
      width: 220,
      margin: 1,
      color: { dark: '#110E0C', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiSession]);

  const handleProceed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const payloadAmount = linkedReq ? linkedReq.amountINR : Number(amount);
    if (!linkedReq && (!Number.isFinite(payloadAmount) || payloadAmount < 1)) {
      setError('Please enter a valid payment amount (minimum ₹1).');
      return;
    }
    if (!linkedReq && !name.trim()) {
      setError('Please enter your full name.');
      return;
    }

    setBusy(true);
    try {
      const orderRes = await showroomApi.createPaymentOrder({
        receipt: linkedReq?.receipt,
        method,
        amountINR: linkedReq ? undefined : payloadAmount,
        purpose: linkedReq ? undefined : purpose.trim() || 'Showroom Order Payment',
        invoiceRef: linkedReq ? undefined : invoiceRef.trim(),
        customerName: linkedReq ? undefined : name.trim(),
        customerEmail: linkedReq ? undefined : email.trim(),
        customerPhone: linkedReq ? undefined : phone.trim(),
      });

      if (orderRes.mode === 'upi_manual') {
        setUpiSession({
          receipt: orderRes.payment.receipt,
          amountINR: orderRes.payment.amountINR,
          upiId: orderRes.upiId,
          upiUri: orderRes.payment.upiUri || '',
          payeeName: orderRes.payeeName,
        });
        return;
      }

      const sdkOk = await loadRazorpaySdk();
      if (!sdkOk || !window.Razorpay) {
        throw new Error('Could not load Razorpay checkout. Please check your internet connection or use UPI QR.');
      }

      const rzp = new window.Razorpay({
        key: orderRes.keyId,
        amount: orderRes.payment.amountPaise,
        currency: 'INR',
        name: orderRes.payeeName || businessName,
        description: orderRes.payment.purpose,
        order_id: orderRes.payment.razorpayOrderId,
        prefill: {
          name: orderRes.payment.customerName || name.trim(),
          email: orderRes.payment.customerEmail || email.trim(),
          contact: orderRes.payment.customerPhone || phone.trim(),
        },
        theme: { color: '#C88A4B' },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verified = await showroomApi.verifyRazorpayPayment(resp);
            setDoneState({
              kind: 'verified',
              receipt: verified.payment.receipt,
              amountINR: verified.payment.amountINR,
              refId: verified.payment.razorpayPaymentId || '',
            });
          } catch (vErr) {
            setError((vErr as Error).message);
          }
        },
      });
      rzp.on('payment.failed', (failResp: unknown) => {
        const desc =
          (failResp as { error?: { description?: string } })?.error?.description ||
          'Payment was cancelled or declined.';
        setError(desc);
      });
      rzp.open();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upiSession) return;
    setError('');
    setBusy(true);
    try {
      const res = await showroomApi.submitUpiReference({
        receipt: upiSession.receipt,
        utrRef: utrRef.trim(),
        customerEmail: email.trim() || undefined,
      });
      setDoneState({
        kind: 'pending',
        receipt: res.receipt,
        amountINR: upiSession.amountINR,
        refId: res.utrRef,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUpi = async () => {
    if (!upiSession?.upiId) return;
    try {
      await navigator.clipboard.writeText(upiSession.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const nothingEnabled = config && !config.razorpayEnabled && !config.upiEnabled;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={linkedReq ? `Pay ${linkedReq.receipt}` : 'Secure Online Payment'}
      subtitle={config?.gstNote || `Pay ${businessName} safely via Razorpay or UPI QR.`}
      size="sm"
    >
      {loading ? (
        <div className="py-10 text-center space-y-2 text-xs text-[#8C8177]">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#D99B58]" />
          <p>Loading secure checkout...</p>
        </div>
      ) : doneState ? (
        <div className="py-4 text-center space-y-4">
          <div
            className={`w-12 h-12 rounded-full mx-auto flex items-center justify-center border ${
              doneState.kind === 'verified'
                ? 'bg-[#11241B] border-[#26543E] text-[#48C288]'
                : 'bg-[#261B0D] border-[#5C4118] text-[#E5A33E]'
            }`}
          >
            {doneState.kind === 'verified' ? <CheckCircle2 className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-[#F5EFE8]">
              {doneState.kind === 'verified' ? 'Payment Verified & Received' : 'Payment Submitted'}
            </h3>
            <p className="text-xs text-[#A69B90]">
              {doneState.kind === 'verified'
                ? 'Your transaction has been cryptographically verified with the payment gateway.'
                : 'Thank you! Your UPI reference is queued for verification by the showroom team.'}
            </p>
          </div>
          <div className="divide-y divide-[#241D17] border border-[#2A211B] rounded-md bg-[#110E0C] text-xs text-left">
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#8C8177]">Receipt</span>
              <span className="font-mono text-[#F5EFE8]">{doneState.receipt}</span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#8C8177]">Amount</span>
              <span className="font-mono font-semibold text-[#D99B58]">{formatINR(doneState.amountINR)}</span>
            </div>
            {doneState.refId && (
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-[#8C8177]">Reference</span>
                <span className="font-mono text-[#F5EFE8]">{doneState.refId}</span>
              </div>
            )}
          </div>
          <Button variant="primary" className="w-full" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : upiSession ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded-md border border-[#2E251E] bg-[#110E0C] flex items-center justify-between">
            <div>
              <p className="text-[11px] font-mono text-[#8C8177]">{upiSession.receipt}</p>
              <p className="text-xs text-[#C5B9AD]">{upiSession.payeeName}</p>
            </div>
            <p className="text-xl font-mono font-semibold text-[#D99B58] tabular-nums">
              {formatINR(upiSession.amountINR)}
            </p>
          </div>

          {qrDataUrl && (
            <div className="flex flex-col items-center gap-2">
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${upiSession.receipt}`}
                className="w-48 h-48 rounded-lg bg-white p-2 border border-[#3A2E24]"
              />
              <p className="text-[11px] text-[#8C8177]">Scan with GPay, PhonePe, Paytm or BHIM</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-[#2A211B] bg-[#110E0C] text-xs">
            <span className="font-mono text-[#E8DDD1] truncate">{upiSession.upiId}</span>
            <button
              type="button"
              onClick={handleCopyUpi}
              className="inline-flex items-center gap-1 text-[#D99B58] hover:text-[#F5EFE8] cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          {isSafeUpiHref(upiSession.upiUri) && (
            <a
              href={upiSession.upiUri}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-[#3A2E24] bg-[#211B16] hover:bg-[#2C231D] text-xs font-medium text-[#F5EFE8]"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#D99B58]" />
              Open UPI App on Mobile
            </a>
          )}

          <form onSubmit={handleSubmitUtr} className="space-y-3 pt-2 border-t border-[#241D17]">
            <Field
              label="Enter UPI Transaction ID / UTR after paying"
              required
              hint="Usually a 12-digit number inside your UPI app receipt."
            >
              <Input
                required
                value={utrRef}
                onChange={(e) => setUtrRef(e.target.value)}
                placeholder="e.g. 435198204512"
              />
            </Field>
            {error && <p className="text-xs text-[#E66B6B]">{error}</p>}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setUpiSession(null)} disabled={busy}>
                Back
              </Button>
              <Button type="submit" variant="primary" className="flex-1" disabled={busy}>
                {busy ? 'Submitting...' : 'Submit UTR for Verification'}
              </Button>
            </div>
          </form>
        </div>
      ) : nothingEnabled ? (
        <div className="py-6 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[#E5A33E] mx-auto" />
          <p className="text-sm font-medium text-[#F5EFE8]">Online Payments Coming Soon</p>
          <p className="text-xs text-[#8C8177]">
            The showroom owner has not enabled Razorpay keys or a UPI ID yet. Please contact us directly to complete your order.
          </p>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : (
        <form onSubmit={handleProceed} className="space-y-4">
          {linkedReq ? (
            <div className="p-4 rounded-md border border-[#2E251E] bg-[#110E0C] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-[#8C8177]">{linkedReq.receipt}</span>
                {linkedReq.invoiceRef && (
                  <span className="text-[11px] font-mono text-[#A69B90]">{linkedReq.invoiceRef}</span>
                )}
              </div>
              <p className="text-sm font-medium text-[#F5EFE8]">{linkedReq.purpose}</p>
              <p className="text-2xl font-mono font-semibold text-[#D99B58] tabular-nums">
                {formatINR(linkedReq.amountINR)}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Amount (INR ₹)" required>
                  <Input
                    type="number"
                    min="1"
                    max="5000000"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 2500"
                  />
                </Field>
                <Field label="Invoice / Quote No.">
                  <Input
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                    placeholder="Optional"
                  />
                </Field>
              </div>
              <Field label="Purpose / Product" required>
                <Input
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Service advance or order payment"
                />
              </Field>
              <Field label="Your Name" required>
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Phone">
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile"
                  />
                </Field>
                <Field label="Email (for receipt)">
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Optional"
                  />
                </Field>
              </div>
            </>
          )}

          {/* Method Selector */}
          <div className="grid grid-cols-2 gap-2.5">
            {config?.razorpayEnabled && (
              <button
                type="button"
                onClick={() => setMethod('razorpay')}
                className={`p-3 rounded-md border text-left text-xs cursor-pointer transition-colors ${
                  method === 'razorpay'
                    ? 'border-[#D99B58] bg-[#241C16] text-[#F5EFE8]'
                    : 'border-[#2E251E] bg-[#110E0C] text-[#A69B90]'
                }`}
              >
                <CreditCard className="w-4 h-4 text-[#D99B58] mb-1" />
                <p className="font-semibold">Cards / UPI / Bank</p>
                <p className="text-[10px] text-[#786D63]">Instant via Razorpay</p>
              </button>
            )}
            {config?.upiEnabled && (
              <button
                type="button"
                onClick={() => setMethod('upi_manual')}
                className={`p-3 rounded-md border text-left text-xs cursor-pointer transition-colors ${
                  method === 'upi_manual'
                    ? 'border-[#D99B58] bg-[#241C16] text-[#F5EFE8]'
                    : 'border-[#2E251E] bg-[#110E0C] text-[#A69B90]'
                }`}
              >
                <QrCode className="w-4 h-4 text-[#D99B58] mb-1" />
                <p className="font-semibold">Direct UPI QR</p>
                <p className="text-[10px] text-[#786D63]">GPay · PhonePe · Paytm</p>
              </button>
            )}
          </div>

          {error && <p className="text-xs text-[#E66B6B]">{error}</p>}

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            <ShieldCheck className="w-4 h-4" />
            {busy
              ? 'Preparing Checkout...'
              : method === 'razorpay'
                ? 'Proceed to Secure Pay'
                : 'Show UPI QR Code'}
          </Button>
        </form>
      )}
    </Modal>
  );
}
