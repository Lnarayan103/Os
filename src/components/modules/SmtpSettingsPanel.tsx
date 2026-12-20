import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw, Send, CheckCircle2, AlertCircle, ShieldCheck, Save } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { showroomApi, type SmtpStatusPayload } from '../../lib/apiClient';
import { Button, Field, Input, SectionCard, StatusText, Textarea } from '../ui/Primitives';

const CATEGORY_LABELS: Record<string, string> = {
  test: 'Test',
  inquiry_alert: 'Admin Alert',
  inquiry_receipt: 'Receipt',
  inquiry_reply: 'Reply',
  direct: 'Direct',
};

export function SmtpSettingsPanel() {
  const { firebaseUser } = useAuth();
  const { notify } = useStore();

  const [status, setStatus] = useState<SmtpStatusPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [sendingDirect, setSendingDirect] = useState(false);

  // Non-secret notification preferences
  const [notifyOnNewInquiry, setNotifyOnNewInquiry] = useState(true);
  const [notifyCustomerOnReply, setNotifyCustomerOnReply] = useState(true);
  const [adminNotifyEmail, setAdminNotifyEmail] = useState('');
  const [fromName, setFromName] = useState('Narayan Smart Showroom');
  const [replyTo, setReplyTo] = useState('');

  // Test email + Direct email
  const [testRecipient, setTestRecipient] = useState(firebaseUser?.email || '');
  const [directTo, setDirectTo] = useState('');
  const [directSubject, setDirectSubject] = useState('');
  const [directMessage, setDirectMessage] = useState('');
  const [verifyFeedback, setVerifyFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await showroomApi.getSmtpStatus();
      setStatus(data);
      setNotifyOnNewInquiry(data.prefs.notifyOnNewInquiry);
      setNotifyCustomerOnReply(data.prefs.notifyCustomerOnReply);
      setAdminNotifyEmail(data.prefs.adminNotifyEmail);
      setFromName(data.prefs.fromName);
      setReplyTo(data.prefs.replyTo);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not load SMTP status.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!testRecipient && firebaseUser?.email) {
      setTestRecipient(firebaseUser.email);
    }
  }, [firebaseUser?.email, testRecipient]);

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      const res = await showroomApi.updateSmtpPrefs({
        notifyOnNewInquiry,
        notifyCustomerOnReply,
        adminNotifyEmail: adminNotifyEmail.trim(),
        fromName: fromName.trim(),
        replyTo: replyTo.trim(),
      });
      setStatus((prev) => (prev ? { ...prev, prefs: res.prefs } : prev));
      notify('success', 'SMTP notification preferences saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyFeedback(null);
    try {
      const res = await showroomApi.verifySmtp();
      const msg = `Connected to ${res.host}:${res.port} (${res.secure ? 'SSL/TLS' : 'STARTTLS'}).`;
      setVerifyFeedback({ ok: true, text: msg });
      notify('success', 'SMTP connection verified.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP verification failed.';
      setVerifyFeedback({ ok: false, text: msg });
      notify('error', msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleSendTest = async () => {
    if (!testRecipient.trim()) {
      notify('warning', 'Enter a recipient email address first.');
      return;
    }
    setSendingTest(true);
    try {
      await showroomApi.sendTestEmail(testRecipient.trim());
      notify('success', `Test email sent to ${testRecipient.trim()}.`);
      await loadStatus();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not send test email.');
      await loadStatus();
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directTo.trim() || !directSubject.trim() || !directMessage.trim()) return;
    setSendingDirect(true);
    try {
      await showroomApi.sendDirectEmail({
        to: directTo.trim(),
        subject: directSubject.trim(),
        message: directMessage.trim(),
      });
      notify('success', `Email sent to ${directTo.trim()}.`);
      setDirectSubject('');
      setDirectMessage('');
      await loadStatus();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to send email.');
      await loadStatus();
    } finally {
      setSendingDirect(false);
    }
  };

  return (
    <SectionCard
      title="SMTP Email Service"
      subtitle="Automatic inquiry alerts, customer confirmations, and showroom replies powered by server-side SMTP."
      action={
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadStatus()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={handleVerify} disabled={verifying || !status?.configured}>
            <ShieldCheck className="w-3.5 h-3.5" />
            {verifying ? 'Checking...' : 'Verify Connection'}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Connection Summary (Read-only masked env status) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#D99B58]" />
                <span className="text-sm font-medium text-[#F5EFE8]">Relay Status</span>
              </div>
              <StatusText
                label={status?.configured ? 'Configured' : 'Pending Secrets'}
                tone={status?.configured ? 'ok' : 'warn'}
              />
            </div>

            {status?.configured ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-1">
                <div>
                  <dt className="text-[#786D63]">Host</dt>
                  <dd className="font-mono text-[#E8DDD1] truncate">{status.host}</dd>
                </div>
                <div>
                  <dt className="text-[#786D63]">Port / TLS</dt>
                  <dd className="font-mono text-[#E8DDD1]">
                    {status.port} ({status.secure ? 'SSL/TLS' : 'STARTTLS'})
                  </dd>
                </div>
                <div>
                  <dt className="text-[#786D63]">Account</dt>
                  <dd className="font-mono text-[#E8DDD1] truncate">{status.userMasked}</dd>
                </div>
                <div>
                  <dt className="text-[#786D63]">From Address</dt>
                  <dd className="font-mono text-[#E8DDD1] truncate">{status.fromPreview}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-[#A69B90] leading-relaxed">
                SMTP credentials stay strictly on the server for security. Add these variables in your project environment secrets, then restart the server:
              </p>
            )}

            {verifyFeedback && (
              <div
                className={`flex items-start gap-2 rounded-md px-3 py-2 text-xs border ${
                  verifyFeedback.ok
                    ? 'bg-[#122219] border-[#264D37] text-[#7BE0A8]'
                    : 'bg-[#2B1717] border-[#4E2828] text-[#F2A6A6]'
                }`}
              >
                {verifyFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{verifyFeedback.text}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-6 bg-[#110E0C] border border-[#241D17] rounded-md p-4 space-y-2 text-xs">
            <p className="font-medium text-[#F5EFE8]">Server Environment Variables</p>
            <div className="font-mono text-[11px] text-[#C5B9AD] space-y-1 leading-relaxed">
              <p>SMTP_HOST <span className="text-[#786D63]">(e.g. smtp.gmail.com, smtp-relay.brevo.com, smtp.zoho.in)</span></p>
              <p>SMTP_PORT <span className="text-[#786D63]">(587 for STARTTLS, 465 for SSL)</span></p>
              <p>SMTP_SECURE <span className="text-[#786D63]">(false for 587, true for 465)</span></p>
              <p>SMTP_USER <span className="text-[#786D63]">(SMTP login / email address)</span></p>
              <p>SMTP_PASS <span className="text-[#786D63]">(App Password or SMTP API key)</span></p>
              <p>SMTP_FROM <span className="text-[#786D63]">(optional verified sender email)</span></p>
              <p>SMTP_ADMIN_EMAIL <span className="text-[#786D63]">(optional default admin alert inbox)</span></p>
            </div>
            {status && status.missingVars.length > 0 && (
              <p className="text-[11px] text-[#D99B58] pt-1">
                Missing: {status.missingVars.join(', ')}
              </p>
            )}
          </div>
        </div>

        {/* Notification Preferences */}
        <div className="border-t border-[#241D17] pt-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F5EFE8]">Automated Email Triggers</h3>
              <p className="text-xs text-[#8C8177]">Choose when customer and admin notifications are sent.</p>
            </div>
            <Button variant="secondary" size="sm" onClick={handleSavePrefs} disabled={savingPrefs}>
              <Save className="w-3.5 h-3.5" />
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label className="flex items-start gap-3 p-3 rounded-md bg-[#110E0C] border border-[#241D17] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnNewInquiry}
                onChange={(e) => setNotifyOnNewInquiry(e.target.checked)}
                className="mt-0.5 accent-[#C88A4B]"
              />
              <div>
                <p className="font-medium text-[#F5EFE8]">New Inquiry &amp; Service Booking Alerts</p>
                <p className="text-[#8C8177] mt-0.5">
                  Emails Admin Alert inbox and sends an automatic receipt to the customer.
                </p>
              </div>
            </label>
            <label className="flex items-start gap-3 p-3 rounded-md bg-[#110E0C] border border-[#241D17] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyCustomerOnReply}
                onChange={(e) => setNotifyCustomerOnReply(e.target.checked)}
                className="mt-0.5 accent-[#C88A4B]"
              />
              <div>
                <p className="font-medium text-[#F5EFE8]">Customer Status &amp; Reply Emails</p>
                <p className="text-[#8C8177] mt-0.5">
                  Emails the customer when staff update an inquiry status or add a reply note.
                </p>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Admin Alert Email">
              <Input
                type="email"
                value={adminNotifyEmail}
                onChange={(e) => setAdminNotifyEmail(e.target.value)}
                placeholder="owner@example.com"
              />
            </Field>
            <Field label="Sender Display Name">
              <Input
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="Narayan Smart Showroom"
              />
            </Field>
            <Field label="Reply-To Email (Optional)">
              <Input
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="support@example.com"
              />
            </Field>
          </div>
        </div>

        {/* Test & Direct Email */}
        <div className="border-t border-[#241D17] pt-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F5EFE8]">Send Test Email</h3>
            <p className="text-xs text-[#8C8177]">
              Confirm live SMTP delivery to your inbox once secrets are configured.
            </p>
            <div className="flex gap-2">
              <Input
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="you@example.com"
              />
              <Button variant="primary" size="sm" onClick={handleSendTest} disabled={sendingTest || !status?.configured}>
                <Send className="w-3.5 h-3.5" />
                {sendingTest ? 'Sending...' : 'Send Test'}
              </Button>
            </div>
          </div>

          <form onSubmit={handleSendDirect} className="lg:col-span-7 space-y-3">
            <h3 className="text-sm font-semibold text-[#F5EFE8]">Quick Customer Email</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Recipient Email" required>
                <Input
                  type="email"
                  required
                  value={directTo}
                  onChange={(e) => setDirectTo(e.target.value)}
                  placeholder="customer@example.com"
                />
              </Field>
              <Field label="Subject" required>
                <Input
                  required
                  value={directSubject}
                  onChange={(e) => setDirectSubject(e.target.value)}
                  placeholder="Quotation / Appointment update"
                />
              </Field>
            </div>
            <Field label="Message" required>
              <Textarea
                required
                value={directMessage}
                onChange={(e) => setDirectMessage(e.target.value)}
                placeholder="Write a plain-text update for your customer..."
                className="!min-h-[76px]"
              />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" variant="secondary" size="sm" disabled={sendingDirect || !status?.configured}>
                <Send className="w-3.5 h-3.5" />
                {sendingDirect ? 'Sending...' : 'Send Email'}
              </Button>
            </div>
          </form>
        </div>

        {/* Delivery Log */}
        {status && status.recentLogs.length > 0 && (
          <div className="border-t border-[#241D17] pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F5EFE8]">Recent Email Delivery Log</h3>
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#241D17] text-[#8C8177]">
                    <th className="py-2 text-left font-medium">Time</th>
                    <th className="py-2 text-left font-medium">Type</th>
                    <th className="py-2 text-left font-medium">Recipient</th>
                    <th className="py-2 text-left font-medium">Subject</th>
                    <th className="py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1814]">
                  {status.recentLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 text-[#8C8177] whitespace-nowrap font-mono">
                        {new Date(log.at).toLocaleString()}
                      </td>
                      <td className="py-2.5 text-[#C5B9AD] whitespace-nowrap">
                        {CATEGORY_LABELS[log.category] || log.category}
                      </td>
                      <td className="py-2.5 text-[#A69B90] font-mono whitespace-nowrap">{log.to}</td>
                      <td className="py-2.5 text-[#E8DDD1] max-w-[260px] truncate" title={log.detail}>
                        {log.subject}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <StatusText
                          label={log.status === 'sent' ? 'Sent' : 'Failed'}
                          tone={log.status === 'sent' ? 'ok' : 'warn'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
