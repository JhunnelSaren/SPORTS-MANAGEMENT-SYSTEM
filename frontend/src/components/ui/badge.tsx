import * as React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'default' | 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'outline';

const STYLES: Record<BadgeVariant, string> = {
  default: 'bg-slate-100 text-slate-700 border-slate-200',
  primary: 'bg-navy text-white border-navy',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  outline: 'bg-white text-slate-600 border-slate-300',
};

export function Badge({
  className,
  variant = 'default',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        STYLES[variant],
        className
      )}
      {...props}
    />
  );
}

export function statusVariant(status?: string | null): BadgeVariant {
  const s = String(status || '').toLowerCase();
  if (['active', 'completed', 'verified', 'present', 'cleared', 'available', 'approved', 'recovered'].includes(s)) {
    return 'success';
  }
  if (['live', 'upcoming', 'scheduled', 'pending', 'pending_verification', 'in_progress', 'low_stock', 'restricted', 'late', 'recovering'].includes(s)) {
    return 'warning';
  }
  if (['injured', 'disqualified', 'cancelled', 'disputed', 'absent', 'damaged', 'missing', 'not_cleared', 'withdrawn', 'suspended', 'checked_out'].includes(s)) {
    return 'danger';
  }
  if (['excused', 'graduated', 'transferred', 'archived'].includes(s)) {
    return 'info';
  }
  return 'default';
}
