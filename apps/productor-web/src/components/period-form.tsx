import type { ReactNode } from 'react';
import { buttonClass, inputClass } from './ui';

/** Filtro de período por GET (funciona sin JavaScript). */
export function PeriodForm({ from, to, children, submitLabel = 'Ver período' }: { from: string; to: string; children?: ReactNode; submitLabel?: string }) {
  return (
    <form method="get" className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="flex flex-col gap-1">
        <label htmlFor="desde" className="font-semibold">
          Desde
        </label>
        <input id="desde" name="desde" type="date" defaultValue={from} className={inputClass} required />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="hasta" className="font-semibold">
          Hasta
        </label>
        <input id="hasta" name="hasta" type="date" defaultValue={to} className={inputClass} required />
      </div>
      {children}
      <button type="submit" className={buttonClass('primary')}>
        {submitLabel}
      </button>
    </form>
  );
}
