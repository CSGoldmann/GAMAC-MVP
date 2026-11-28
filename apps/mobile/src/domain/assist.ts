// GENERADO — no editar; fuente: packages/domain
/**
 * Asistencia por REGLAS deterministas (spec 11.1–11.3, D09, RF16, CA23).
 *
 * No hay ML: diccionario visible de palabras frecuentes (vocabulario chileno) y extracción
 * acotada de monto/categoría desde texto. Todo resultado se rotula `kind: 'rules'`
 * («Sugerencia por reglas»), queda como BORRADOR con `needsReview: true` y nunca crea ni
 * confirma una transacción: la persona revisa y guarda con el formulario normal.
 * Ante ambigüedad no se inventa monto ni categoría.
 */

import { parseCLPInput } from './money';

export type ExpenseCategory =
  | 'semillas_plantas'
  | 'fertilizantes'
  | 'otros_insumos'
  | 'mano_obra'
  | 'combustible_energia'
  | 'transporte'
  | 'mantenimiento'
  | 'otros';

export const EXPENSE_CATEGORIES: ReadonlyArray<{ code: ExpenseCategory; label: string }> = [
  { code: 'semillas_plantas', label: 'Semillas y plantas' },
  { code: 'fertilizantes', label: 'Fertilizantes' },
  { code: 'otros_insumos', label: 'Otros insumos' },
  { code: 'mano_obra', label: 'Mano de obra' },
  { code: 'combustible_energia', label: 'Combustible y energía' },
  { code: 'transporte', label: 'Transporte' },
  { code: 'mantenimiento', label: 'Mantenimiento' },
  { code: 'otros', label: 'Otros' },
];

export function expenseCategoryLabel(code: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.code === code)?.label ?? code;
}

export function isExpenseCategory(code: unknown): code is ExpenseCategory {
  return typeof code === 'string' && EXPENSE_CATEGORIES.some((c) => c.code === code);
}

export const RULES_LABEL = 'Sugerencia por reglas';

interface Keyword {
  /** Forma normalizada (minúsculas, sin tildes). Puede tener varias palabras. */
  term: string;
  /** Palabra con doble sentido (p. ej., «abono» = fertilizante o pago parcial). */
  ambiguous?: boolean;
}

const k = (...terms: string[]): Keyword[] => terms.map((term) => ({ term }));

/** Diccionario visible. Se amplía con usuarios; los plurales simples (s/es) se reconocen solos. */
export const CATEGORY_KEYWORDS: Readonly<Record<Exclude<ExpenseCategory, 'otros'>, readonly Keyword[]>> = {
  semillas_plantas: [
    ...k('semilla', 'almacigo', 'almaciguera', 'plantula', 'plantin', 'planta', 'esqueje', 'bulbo', 'papa semilla', 'dientes de ajo', 'speedling', 'vivero'),
  ],
  fertilizantes: [
    ...k('fertilizante', 'guano', 'urea', 'salitre', 'nitrato', 'superfosfato', 'fosfato', 'sulfato de potasio', 'npk', 'compost', 'humus', 'foliar', 'cal agricola', 'mezcla hortalicera', 'bioestimulante'),
    { term: 'abono', ambiguous: true },
  ],
  otros_insumos: [
    ...k('pesticida', 'plaguicida', 'fungicida', 'insecticida', 'herbicida', 'matamaleza', 'glifosato', 'agroquimico', 'azufre', 'oxicloruro', 'cinta de riego', 'manguera', 'gotero', 'mulch', 'plastico', 'malla raschel', 'envase', 'caja', 'bolsa', 'trampa', 'herramienta', 'pala', 'azadon'),
  ],
  mano_obra: [
    ...k('jornal', 'jornalero', 'temporero', 'temporera', 'mano de obra', 'trabajador', 'trabajadora', 'cosechero', 'cosechera', 'peon', 'ayudante', 'cuadrilla', 'sueldo', 'dia de trabajo', 'al trato', 'pago al maestro'),
  ],
  combustible_energia: [
    ...k('bencina', 'petroleo', 'diesel', 'parafina', 'kerosene', 'combustible', 'gas', 'balon de gas', 'luz', 'cuenta de luz', 'electricidad', 'energia'),
  ],
  transporte: [
    ...k('flete', 'transporte', 'camion', 'acarreo', 'traslado', 'despacho', 'peaje', 'tag', 'pasaje', 'viaje a la vega', 'colectivo'),
  ],
  mantenimiento: [
    ...k('reparacion', 'arreglo', 'mantencion', 'mantenimiento', 'repuesto', 'cambio de aceite', 'neumatico', 'soldadura', 'mecanico', 'bomba de agua', 'motobomba'),
  ],
};

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9$.,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termRegex(term: string): RegExp {
  const parts = term.split(' ').map(escapeRe);
  // plural simple en la última palabra: s / es
  const last = parts.pop() ?? '';
  return new RegExp(`(^|[^a-z0-9])${[...parts, `${last}(?:s|es)?`].join('\\s+')}(?=$|[^a-z0-9])`);
}

const COMPILED: Array<{ category: Exclude<ExpenseCategory, 'otros'>; term: string; ambiguous: boolean; re: RegExp }> = Object.entries(
  CATEGORY_KEYWORDS,
).flatMap(([category, kws]) =>
  kws.map((kw) => ({ category: category as Exclude<ExpenseCategory, 'otros'>, term: kw.term, ambiguous: Boolean(kw.ambiguous), re: termRegex(kw.term) })),
);

export interface CategorySuggestion {
  kind: 'rules';
  label: typeof RULES_LABEL;
  category: ExpenseCategory | null;
  confidence: 'high' | 'low' | 'none';
  matched: string[];
  /** Otras categorías posibles cuando hay empate o ambigüedad. */
  alternatives: ExpenseCategory[];
  needsReview: true;
  message: string;
}

/** Sugiere categoría de gasto por diccionario. Siempre requiere revisión del usuario. */
export function suggestExpenseCategory(description: string): CategorySuggestion {
  const text = normalizeText(description ?? '');
  const scores = new Map<ExpenseCategory, { score: number; terms: string[]; ambiguous: boolean }>();
  for (const c of COMPILED) {
    if (!c.re.test(text)) continue;
    const cur = scores.get(c.category) ?? { score: 0, terms: [], ambiguous: false };
    // Términos de varias palabras pesan más (más específicos).
    cur.score += c.term.includes(' ') ? 2 : 1;
    cur.terms.push(c.term);
    cur.ambiguous = cur.ambiguous || c.ambiguous;
    scores.set(c.category, cur);
  }
  if (scores.size === 0) {
    return {
      kind: 'rules',
      label: RULES_LABEL,
      category: null,
      confidence: 'none',
      matched: [],
      alternatives: [],
      needsReview: true,
      message: 'No reconocí la categoría. Elígela de la lista (puedes usar «Otros»).',
    };
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1].score - a[1].score);
  const [bestCat, best] = ranked[0]!;
  const tied = ranked.filter(([, v]) => v.score === best.score).map(([c]) => c);
  if (tied.length > 1) {
    return {
      kind: 'rules',
      label: RULES_LABEL,
      category: null,
      confidence: 'low',
      matched: ranked.flatMap(([, v]) => v.terms),
      alternatives: tied,
      needsReview: true,
      message: `La descripción calza con varias categorías (${tied.map(expenseCategoryLabel).join(', ')}). Elige una.`,
    };
  }
  const onlyAmbiguous = best.ambiguous && best.terms.length === 1;
  return {
    kind: 'rules',
    label: RULES_LABEL,
    category: bestCat,
    confidence: onlyAmbiguous || ranked.length > 1 ? 'low' : 'high',
    matched: best.terms,
    alternatives: ranked.slice(1).map(([c]) => c),
    needsReview: true,
    message: onlyAmbiguous
      ? `Sugerencia: ${expenseCategoryLabel(bestCat)}. «abono» también puede ser un pago parcial; revisa.`
      : `Sugerencia: ${expenseCategoryLabel(bestCat)}. Revisa antes de guardar.`,
  };
}

export interface QuickEntryDraft {
  kind: 'expense' | 'sale' | 'unknown';
  amount_clp: number | null;
  category: ExpenseCategory | null;
  description: string;
  source: 'rules';
  label: typeof RULES_LABEL;
  /** Siempre true: un borrador por reglas nunca se confirma solo (CA23). */
  needsReview: true;
  issues: string[];
  categorySuggestion: CategorySuggestion | null;
}

const EXPENSE_VERBS = /(^|\s)(gaste|gastamos|gasto|gastos|pague|pagamos|compre|compramos|compra de|me costo|costo)(?=\s|$)/;
const SALE_VERBS = /(^|\s)(vendi|vendimos|venta|ventas|vendido|le vendi)(?=\s|$)/;

const UNIT_WORDS =
  '(?:kg|kilo|kilos|kilogramos?|sacos?|cajon|cajones|cajas?|mallas?|atados?|bandejas?|docenas?|unidades|unidad|litros?|lt|lts|l|metros?|mts|m|dias?|jornales?|horas?|plantas?|bolsas?)';

// Número (con miles con punto o coma decimal) + multiplicador opcional, o precedido de $.
const AMOUNT_RE = new RegExp(
  `(\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,(\\d{1,4}))?\\s*(millones|millon|palos?|mil|lucas?|k|pesos?)?(?=$|[^a-z0-9])(\\s*${UNIT_WORDS}(?=$|[^a-z0-9]))?`,
  'g',
);

/**
 * Interpreta frases como «gasté 35 mil en fertilizante» y devuelve un BORRADOR.
 * - Montos: «35 mil», «35.000», «$35000», «35 lucas», «1,5 millones». Un número seguido de una
 *   unidad («2 sacos», «3 jornales») es cantidad, no monto.
 * - Un número pequeño sin marca de moneda («35») es ambiguo (¿35 pesos o 35 mil?): no se asume.
 * - Más de un monto posible: no se elige ninguno.
 */
export function parseQuickEntry(text: string): QuickEntryDraft {
  const original = (text ?? '').trim();
  const norm = normalizeText(original);
  const issues: string[] = [];

  const isExpense = EXPENSE_VERBS.test(norm);
  const isSale = SALE_VERBS.test(norm);
  let kind: QuickEntryDraft['kind'] = 'unknown';
  if (isExpense && !isSale) kind = 'expense';
  else if (isSale && !isExpense) kind = 'sale';
  else issues.push(isExpense && isSale ? 'El texto menciona gasto y venta a la vez. Indica cuál registrar.' : 'No sé si es un gasto o una venta. Elige el tipo.');

  const candidates: number[] = [];
  const ambiguousNumbers: string[] = [];
  for (const m of norm.matchAll(AMOUNT_RE)) {
    const [, dollar, intPart, frac, mult, unitAfter] = m;
    if (unitAfter && !dollar && !mult) continue; // cantidad física, no dinero
    const hasMarker = Boolean(dollar) || Boolean(mult);
    const hasThousandsSep = (intPart ?? '').includes('.');
    const textAmount = `${intPart ?? ''}${frac ? ',' + frac : ''}${mult ? ' ' + mult : ''}`;
    const parsed = parseCLPInput(textAmount);
    if (!parsed.ok) {
      if (hasMarker) ambiguousNumbers.push(m[0].trim());
      continue;
    }
    if (!hasMarker && !hasThousandsSep && parsed.value < 1000) {
      ambiguousNumbers.push(m[0].trim());
      continue;
    }
    candidates.push(parsed.value);
  }
  const distinct = [...new Set(candidates)];
  let amount: number | null = null;
  if (distinct.length === 1) amount = distinct[0]!;
  else if (distinct.length > 1) issues.push('Encontré más de un monto posible. Escribe el monto en el formulario.');
  else if (ambiguousNumbers.length > 0) issues.push(`No está claro el monto («${ambiguousNumbers[0]}»): ¿pesos o miles de pesos? Escríbelo completo, por ejemplo 35.000.`);
  else issues.push('No encontré un monto. Escríbelo en el formulario.');

  let categorySuggestion: CategorySuggestion | null = null;
  let category: ExpenseCategory | null = null;
  if (kind !== 'sale') {
    categorySuggestion = suggestExpenseCategory(original);
    category = categorySuggestion.category;
    if (kind === 'expense' && category === null) issues.push(categorySuggestion.message);
  }

  return {
    kind,
    amount_clp: amount,
    category,
    description: original,
    source: 'rules',
    label: RULES_LABEL,
    needsReview: true,
    issues,
    categorySuggestion,
  };
}
