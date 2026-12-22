import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface StatusCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: ReactNode;
  accent?: 'emerald' | 'sky' | 'amber' | 'zinc';
  className?: string;
}

const accentStyles: Record<NonNullable<StatusCardProps['accent']>, string> = {
  emerald: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  sky: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  zinc: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
};

export function StatusCard({
  title,
  value,
  subtitle,
  icon,
  accent = 'zinc',
  className,
}: StatusCardProps) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 shadow-sm backdrop-blur-sm',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{title}</p>
          <p className="mt-1.5 truncate text-base font-semibold text-zinc-100">{value}</p>
          {subtitle ? <p className="mt-1 truncate text-xs text-zinc-400">{subtitle}</p> : null}
        </div>
        <div
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
            accentStyles[accent],
          )}
        >
          {icon}
        </div>
      </div>
    </div>
  );
}
