// Explore: still the web screen inside the app (src/components/TripWeb.tsx) until it is rebuilt natively.
import { useTripId } from '../../../../lib/useTrip';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View } from 'react-native';
import { TripWeb } from '../../../../components/TripWeb';

export default function Explore() {
  const id = useTripId(), insets = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingTop: insets.top }}><TripWeb id={id} view="explore" /></View>;
}
