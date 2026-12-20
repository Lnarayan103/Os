import React, { Component, type ReactNode } from 'react';
import { X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ToastMessage } from '../../types/erp';

// ── Error Boundary ───────────────────────────────────────────────────────────
interface EBState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): EBState {
    return { hasError: true, message: error?.message || 'Unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (friendly.startsWith('{')) {
        try {
          const parsed = JSON.parse(friendly) as { error?: string; operationType?: string; path?: string };
          friendly = `Database access issue (${parsed.operationType || 'read'} on ${parsed.path || 'record'}): ${parsed.error || 'Insufficient permissions.'}`;
        } catch {
          // leave raw
        }
      }
      return (
        <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#181411] border border-[#2E251E] rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#D45555]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-semibold">Something went wrong</h2>
            </div>
            <p className="text-sm text-[#A69B90] leading-relaxed">{friendly}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md bg-[#C88A4B] hover:bg-[#D99B58] text-[#0C0A09] text-sm font-semibold transition-colors cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Buttons ──────────────────────────────────────────────────────────────────
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const variants = {
    primary: 'bg-[#C88A4B] hover:bg-[#D99B58] text-[#0C0A09] font-semibold border border-transparent',
    secondary: 'bg-[#211B16] hover:bg-[#2C241D] text-[#F5EFE8] font-medium border border-[#382D24]',
    ghost: 'bg-transparent hover:bg-[#211B16] text-[#A69B90] hover:text-[#F5EFE8] font-medium border border-transparent',
    danger: 'bg-[#361B1B] hover:bg-[#4A2222] text-[#F29999] font-medium border border-[#5B2A2A]',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[40px]',
    lg: 'px-5 py-2.5 text-sm min-h-[44px]',
  };
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-md whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C88A4B] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    />
  );
}

// ── Form Inputs ──────────────────────────────────────────────────────────────
const fieldBase =
  'w-full bg-[#110E0C] border border-[#2E251E] rounded-md px-3 py-2 text-sm text-[#F5EFE8] placeholder:text-[#6E6359] focus:outline-none focus:border-[#C88A4B] transition-colors min-h-[40px]';

export function Field({
  label,
  hint,
  required,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="flex items-center gap-1 text-xs font-medium text-[#C5B9AD]">
        {label}
        {required && <span className="text-[#C88A4B]">*</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-[#786D63]">{hint}</span>}
    </label>
  );
}

export function Input({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${fieldBase} ${className}`} {...props} />;
}

export function Select({ className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${fieldBase} cursor-pointer ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${fieldBase} min-h-[84px] resize-y ${className}`} {...props} />;
}

// ── Layout Surfaces ──────────────────────────────────────────────────────────
export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#241D17]">
      <div className="space-y-1 min-w-0">
        <h1 className="text-2xl sm:text-[26px] font-semibold text-[#F5EFE8] tracking-tight leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-[#A69B90]">{subtitle}</p>}
      </div>
      {action && <div className="flex items-center gap-2 flex-wrap shrink-0">{action}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  meta,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string;
  meta?: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger' | 'accent';
  onClick?: () => void;
}) {
  const toneClass = {
    default: 'text-[#F5EFE8]',
    accent: 'text-[#D99B58]',
    ok: 'text-[#48C288]',
    warn: 'text-[#E5A33E]',
    danger: 'text-[#E66B6B]',
  }[tone];

  const inner = (
    <>
      <p className="text-xs font-medium text-[#A69B90]">{label}</p>
      <p className={`mt-2 text-2xl font-mono font-semibold tabular-nums tracking-tight ${toneClass}`}>
        {value}
      </p>
      {meta && <p className="mt-1.5 text-xs text-[#786D63]">{meta}</p>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full text-left bg-[#16120F] hover:bg-[#1C1713] border border-[#2A211B] rounded-lg p-4 transition-colors cursor-pointer"
      >
        {inner}
      </button>
    );
  }
  return <div className="bg-[#16120F] border border-[#2A211B] rounded-lg p-4">{inner}</div>;
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`bg-[#16120F] border border-[#2A211B] rounded-lg ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#241D17]">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-[#F5EFE8] truncate">{title}</h2>}
            {subtitle && <p className="text-xs text-[#8C8177] mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

// ── Unboxed Semantic Status Text (Zero-Pill Discipline) ──────────────────────
export function StatusText({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'ok' | 'warn' | 'danger' | 'accent' | 'neutral';
}) {
  const color = {
    ok: 'text-[#48C288]',
    warn: 'text-[#E5A33E]',
    danger: 'text-[#E66B6B]',
    accent: 'text-[#D99B58]',
    neutral: 'text-[#A69B90]',
  }[tone];
  return <span className={`text-xs font-medium whitespace-nowrap ${color}`}>{label}</span>;
}

// ── Empty State ──────────────────────────────────────────────────────────────
export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      <div className="w-11 h-11 rounded-lg bg-[#211B16] border border-[#322820] flex items-center justify-center text-[#C88A4B] mb-4">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[#F5EFE8]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#8C8177] max-w-md leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

// ── Modal ────────────────────────────────────────────────────────────────────
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  const maxW = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
  }[size];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 no-print">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 w-full ${maxW} max-h-[92vh] flex flex-col bg-[#16120F] border border-[#322820] rounded-lg shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#241D17] shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#F5EFE8] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-[#8C8177] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-[#8C8177] hover:text-[#F5EFE8] hover:bg-[#241D17] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-[#241D17] bg-[#120F0C] flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Toast Container ──────────────────────────────────────────────────────────
export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] no-print">
      {toasts.map((t) => {
        const icon =
          t.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#48C288] shrink-0" />
          ) : t.kind === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-[#E66B6B] shrink-0" />
          ) : t.kind === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#E5A33E] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#D99B58] shrink-0" />
          );
        return (
          <div
            key={t.id}
            className="flex items-start gap-2.5 bg-[#1E1814] border border-[#382D24] rounded-md px-3.5 py-2.5 text-sm text-[#F5EFE8] shadow-xl"
          >
            {icon}
            <p className="flex-1 text-xs leading-relaxed">{t.text}</p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[#8C8177] hover:text-[#F5EFE8] cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
