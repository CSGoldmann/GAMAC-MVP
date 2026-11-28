/** Identidad visual común de HortiNexo (igual que las webs). */
export const colors = {
  primary: '#2F6B3A',
  primaryPressed: '#25562E',
  accent: '#C8553D',
  background: '#FAF8F3',
  surface: '#FFFFFF',
  text: '#1F2A1F',
  textMuted: '#5B665B',
  border: '#E3E0D6',
  success: '#2F6B3A',
  warning: '#B7791F',
  error: '#B42318',
  onPrimary: '#FFFFFF',
  /** Fondos suaves para avisos (texto siempre en color oscuro → alto contraste). */
  successBg: '#E8F1EA',
  warningBg: '#FBF1DE',
  errorBg: '#FBE9E7',
  infoBg: '#EEF0E8',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

/** Tamaño mínimo de objetivo táctil (≥ 48 dp). */
export const TOUCH = 48;

export const font = {
  body: 17,
  small: 15,
  label: 16,
  title: 22,
  h2: 19,
  big: 26,
} as const;

export const radius = 10;
