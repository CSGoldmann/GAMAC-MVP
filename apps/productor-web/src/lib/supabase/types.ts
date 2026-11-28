import type { SupabaseClient } from '@supabase/supabase-js';

/** Cliente sin tipos generados: las filas se tipan a mano en src/lib/data/*. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DB = SupabaseClient<any, 'public', any>;
