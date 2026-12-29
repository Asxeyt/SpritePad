/** Renkler theme.css'te; buradaki arka plan, pencere ilk açılırken görünen renktir. */
export const THEMES = {
  dark: { scheme: 'dark', background: '#161719' },
  light: { scheme: 'light', background: '#d2d4d7' },
  purple: { scheme: 'dark', background: '#18151f' },
  red: { scheme: 'dark', background: '#1e1414' },
  orange: { scheme: 'dark', background: '#1c1611' },
  pink: { scheme: 'dark', background: '#1d1418' },
  green: { scheme: 'dark', background: '#131914' },
} as const

export type Theme = keyof typeof THEMES
export const THEME_IDS = Object.keys(THEMES) as Theme[]
