import type { ReactNode } from 'react';
import { statusLabel } from '@hortinexo/domain';
import { IconAlert, IconCheck, IconClock, IconInfo, IconSprout, IconBox, IconX } from './icons';

type Tone = 'info' | 'ok' | 'warn' | 'error';

const toneClass: Record<Tone, string> = {
  info: 'border-line bg-surface text-ink',
  ok: 'border-ok bg-leaf-soft text-ink',
  warn: 'border-warn bg-warn-soft text-warn-ink',
  error: 'border-err bg-err-soft text-ink',
};
const toneIcon: Record<Tone, ReactNode> = {
  info: <IconInfo className="mt-0.5 shrink-0 text-leaf" />,
  ok: <IconCheck className="mt-0.5 shrink-0 text-ok" />,
  warn: <IconAlert className="mt-0.5 shrink-0 text-warn" />,
  error: <IconX className="mt-0.5 shrink-0 text-err" />,
};

/** Aviso con texto + icono (nunca solo color). */
export function Notice({
  tone = 'info',
  title,
  children,
  role,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  role?: 'status' | 'alert';
}) {
  return (
    <div role={role} className={`flex gap-3 rounded-lg border-l-4 border p-4 ${toneClass[tone]}`}>
      {toneIcon[tone]}
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? 'mt-1' : ''}>{children}</div> : null}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

type Machine = 'request' | 'offer' | 'order';

const STATUS_TONE: Record<string, Tone> = {
  // solicitud
  draft: 'info',
  published: 'ok',
  closed: 'info',
  expired: 'warn',
  cancelled: 'error',
  // oferta
  submitted: 'info',
  selected: 'ok',
  rejected: 'info',
  withdrawn: 'info',
  // pedido
  awaiting_supplier: 'warn',
  confirmed: 'ok',
  delivered: 'ok',
  completed: 'ok',
  disputed: 'error',
};

const badgeClass: Record<Tone, string> = {
  info: 'border-line bg-canvas text-ink',
  ok: 'border-ok bg-leaf-soft text-leaf-hover',
  warn: 'border-warn bg-warn-soft text-warn-ink',
  error: 'border-err bg-err-soft text-err',
};

function toneIconSmall(tone: Tone) {
  if (tone === 'ok') return <IconCheck size={16} />;
  if (tone === 'warn') return <IconClock size={16} />;
  if (tone === 'error') return <IconAlert size={16} />;
  return <IconInfo size={16} />;
}

/** Estado comercial con la etiqueta del dominio (statusLabel), texto + icono. */
export function StatusBadge({ machine, status }: { machine: Machine; status: string }) {
  const tone = STATUS_TONE[status] ?? 'info';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold ${badgeClass[tone]}`}>
      {toneIconSmall(tone)}
      {statusLabel(machine, status)}
    </span>
  );
}

/** Plazo de confirmación vencido en un pedido que sigue «Esperando proveedor» (texto + icono). */
export function DeadlinePassedBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-err bg-err-soft px-2.5 py-1 text-sm font-semibold text-err">
      <IconAlert size={16} />
      Plazo de confirmación vencido
    </span>
  );
}

/** Tipo de publicación: existencia declarada vs cosecha estimada (CA32). */
export function ListingKindBadge({ kind }: { kind: 'in_stock' | 'expected' }) {
  if (kind === 'expected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-warn bg-warn-soft px-2.5 py-1 text-sm font-semibold text-warn-ink">
        <IconSprout size={16} />
        Cosecha estimada — no es stock garantizado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-ok bg-leaf-soft px-2.5 py-1 text-sm font-semibold text-leaf-hover">
      <IconBox size={16} />
      Existencia declarada por el proveedor
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-md bg-canvas px-2 py-0.5 text-sm text-ink">{children}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children ? <div className="mt-2 text-ink-2">{children}</div> : null}
    </div>
  );
}

/** Lista de pares etiqueta/valor accesible (dl). */
export function DefList({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-sm font-semibold text-ink-2">{k}</dt>
          <dd className="mt-0.5">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Error al cargar datos desde el backend (sin inventar contenido). */
export function LoadError({ message }: { message: string }) {
  return (
    <Notice tone="error" title="No se pudieron cargar los datos" role="alert">
      <p>{message}</p>
    </Notice>
  );
}
