// The trip's tabs, as a native iOS tab bar (Liquid Glass on iOS 26).
import { NativeTabs } from 'expo-router/native-tabs';
import { useColors } from '../../../../lib/theme';

export default function Tabs() {
  const c = useColors();
  return (
    <NativeTabs tintColor={c.coral} minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="index"><NativeTabs.Trigger.Label>Overview</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf={{ default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' }} /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="itinerary"><NativeTabs.Trigger.Label>Itinerary</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf={{ default: 'calendar', selected: 'calendar' }} /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="explore"><NativeTabs.Trigger.Label>Explore</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf={{ default: 'safari', selected: 'safari.fill' }} /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="budget"><NativeTabs.Trigger.Label>Budget</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf={{ default: 'creditcard', selected: 'creditcard.fill' }} /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="more"><NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf={{ default: 'ellipsis.circle', selected: 'ellipsis.circle.fill' }} /></NativeTabs.Trigger>
    </NativeTabs>
  );
}
