// Activity: who changed what on the trip, newest first. As web/app.js vActivity.
import { FlatList, View } from 'react-native';
import { Text } from '../../../components/Text';
import { SheetBar } from '../../../components/Form';
import { Avatar } from '../../../components/ui';
import { ago } from '../../../core/trip';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Activity() {
  const id = useTripId(), c = useColors(), { E, members } = useTrip(id);
  const items = E.log.slice().sort((a: any, b: any) => b.at - a.at).slice(0, 300);
  const person = (n: string) => members.find(m => m.name === n) || { name: n || '?', email: n };
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Activity" />
      <FlatList data={items} keyExtractor={x => x.id} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 50 }}
        ListEmptyComponent={<Text style={[type.sub, { color: c.ink3, paddingTop: 10 }]}>Changes anyone makes to the trip show up here.</Text>}
        renderItem={({ item: x }) => (
          <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: 0.5, borderColor: c.line }}>
            <Avatar m={person(x.by)} size={30} />
            <View style={{ flex: 1 }}>
              <Text style={[type.sub, { color: c.ink }]}><Text style={{ fontWeight: '700' }}>{x.by || 'Someone'}</Text> {x.action} {x.detail || ''}</Text>
              <Text style={[type.foot, { color: c.ink3 }]}>{ago(x.at)}</Text>
            </View>
          </View>)} />
    </View>
  );
}
