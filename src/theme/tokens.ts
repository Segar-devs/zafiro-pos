/**
 * Sistema visual de Zafiro POS.
 *
 * Dirección: minimalista, profesional, moderno y sutilmente futurista.
 * Neutros fríos dominan; un solo acento azul zafiro. Sin sombras pesadas ni decoración.
 * POS: total ≥ 32 px y objetivos táctiles ≥ 48 dp.
 */

export const lightColors = {
  bg: '#F4F7FC',
  surface: '#FFFFFF',
  surface2: '#EAF0F9',
  surface3: '#DDE6F3',

  border: '#D6E0EE',
  borderStrong: '#B9C8DD',

  ink: '#0F172A',
  ink2: '#475569',
  ink3: '#94A3B8',

  accent: '#0F52BA',
  accent2: '#1E63D6',
  onAccent: '#FFFFFF',
  accentSoft: '#DBEAFE',
  onAccentSoft: '#172554',

  success: '#15803D',
  successSoft: '#DCFCE7',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  danger: '#B91C1C',
  dangerSoft: '#FEE2E2',
  info: '#0369A1',
  infoSoft: '#E0F2FE',
} as const;

export type Palette = { [K in keyof typeof lightColors]: string };

export const darkColors: Palette = {
  bg: '#0B1220',
  surface: '#111A2B',
  surface2: '#1A2438',
  surface3: '#243149',

  border: '#2A3852',
  borderStrong: '#3B4C6B',

  ink: '#F1F5F9',
  ink2: '#CBD5E1',
  ink3: '#7C8BA3',

  accent: '#3B82F6',
  accent2: '#60A5FA',
  onAccent: '#FFFFFF',
  accentSoft: '#172554',
  onAccentSoft: '#DBEAFE',

  success: '#4ADE80',
  successSoft: '#14351F',
  warning: '#FBBF24',
  warningSoft: '#3A2A0A',
  danger: '#F87171',
  dangerSoft: '#3B1414',
  info: '#38BDF8',
  infoSoft: '#0B2A3A',
};

/** Paleta clara por compatibilidad; la app usa el tema dinámico. */
export const colors = lightColors;

export type ThemeMode = 'light' | 'dark' | 'system';

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  huge: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700' as const, letterSpacing: -0.6 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const, letterSpacing: -0.3 },
  subtitle: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' as const },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  total: {
    fontSize: 36,
    lineHeight: 40,
    fontWeight: '700' as const,
    letterSpacing: -1,
    fontVariant: ['tabular-nums' as const],
  },
  mono: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'monospace',
    fontVariant: ['tabular-nums' as const],
  },
} as const;

export const motion = { fast: 120, base: 180, slow: 240 } as const;

export const layout = {
  screenPadding: 16,
  maxWidth: 720,
  touch: 48,
} as const;

export const shadow = {
  card: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  raised: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
} as const;

export type Theme = {
  colors: Palette;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  motion: typeof motion;
  layout: typeof layout;
  shadow: typeof shadow;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
};
