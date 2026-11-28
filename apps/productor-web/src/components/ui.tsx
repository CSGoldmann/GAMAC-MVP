/**
 * Componentes de interfaz propios (sin dependencias). Controles ≥ 44 px, foco visible y estados
 * siempre con TEXTO + ícono (nunca solo color).
 */
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { IconAlert, IconCheck, IconClock, IconError, IconInfo, IconUndo } from './icons';

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const BTN_BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const BTN_VARIANTS = {
  primary: 'bg-leaf text-white hover:bg-leaf-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-canvas',
  danger: 'border border-error bg-surface text-error hover:bg-error-soft',
  ghost: 'text-leaf underline-offset-4 hover:underline',
} as const;
export type ButtonVariant = keyof typeof BTN_VARIANTS;

export function buttonClass(variant: ButtonVariant = 'primary', extra = ''): string {
  return `${BTN_BASE} ${BTN_VARIANTS[variant]} ${extra}`.trim();
}

export function Button({ variant = 'primary', className = '', ...rest }: ComponentProps<'button'> & { variant?: ButtonVariant }) {
  return <button type="button" className={buttonClass(variant, className)} {...rest} />;
}

export function LinkButton({ variant = 'primary', className = '', ...rest }: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={buttonClass(variant, className)} {...rest} />;
}

export const inputClass =
  'block w-full min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-base text-ink placeholder:text-ink-muted aria-[invalid=true]:border-error';

export function Card({ children, className = '', id, labelledBy }: { children: ReactNode; className?: string; id?: string; labelledBy?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={`rounded-xl border border-line bg-surface p-4 shadow-sm sm:p-5 ${className}`}>
      {children}
    </section>
  );
}

export function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-3 text-xl font-bold text-ink">
      {children}
    </h2>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">{title}</h1>
        {description ? <div className="mt-1 max-w-3xl text-ink-muted">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

const TONE_STYLES: Record<Tone, string> = {
  success: 'border-success bg-success-soft text-ink',
  warning: 'border-warning bg-warning-soft text-ink',
  error: 'border-error bg-error-soft text-ink',
  info: 'border-line-strong bg-canvas text-ink',
  neutral: 'border-line bg-surface text-ink',
};

const TONE_ICON_COLOR: Record<Tone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-error',
  info: 'text-leaf',
  neutral: 'text-ink-muted',
};

export function ToneIcon({ tone, size = 20 }: { tone: Tone; size?: number }) {
  const cls = `shrink-0 ${TONE_ICON_COLOR[tone]}`;
  if (tone === 'success') return <IconCheck size={size} className={cls} />;
  if (tone === 'warning') return <IconAlert size={size} className={cls} />;
  if (tone === 'error') return <IconError size={size} className={cls} />;
  return <IconInfo size={size} className={cls} />;
}

/** Aviso con ícono + título. role="alert" solo para errores (anuncio inmediato). */
export function Alert({ tone = 'info', title, children, id, live }: { tone?: Tone; title: ReactNode; children?: ReactNode; id?: string; live?: boolean }) {
  const role = tone === 'error' ? 'alert' : live ? 'status' : undefined;
  return (
    <div id={id} role={role} className={`flex gap-3 rounded-lg border-l-4 border px-4 py-3 ${TONE_STYLES[tone]}`}>
      <ToneIcon tone={tone} />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {children ? <div className="mt-1 text-sm text-ink">{children}</div> : null}
      </div>
    </div>
  );
}

const BADGE_STYLES: Record<Tone, string> = {
  success: 'border-success text-success',
  warning: 'border-warning text-warning',
  error: 'border-error text-error',
  info: 'border-leaf text-leaf',
  neutral: 'border-line-strong text-ink-muted',
};

export type BadgeIcon = 'check' | 'alert' | 'error' | 'info' | 'clock' | 'undo';

/** Estado con texto + ícono. */
export function StatusBadge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: BadgeIcon; children: ReactNode }) {
  const ic = icon ?? (tone === 'success' ? 'check' : tone === 'warning' ? 'alert' : tone === 'error' ? 'error' : 'info');
  const Icon = { check: IconCheck, alert: IconAlert, error: IconError, info: IconInfo, clock: IconClock, undo: IconUndo }[ic];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border bg-surface px-2.5 py-0.5 text-sm font-semibold ${BADGE_STYLES[tone]}`}>
      <Icon size={16} />
      <span className="text-ink">{children}</span>
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-surface px-4 py-8 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="mt-2 text-ink-muted">{children}</div> : null}
    </div>
  );
}

/** Tabla con desplazamiento horizontal propio (la página nunca se desborda). */
export function DataTable({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm sm:text-base">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export const th = 'border-b border-line bg-canvas px-3 py-2 font-semibold text-ink';
export const td = 'border-b border-line px-3 py-2 align-top';

export function Dl({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-sm text-ink-muted">{k}</dt>
          <dd className="font-medium text-ink">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ErrorAlert({ error, title = 'No se pudieron cargar los datos' }: { error: { code: string; message: string }; title?: string }) {
  return (
    <Alert tone="error" title={title}>
      {error.message} <span className="text-ink-muted">(código {error.code})</span>
    </Alert>
  );
}
