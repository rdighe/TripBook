// A trip: its tabs, plus the full-screen map, place search and its sheets (bookings, stops, places, expenses,
// tripmates, activity, files, cover, details) on top.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { buildReminders } from '../../../core/trip';
import { scheduleReminders } from '../../../lib/native';
import { kv } from '../../../lib/storage';
import { useColors } from '../../../lib/theme';
import { TripId, useTrip } from '../../../lib/useTrip';

export default function TripLayout() {
  const c = useColors(), { id } = useLocalSearchParams<{ id: string }>();
  const { T, E, version } = useTrip(id);
  useEffect(() => { kv.set('tb:hasTrip', true); }, []);
  // Reminders before this trip's flights, transfers and check-ins, rescheduled as the plan changes.
  useEffect(() => { if (!T) return; const t = setTimeout(() => scheduleReminders(buildReminders(T, E, id)).catch(() => {}), 1500); return () => clearTimeout(t); }, [T, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <TripId.Provider value={id}>
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.ground } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="map" options={{ presentation: 'fullScreenModal', animation: 'fade_from_bottom' }} />
      <Stack.Screen name="add" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true }} />
      {['res', 'add-res', 'stop', 'place', 'expense', 'people', 'activity', 'files', 'cover', 'details'].map(n => <Stack.Screen key={n} name={n} options={{ presentation: 'pageSheet' }} />)}
    </Stack>
    </TripId.Provider>
  );
}
