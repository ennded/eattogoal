// Design tokens, taken from the mockups (E2gSystem, E2gStart) and CLAUDE.md. Plain StyleSheet values only.

export const colors = {
  primary: '#17734B',
  primaryPressed: '#0F5A39',
  primaryTint: '#E4F2EA',
  accent: '#F08A24',
  accentText: '#9A4D0A',
  accentTint: '#FDEBD8',
  page: '#F4F7F3',
  card: '#FFFFFF',
  line: '#D5DED7',
  /** Empty part of progress bars, thin dividers and skeleton blocks. */
  track: '#E6ECE7',
  ink: '#14201A',
  inkSoft: '#55635B',
  muted: '#9AA59F',
  protein: '#3BAF7A',
  proteinText: '#1E6B3A',
  carbs: '#F2C94C',
  fat: '#F2994A',
  success: '#2E9E5B',
  warning: '#E0A100',
  warningTint: '#FBF2CC',
  danger: '#C0392B',
  dangerTint: '#FBE3E0',
  white: '#FFFFFF',
} as const;

/** Pastel tints of the goal cards (E2gStart 02): background and matching ink colour. */
export const goalTints = {
  lose: { bg: '#E3F4E8', ink: '#1E6B3A' },
  gain: { bg: '#FDEBD8', ink: '#9A4D0A' },
  build_muscle: { bg: '#E3EEFB', ink: '#1F5A99' },
  eat_healthy: { bg: '#DDF3F1', ink: '#0F635C' },
  more_protein: { bg: '#EEE7FA', ink: '#5B3A9E' },
  budget: { bg: '#FBF2CC', ink: '#7A5A00' },
  quick_meals: { bg: '#FBE4EE', ink: '#9B2C5E' },
  home_style: { bg: '#FBE3E0', ink: '#9C2F22' },
  locked: { bg: '#ECEFEC', ink: '#55635B' },
} as const;

/** 8 px grid. `xxs` (4) is the half step used for tight gaps. */
export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const radius = {
  input: 12,
  card: 16,
  cardLarge: 20,
  pill: 999,
} as const;

export const sizes = {
  /** Minimum touch target. */
  touch: 44,
  /** Touch target of the tab screens. */
  touchLarge: 48,
  dayCell: 56,
  tabBar: 64,
  button: 52,
  field: 56,
  otpBox: 60,
  screenPadding: spacing.lg,
} as const;

export const fontFamily = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
} as const;

export const fontSize = {
  caption: 12,
  small: 13,
  label: 14,
  body: 15,
  button: 16,
  input: 17,
  screenTitle: 26,
  title: 28,
  otpDigit: 24,
} as const;

export const lineHeight = {
  title: 34,
  body: 22,
  small: 18,
} as const;

/** Ready-made text styles, so screens never repeat font settings. */
export const text = {
  title: { fontFamily: fontFamily.extrabold, fontSize: fontSize.title, lineHeight: lineHeight.title, color: colors.ink },
  body: { fontFamily: fontFamily.regular, fontSize: fontSize.body, lineHeight: lineHeight.body, color: colors.inkSoft },
  label: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink },
  small: { fontFamily: fontFamily.regular, fontSize: fontSize.small, lineHeight: lineHeight.small, color: colors.inkSoft },
  smallBold: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.inkSoft },
  button: { fontFamily: fontFamily.bold, fontSize: fontSize.button },
  input: { fontFamily: fontFamily.semibold, fontSize: fontSize.input, color: colors.ink },
  error: { fontFamily: fontFamily.medium, fontSize: fontSize.small, lineHeight: lineHeight.small, color: colors.danger },
} as const;
