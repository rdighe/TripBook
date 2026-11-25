// Files: every ticket and file on the trip, and adding one (from Files or Photos).
import { RefreshControl, ScrollView, View } from 'react-native';
import { Text } from '../../../components/Text';
import { useState } from 'react';
import { FileItems } from '../../../components/Files';
import { Group, SheetBar } from '../../../components/Form';
import { type, useColors } from '../../../lib/theme';
import { useFiles } from '../../../lib/useFiles';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Files() {
  const id = useTripId(), c = useColors(), { T, canEdit } = useTrip(id), { files, reload } = useFiles(id);
  const [refreshing, setRefreshing] = useState(false);
  if (!T) return null;
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Files" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await reload(); setRefreshing(false); }} />}>
        <Group foot="Boarding passes, vouchers and screenshots are shared with your tripmates and kept on this phone once opened.">
          <FileItems tripId={id} docs={T.docs} files={files} canEdit={canEdit} attachTo="" last />
          {!canEdit && !files.length && !T.docs.length ? <Text style={[type.sub, { color: c.ink3, padding: 16 }]}>No files yet.</Text> : null}
        </Group>
      </ScrollView>
    </View>
  );
}
