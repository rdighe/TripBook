// A web-backed sheet (a booking, a stop, a saved place, adding to the trip) until each is rebuilt natively.
// Opened as /trip/<id>/sheet?view=<tab>&open=<kind>&a=…&b=…; the page opens that sheet once it loads.
import { useTripId } from '../../../lib/useTrip';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { TripWeb } from '../../../components/TripWeb';
import { useColors } from '../../../lib/theme';

export default function Sheet() {
  const c = useColors();
  const id = useTripId(), { view = 'overview', open, a, b } = useLocalSearchParams<{ view?: string; open?: string; a?: string; b?: string }>();
  const args = open ? ([open, a, b].filter(x => x !== undefined) as [string, ...string[]]) : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Text style={{ color: c.blue, fontSize: 17, fontWeight: '600' }}>Done</Text></Pressable>
      </View>
      <TripWeb id={id} view={view} open={args} />
    </View>
  );
}
