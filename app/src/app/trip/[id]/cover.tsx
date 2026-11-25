// Cover photo: photos of places on the trip, from Wikipedia; tap one to use it. As web/app.js coverSheet.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../components/Text';
import { SheetBar } from '../../../components/Form';
import { Photo, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { usePhoto } from '../../../lib/places';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Cover() {
  const id = useTripId(), c = useColors(), { width } = useWindowDimensions();
  const t = useTrip(id), { T, E, me } = t, [busy, setBusy] = useState(false);
  const cands = useMemo(() => (T ? core.coverCandidates(T, E) : []), [T]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;
  const w = (width - 16 * 2 - 10) / 2;
  const use = async (ph: { src: string; title: string }) => {
    tap(); setBusy(true);
    try {
      await t.store.patch({ cover: { url: core.bigger(ph.src, 1280), credit: ph.title, page: (ph as any).page || core.wikiPage(ph.title) } });
      t.edit(E => core.logAct(E, me, 'changed the cover photo', ph.title));
      router.back();
    } catch (e: any) { Alert.alert(e.message); setBusy(false); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Cover photo" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }}>
        <Text style={[type.sub, { color: c.ink2, marginBottom: 14 }]}>Photos of places on this trip, from Wikipedia.</Text>
        {busy ? <ActivityIndicator style={{ marginVertical: 20 }} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {cands.map((x: any) => <Candidate key={x.name} name={x.name} near={x.near} w={w} onPick={use} />)}
        </View>
        {!cands.length ? <Text style={[type.sub, { color: c.ink3 }]}>Add places to the trip to choose a cover photo.</Text> : null}
      </ScrollView>
    </View>
  );
}
function Candidate({ name, near, w, onPick }: { name: string; near: any; w: number; onPick: (p: any) => void }) {
  const c = useColors(), p = usePhoto(name, near);
  if (p === null) return null;
  return (
    <Pressable onPress={() => p && onPick(p)} disabled={!p} accessibilityLabel={name} style={{ width: w, height: w * 0.75, borderRadius: 14, overflow: 'hidden', backgroundColor: c.pill }}>
      {p ? <Photo src={p.src} style={{ width: '100%', height: '100%' }} radius={14} /> : null}
    </Pressable>
  );
}
