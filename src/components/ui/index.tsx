'use client';
import React from 'react';
import { formatPKR, formatAmount } from '@/lib/utils/money';

/* ───── KPI Card ───── */
interface KpiCardProps {
  title: string;
  valuePaisa: number;
  icon: React.ReactNode;
  color?: string;
  prefix?: string;
  change?: string;
  href?: string;
}
export function KpiCard({ title, valuePaisa, icon, color = 'var(--indigo)', prefix = 'PKR ', href }: KpiCardProps) {
  const formatted = formatAmount(valuePaisa);
  const card = (
    <div
      className="bg-white rounded-xl border p-4 flex flex-col gap-3 hover:shadow-sm transition-shadow"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-start justify-between">
        <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          {title}
        </p>
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: `${color}18`, color }}
        >
          {icon}
        </div>
      </div>
      <div>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{prefix}</p>
        <p className="text-2xl font-bold" style={{ color: 'var(--navy)' }}>{formatted}</p>
      </div>
    </div>
  );
  if (href) return <a href={href}>{card}</a>;
  return card;
}

/* ───── Page Header ───── */
interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
}
export function PageHeader({ title, subtitle, actions, breadcrumbs }: PageHeaderProps) {
  return (
    <div
      className="flex items-start justify-between px-6 py-5 border-b bg-white flex-wrap gap-3"
      style={{ borderColor: 'var(--border)' }}
    >
      <div>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="flex items-center gap-1 text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span>/</span>}
                {b.href ? (
                  <a href={b.href} className="hover:underline">{b.label}</a>
                ) : (
                  <span>{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="text-xl font-bold" style={{ color: 'var(--navy)' }}>{title}</h1>
        {subtitle && <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

/* ───── Button ───── */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  loading?: boolean;
}
export function Button({ variant = 'primary', size = 'md', icon, loading, children, className = '', disabled, ...rest }: ButtonProps) {
  const colors: Record<string, string> = {
    primary: `background:var(--indigo);color:#fff;`,
    secondary: `background:#fff;color:var(--navy);border:1px solid var(--border);`,
    danger: `background:var(--danger);color:#fff;`,
    ghost: `background:transparent;color:var(--text-secondary);`,
  };
  const sizes: Record<string, string> = {
    sm: 'text-xs px-3 py-1.5 gap-1.5',
    md: 'text-sm px-4 py-2 gap-2',
    lg: 'text-sm px-5 py-2.5 gap-2',
  };
  const style = colors[variant].split(';').reduce((acc, pair) => {
    const [k, v] = pair.split(':');
    if (k && v) (acc as Record<string, string>)[k.trim()] = v.trim();
    return acc;
  }, {} as React.CSSProperties);

  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-opacity ${sizes[size]} ${className}`}
      style={{ ...style, opacity: disabled || loading ? 0.6 : 1, cursor: disabled || loading ? 'not-allowed' : 'pointer' }}
    >
      {loading ? <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" /> : icon}
      {children}
    </button>
  );
}

/* ───── Input ───── */
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}
export function Input({ label, error, hint, className = '', ...rest }: InputProps) {
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium" style={{ color: '#374151' }}>{label}</label>}
      <input
        {...rest}
        className={`px-3 py-2 rounded-lg border text-sm transition-colors ${className}`}
        style={{
          borderColor: error ? 'var(--danger)' : 'var(--border)',
          outline: 'none',
          background: rest.disabled ? '#F9FAFB' : '#fff',
        }}
        onFocus={(e) => { if (!error) (e.target as HTMLInputElement).style.borderColor = 'var(--indigo)'; rest.onFocus?.(e); }}
        onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = error ? 'var(--danger)' : 'var(--border)'; rest.onBlur?.(e); }}
      />
      {error && <p className="text-xs" style={{ color: 'var(--danger)' }}>{error}</p>}
      {hint && !error && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{hint}</p>}
    </div>
  );
}

/* ───── Select ───── */
interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}
export function Select({ label, error, className = '', children, ...rest }: SelectProps) {
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium" style={{ color: '#374151' }}>{label}</label>}
      <select
        {...rest}
        className={`px-3 py-2 rounded-lg border text-sm bg-white ${className}`}
        style={{ borderColor: error ? 'var(--danger)' : 'var(--border)', outline: 'none' }}
      >
        {children}
      </select>
      {error && <p className="text-xs" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}

/* ───── Badge ───── */
interface BadgeProps {
  label: string;
  color?: 'green' | 'red' | 'yellow' | 'blue' | 'gray';
}
export function Badge({ label, color = 'gray' }: BadgeProps) {
  const colors: Record<string, { bg: string; text: string }> = {
    green: { bg: '#ECFDF5', text: '#059669' },
    red: { bg: '#FEF2F2', text: '#DC2626' },
    yellow: { bg: '#FFFBEB', text: '#D97706' },
    blue: { bg: '#EEF2FF', text: '#4F46E5' },
    gray: { bg: '#F1F5F9', text: '#64748B' },
  };
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium"
      style={{ background: colors[color].bg, color: colors[color].text }}
    >
      {label}
    </span>
  );
}

export function paymentStatusBadge(status: string) {
  const map: Record<string, { label: string; color: BadgeProps['color'] }> = {
    paid: { label: 'Paid', color: 'green' },
    partial: { label: 'Partial', color: 'yellow' },
    unpaid: { label: 'Unpaid', color: 'red' },
    cancelled: { label: 'Cancelled', color: 'gray' },
  };
  const s = map[status] ?? { label: status, color: 'gray' };
  return <Badge label={s.label} color={s.color} />;
}

/* ───── Table ───── */
interface TableProps {
  headers: string[];
  children: React.ReactNode;
  emptyMessage?: string;
  loading?: boolean;
}
export function Table({ headers, children, emptyMessage = 'No records found.', loading }: TableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', background: '#F8FAFC' }}>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 text-left font-semibold text-xs uppercase tracking-wide"
                style={{ color: 'var(--text-secondary)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={headers.length} className="text-center py-12">
                <div className="inline-flex flex-col items-center gap-2">
                  <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Loading…</span>
                </div>
              </td>
            </tr>
          ) : !children || (Array.isArray(children) && children.length === 0) ? (
            <tr>
              <td colSpan={headers.length} className="text-center py-12 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {emptyMessage}
              </td>
            </tr>
          ) : children}
        </tbody>
      </table>
    </div>
  );
}

/* ───── Table Row ───── */
export function Tr({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <tr
      className="border-b hover:bg-gray-50 transition-colors"
      style={{ borderColor: 'var(--border)', cursor: onClick ? 'pointer' : undefined }}
      onClick={onClick}
    >
      {children}
    </tr>
  );
}

export function Td({ children, className = '', align = 'left' }: { children: React.ReactNode; className?: string; align?: 'left' | 'right' | 'center' }) {
  return (
    <td className={`px-4 py-3 ${className}`} style={{ textAlign: align }}>{children}</td>
  );
}

/* ───── Modal ───── */
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  actions?: React.ReactNode;
}
export function Modal({ open, onClose, title, children, size = 'md', actions }: ModalProps) {
  if (!open) return null;
  const widths = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className={`bg-white rounded-2xl shadow-xl w-full ${widths[size]} max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-base" style={{ color: 'var(--navy)' }}>{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>
        <div data-voice-modal-body="true" className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
        {actions && (
          <div className="flex justify-end gap-2 px-6 py-4 border-t" style={{ borderColor: 'var(--border)' }}>
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───── Toast ───── */
interface ToastProps {
  message: string;
  type?: 'success' | 'error' | 'info';
  onClose: () => void;
}
export function Toast({ message, type = 'info', onClose }: ToastProps) {
  const colors = {
    success: { bg: 'var(--emerald)', icon: '✓' },
    error: { bg: 'var(--danger)', icon: '✕' },
    info: { bg: 'var(--indigo)', icon: 'ℹ' },
  };
  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-4 py-3 rounded-xl text-white text-sm shadow-lg animate-bounce"
      style={{ background: colors[type].bg, minWidth: '250px', animationIterationCount: 1 }}
    >
      <span className="font-bold">{colors[type].icon}</span>
      <span className="flex-1">{message}</span>
      <button onClick={onClose} className="text-white/80 hover:text-white ml-2">&times;</button>
    </div>
  );
}

/* ───── Confirm Dialog ───── */
interface ConfirmProps {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  confirmDanger?: boolean;
  loading?: boolean;
}
export function ConfirmDialog({ open, title, message, onConfirm, onCancel, confirmLabel = 'Confirm', confirmDanger, loading }: ConfirmProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <h3 className="font-semibold text-base mb-2" style={{ color: 'var(--navy)' }}>{title}</h3>
        <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>{message}</p>
        <div className="flex gap-3 justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>Cancel</Button>
          <Button variant={confirmDanger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

/* ───── Pagination ───── */
interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (p: number) => void;
}
export function Pagination({ page, totalPages, total, pageSize, onPageChange }: PaginationProps) {
  if (totalPages <= 1) return null;
  const from = Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t" style={{ borderColor: 'var(--border)' }}>
      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
        Showing {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          className="px-2 py-1 text-xs rounded border disabled:opacity-40"
          style={{ borderColor: 'var(--border)' }}
        >
          ‹ Prev
        </button>
        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
          let p: number;
          if (totalPages <= 5) p = i + 1;
          else if (page <= 3) p = i + 1;
          else if (page >= totalPages - 2) p = totalPages - 4 + i;
          else p = page - 2 + i;
          return (
            <button
              key={p}
              onClick={() => onPageChange(p)}
              className="w-7 h-7 text-xs rounded border"
              style={{
                borderColor: p === page ? 'var(--indigo)' : 'var(--border)',
                background: p === page ? 'var(--indigo)' : '#fff',
                color: p === page ? '#fff' : 'inherit',
              }}
            >
              {p}
            </button>
          );
        })}
        <button
          onClick={() => onPageChange(page + 1)}
          disabled={page === totalPages}
          className="px-2 py-1 text-xs rounded border disabled:opacity-40"
          style={{ borderColor: 'var(--border)' }}
        >
          Next ›
        </button>
      </div>
    </div>
  );
}

/* ───── Date Range Filter ───── */
interface DateFilterProps {
  startDate: string;
  endDate: string;
  onStartChange: (v: string) => void;
  onEndChange: (v: string) => void;
}
export function DateFilter({ startDate, endDate, onStartChange, onEndChange }: DateFilterProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>From</span>
      <input
        type="date"
        value={startDate}
        onChange={(e) => onStartChange(e.target.value)}
        className="border rounded-lg px-2 py-1.5 text-xs"
        style={{ borderColor: 'var(--border)', outline: 'none' }}
      />
      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>To</span>
      <input
        type="date"
        value={endDate}
        onChange={(e) => onEndChange(e.target.value)}
        className="border rounded-lg px-2 py-1.5 text-xs"
        style={{ borderColor: 'var(--border)', outline: 'none' }}
      />
    </div>
  );
}

/* ───── Amount display helpers ───── */
export function AmountCell({ paisa, positive = false }: { paisa: number; positive?: boolean }) {
  const isNeg = paisa < 0;
  return (
    <span style={{ color: isNeg ? 'var(--danger)' : positive ? 'var(--emerald)' : 'inherit', fontVariantNumeric: 'tabular-nums' }}>
      {formatPKR(Math.abs(paisa))}
    </span>
  );
}

export function BalanceCell({ paisa, dueTerm = 'DUE', advanceTerm = 'ADV' }: { paisa: number; dueTerm?: string; advanceTerm?: string }) {
  if (paisa === 0) return <Badge label="Settled" color="gray" />;
  return (
    <span style={{ color: paisa > 0 ? 'var(--danger)' : 'var(--emerald)', fontVariantNumeric: 'tabular-nums' }}>
      {formatPKR(Math.abs(paisa))} <span className="text-xs">{paisa > 0 ? dueTerm : advanceTerm}</span>
    </span>
  );
}
