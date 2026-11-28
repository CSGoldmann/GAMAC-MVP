import { CommandValidationError, LocalStoreError } from '../domain';

export interface SaveFailure {
  /** Mensaje general (no se muestra «Guardado»). */
  message: string;
  /** Campo del dominio con problema (p. ej. 'amount_clp', 'lines.0.quantity'). */
  field: string | null;
  /** true si falló el almacenamiento del teléfono (CA10). */
  storage: boolean;
}

/** Interpreta un error al guardar un comando local. El formulario conserva lo escrito. */
export function describeSaveError(e: unknown): SaveFailure {
  if (e instanceof CommandValidationError) {
    return { message: e.message, field: e.field ?? null, storage: false };
  }
  if (e instanceof LocalStoreError || (e as { code?: string })?.code === 'LOCAL_STORE_FAILED') {
    return {
      message: `${(e as Error).message} No se guardó nada: lo que escribiste sigue en el formulario. Libera espacio o inténtalo de nuevo.`,
      field: null,
      storage: true,
    };
  }
  return {
    message: `No se pudo guardar en este teléfono: ${e instanceof Error ? e.message : String(e)}. Lo que escribiste sigue en el formulario.`,
    field: null,
    storage: true,
  };
}
