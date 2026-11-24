// The map needs Apple Maps (iPhone); in a browser preview it says so.
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
export default function TripMap() {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}><Text>The map opens on iPhone.</Text><Pressable onPress={() => router.back()}><Text style={{ color: '#3b5bdb' }}>Close</Text></Pressable></View>;
}
