/**
 * Regiones de Chile con el mismo texto que usan las fichas (p. ej. «Metropolitana», «O'Higgins»).
 * El filtro del servidor compara texto exacto, por eso se ofrece una lista cerrada.
 */
export const REGIONS = [
  'Arica y Parinacota',
  'Tarapacá',
  'Antofagasta',
  'Atacama',
  'Coquimbo',
  'Valparaíso',
  'Metropolitana',
  "O'Higgins",
  'Maule',
  'Ñuble',
  'Biobío',
  'La Araucanía',
  'Los Ríos',
  'Los Lagos',
  'Aysén',
  'Magallanes',
] as const;
