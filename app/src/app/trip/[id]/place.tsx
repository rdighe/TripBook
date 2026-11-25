// A saved place (Places to visit): photo, note, add it to a day, directions, remove. As web/app.js placeSheet.
import { router, useLocalSearchParams } from 'expo-router';
import { ActionSheetIOS, Alert, Linking, ScrollView, View } from 'react-native';
import { Text } from '../../../components/Text';
import { Group, MenuItem, SheetBar } from '../../../components/Form';
import * as core from '../../../core/trip';
import { usePhoto } from '../../../lib/places';
import { PhotoPicker } from '../../../components/PhotoPicker';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Place() {
  const id = useTripId(), { pid } = useLocalSearchParams<{ pid: string }>(), c = useColors();
  const t = useTrip(id), { T, E, me, canEdit } = t;
  const p = E.places.find((x: any) => x.id === pid);
  const ph = usePhoto(p?.name || null, p && p.lat != null ? p : null);
  if (!T || !p) return <View style={{ flex: 1, backgroundColor: c.ground }}><SheetBar title="Saved place" /><Text style={{ color: c.ink3, padding: 22 }}>This place was removed.</Text></View>;

  const toDay = () => {
    const opts = [...T.days.map((d: any) => core.fmtShort(d.date)), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: `Add ${p.name} to…`, options: opts, cancelButtonIndex: opts.length - 1 }, i => {
      if (i >= T.days.length) return; t.edit(E => core.placeToDay(T, E, me, p, i)); router.back();
    });
  };
  const remove = () => Alert.alert(`Remove ${p.name}?`, 'From Places to visit, for everyone.', [{ text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => { t.edit(E => core.deletePlace(E, me, p)); router.back(); } }]);

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Saved place" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }}>
        <PhotoPicker name={p.name} near={p.lat != null ? p : null} canEdit={canEdit} onPick={(k, pick) => t.edit(E => core.setPhotoPick(E, me, k, p.name, pick))} />
        <Text style={[type.l, { color: c.ink, marginHorizontal: 4 }]} selectable>{p.name}</Text>
        <Text style={[type.sub, { color: c.ink2, margin: 4, marginBottom: 12 }]}>{ph?.desc ? core.cap(ph.desc) : p.addr || ''}</Text>
        {p.note ? <Text style={[type.body, { color: c.ink, marginHorizontal: 4, marginBottom: 16 }]} selectable>{p.note}</Text> : null}
        <Group>
          {canEdit ? <MenuItem icon="calendar.badge.plus" label="Add to a day" tint={c.blue} onPress={toDay} /> : null}
          {p.lat != null ? <MenuItem icon="arrow.triangle.turn.up.right.diamond.fill" label="Directions" onPress={() => Linking.openURL(core.mapsDir(p))} /> : null}
          <MenuItem icon="magnifyingglass" label="Look up on Google Maps" last={!canEdit} onPress={() => Linking.openURL(core.mapsSearch(p.lat != null ? p : null, p.name + (p.addr ? ', ' + p.addr : '')))} />
          {canEdit ? <MenuItem icon="trash" label="Remove" danger last onPress={remove} /> : null}
        </Group>
        {p.by ? <Text style={[type.foot, { color: c.ink3, marginHorizontal: 4 }]}>Saved by {p.by} · {core.ago(p.at)}</Text> : null}
      </ScrollView>
    </View>
  );
}
