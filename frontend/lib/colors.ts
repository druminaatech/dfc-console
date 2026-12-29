export const COLORS = {
  // Primary accent — calm indigo
  primary:          'var(--accent)',
  primaryLight:     'var(--accent-light)',
  primaryDark:      'var(--accent-dark)',
  primaryHover:     'var(--accent-hover)',
  primaryFill:      'var(--accent-fill)',
  primaryFillHover: 'var(--accent-fill-hover)',
  secondary:        'var(--accent2)',

  // Status
  success:          'var(--success)',
  warning:          'var(--warning)',
  error:            'var(--error)',
  info:             'var(--info)',

  // Text
  dark:             'var(--text-primary)',
  gray:             'var(--text-secondary)',
  muted:            'var(--text-muted)',
  white:            '#FFFFFF',

  // Backgrounds
  bgPrimary:        'var(--bg)',
  bgSecondary:      'var(--hover)',
  bgCard:           'var(--card)',
  sidebarBg:        'var(--sidebar-bg)',
  sidebarHover:     'var(--sidebar-hover)',
  sidebarActive:    'var(--sidebar-active)',

  // Borders
  borderPrimary:    'var(--border)',
  borderLight:      'var(--border-light)',

  // Tints
  primaryAlpha12:   'var(--accent-tint)',
  primaryAlpha16:   'var(--accent-tint-md)',
  primaryAlpha18:   'var(--accent-tint-md)',
  primaryAlpha25:   'var(--accent-tint-md)',
  secondaryAlpha12: 'rgba(16,185,129,0.12)',

  // Extended palette (legacy compat)
  orange:           'var(--warning)',
  orangeLight:      'var(--warning)',
  orangeTint:       'rgba(245,158,11,0.12)',
  orangeTintLight:  'rgba(245,158,11,0.06)',
  orangeShadow:     'rgba(245,158,11,0.25)',
  green:            'var(--success)',
  teal:             '#0EA5E9',
  purple:           '#8B5CF6',
  lightGray:        'var(--border)',
  darkSecondary:    'var(--text-secondary)',
  rejected:         'var(--error)',

  // Shadows
  shadowPrimary:    'var(--shadow-lg)',
  shadowSecondary:  'var(--shadow-sidebar)',
  shadowCard:       'var(--shadow-md)',

  // Chart
  chart: {
    personal:  '#4F46E5',
    business:  '#0EA5E9',
    home:      '#10B981',
    auto:      '#F59E0B',
  },
} as const
