'use client';
/**
 * Contactos privados por sync_push (D01):
 *   upsert_contact { name, phone, notes } con base_version (0 = crear; versión del servidor = editar)
 *   delete_contact {} con base_version
 * Si otra persona/dispositivo cambió el contacto → conflict VERSION_CONFLICT (queda en «Requiere revisión»).
 */
import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { TEXT_LIMITS, defaultUuid } from '@hortinexo/domain';
import { Field, TextArea, TextInput } from '@/components/form';
import { ResultMessage } from '@/components/feedback';
import { Button } from '@/components/ui';
import { useSyncPush } from '@/components/use-sync-push';

export interface ContactValues {
  id?: string;
  name: string;
  phone: string;
  notes: string;
  version?: number;
}

export function ContactForm({ initial, onDone }: { initial?: ContactValues; onDone?: () => void }) {
  const uid = useId();
  const router = useRouter();
  const push = useSyncPush();
  const editing = Boolean(initial?.id);
  const [entityId, setEntityId] = useState(() => initial?.id ?? defaultUuid());
  const [name, setName] = useState(initial?.name ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const errors = {
    name: !name.trim() ? 'El contacto necesita un nombre.' : name.length > TEXT_LIMITS.contact_name ? `Máximo ${TEXT_LIMITS.contact_name} caracteres.` : undefined,
    phone: phone.length > TEXT_LIMITS.contact_phone ? `Máximo ${TEXT_LIMITS.contact_phone} caracteres.` : undefined,
    notes: notes.length > TEXT_LIMITS.contact_notes ? `Máximo ${TEXT_LIMITS.contact_notes} caracteres.` : undefined,
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (errors.name || errors.phone || errors.notes) return;
    const r = await push.send(
      'upsert_contact',
      { name: name.trim(), phone: phone.trim() || null, notes: notes.trim() || null },
      { entityId, baseVersion: initial?.version ?? 0 },
    );
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) {
      if (!editing) {
        setEntityId(defaultUuid());
        setName('');
        setPhone('');
        setNotes('');
        setSubmitted(false);
      }
      router.refresh();
      onDone?.();
    }
  }

  const show = (m: string | undefined) => (submitted ? m : undefined);
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field id={`${uid}-n`} label="Nombre" required error={show(errors.name)}>
          <TextInput id={`${uid}-n`} value={name} maxLength={TEXT_LIMITS.contact_name} autoComplete="off" onChange={(e) => setName(e.target.value)} error={show(errors.name)} />
        </Field>
        <Field id={`${uid}-p`} label="Teléfono (opcional)" error={show(errors.phone)}>
          <TextInput id={`${uid}-p`} type="tel" value={phone} maxLength={TEXT_LIMITS.contact_phone} autoComplete="off" onChange={(e) => setPhone(e.target.value)} error={show(errors.phone)} />
        </Field>
      </div>
      <Field id={`${uid}-o`} label="Notas (opcional)" error={show(errors.notes)}>
        <TextArea id={`${uid}-o`} value={notes} maxLength={TEXT_LIMITS.contact_notes} onChange={(e) => setNotes(e.target.value)} error={show(errors.notes)} />
      </Field>
      <ResultMessage view={push.view}>
        {push.result?.status === 'conflict' ? (
          <p>
            <Link href="/revision" className="underline">
              Ir a «Requiere revisión»
            </Link>
          </p>
        ) : null}
      </ResultMessage>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={push.sending}>
          {push.sending ? 'Enviando…' : editing ? 'Guardar cambios' : 'Agregar contacto'}
        </Button>
        {onDone ? (
          <Button variant="ghost" onClick={onDone} disabled={push.sending}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function ContactRowActions({ contact }: { contact: Required<ContactValues> }) {
  const router = useRouter();
  const push = useSyncPush();
  const [mode, setMode] = useState<'idle' | 'edit' | 'delete'>('idle');

  async function onDelete() {
    const r = await push.send('delete_contact', {}, { entityId: contact.id, baseVersion: contact.version });
    if (r && (r.status === 'accepted' || r.status === 'duplicate')) router.refresh();
  }

  if (mode === 'edit') {
    return (
      <div className="mt-3 rounded-lg bg-canvas p-3">
        <ContactForm initial={contact} onDone={() => setMode('idle')} />
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      <ResultMessage view={push.view} />
      {mode === 'delete' ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3">
          <p className="w-full">
            ¿Eliminar a <strong>{contact.name}</strong>? Los documentos que lo usan conservan su historial.
          </p>
          <Button variant="danger" onClick={onDelete} disabled={push.sending}>
            {push.sending ? 'Enviando…' : 'Sí, eliminar'}
          </Button>
          <Button variant="ghost" onClick={() => setMode('idle')} disabled={push.sending}>
            Cancelar
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setMode('edit')} aria-label={`Editar a ${contact.name}`}>
            Editar
          </Button>
          <Button variant="danger" onClick={() => setMode('delete')} aria-label={`Eliminar a ${contact.name}`}>
            Eliminar
          </Button>
        </div>
      )}
    </div>
  );
}
