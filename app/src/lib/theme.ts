// TripBook's palette (web/styles.css), as native colours. Light and dark follow the system.
import { Appearance, useColorScheme } from 'react-native';
import { kv } from './storage';

/** Light, dark, or the phone's setting, chosen in the account menu or a trip's menu and kept on this phone. It switches the
 *  whole app (maps, sheets and the status bar too), so useColorScheme below follows it. */
export type ThemePref = 'system' | 'light' | 'dark';
export const THEME_LABEL: Record<ThemePref, string> = { system: 'Match the phone', light: 'Light', dark: 'Dark' };
export const getThemePref = () => kv.get<ThemePref>('tb:theme', 'system');
export function setThemePref(p: ThemePref) { kv.set('tb:theme', p); Appearance.setColorScheme(p === 'system' ? 'unspecified' : p); }
export function applyThemePref() { const p = getThemePref(); if (p !== 'system') Appearance.setColorScheme(p); }

const light = {
  ground: '#f3f4f6', paper: '#ffffff', paper2: '#f7f8fa', pill: '#f0f1f4', pill2: '#e6e8ec',
  ink: '#17181a', ink2: '#5d6168', ink3: '#8b9098', line: '#e7e9ed', dash: '#c8ccd3',
  coral: '#f2543d', coralSoft: '#feece9', blue: '#3b5bdb', blueSoft: '#eef1fd', purple: '#6741d9', purpleSoft: '#efeafd',
  green: '#1e7c4c', amber: '#b25e09', red: '#c92a2a', black: '#17181a', onBlack: '#ffffff', scrim: 'rgba(17,24,39,.4)',
};
const dark: typeof light = {
  ground: '#0e0f11', paper: '#1a1b1e', paper2: '#212226', pill: '#26282c', pill2: '#303237',
  ink: '#f3f4f6', ink2: '#b4b8bf', ink3: '#868b93', line: '#2c2e33', dash: '#4a4d54',
  coral: '#ff6b55', coralSoft: '#3a1e1a', blue: '#7d95ff', blueSoft: '#1f2540', purple: '#a58cff', purpleSoft: '#2a2245',
  green: '#5cc98f', amber: '#f0a347', red: '#ff6b6b', black: '#f3f4f6', onBlack: '#111214', scrim: 'rgba(0,0,0,.6)',
};
export type Colors = typeof light;
export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);
export const useDark = () => useColorScheme() === 'dark';

/** Type scale: iOS sizes, heavier display weights for headings (the web uses Bricolage Grotesque; the app uses SF). */
export const type = {
  xl: { fontSize: 28, lineHeight: 32, fontWeight: '800' as const, letterSpacing: -0.6 },
  l: { fontSize: 22, lineHeight: 26, fontWeight: '800' as const, letterSpacing: -0.4 },
  m: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const },
  s: { fontSize: 16, lineHeight: 21, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 22 },
  sub: { fontSize: 15, lineHeight: 20 },
  foot: { fontSize: 13, lineHeight: 17 },
  caps: { fontSize: 11.5, lineHeight: 14, fontWeight: '700' as const, letterSpacing: 0.6, textTransform: 'uppercase' as const },
};
