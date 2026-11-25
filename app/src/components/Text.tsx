// TripBook's type, as on the website: Figtree for text and Bricolage Grotesque for big headings. Text and TextInput
// pick the font file from the style's weight and size (iOS needs one file per weight), so screens keep writing
// fontWeight and fontSize as usual. Monospace (confirmation codes) and other explicit families are left alone.
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

export const FONTS = {
  'Figtree-Regular': require('../../assets/fonts/Figtree-Regular.ttf'),
  'Figtree-Medium': require('../../assets/fonts/Figtree-Medium.ttf'),
  'Figtree-SemiBold': require('../../assets/fonts/Figtree-SemiBold.ttf'),
  'Figtree-Bold': require('../../assets/fonts/Figtree-Bold.ttf'),
  'Figtree-ExtraBold': require('../../assets/fonts/Figtree-ExtraBold.ttf'),
  'Bricolage-Bold': require('../../assets/fonts/Bricolage-Bold.ttf'),
  'Bricolage-ExtraBold': require('../../assets/fonts/Bricolage-ExtraBold.ttf'),
};

/** The font for a style, or null to inherit (a nested Text that sets neither weight nor size). */
export function fontFor(style: any, input = false) {
  const s = StyleSheet.flatten(style) || {};
  if (s.fontFamily) return null;
  if (s.fontWeight == null && s.fontSize == null && !input) return null;
  const w = s.fontWeight === 'bold' ? 700 : +(s.fontWeight ?? 400) || 400, size = s.fontSize ?? 16;
  const fontFamily = w >= 700 && size >= 20
    ? (w >= 800 ? 'Bricolage-ExtraBold' : 'Bricolage-Bold')
    : `Figtree-${w >= 800 ? 'ExtraBold' : w >= 700 ? 'Bold' : w >= 600 ? 'SemiBold' : w >= 500 ? 'Medium' : 'Regular'}`;
  return { fontFamily, fontWeight: 'normal' as const };
}

export function Text(p: TextProps & { ref?: any }) {
  return <RNText {...p} style={[p.style, fontFor(p.style)]} />;
}
export function TextInput(p: TextInputProps & { ref?: any }) {
  return <RNTextInput {...p} style={[p.style, fontFor(p.style, true)]} />;
}
