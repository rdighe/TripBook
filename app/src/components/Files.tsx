// Tickets and files: the trip's own tickets (docs) and what tripmates uploaded, opened from the phone's copy when
// there is one; plus "Attach a file" (from Files or Photos), for the whole trip, a booking or a stop.
import { Alert, Pressable, View } from 'react-native';
import { showMenu } from './Menu';
import { useState } from 'react';
import * as core from '../core/trip';
import { openFile, pickFile, uploadTripFile } from '../lib/native';
import { deleteFile, fmtSize, reloadFiles, type TripFile } from '../lib/useFiles';
import { useColors } from '../lib/theme';
import { tripStore } from '../lib/useTrip';
import { MenuItem } from './Form';
import { Icon } from './ui';

/** Where a file comes from: Files (PDFs, saved emails, anything) or Photos (screenshots, boarding passes). null if cancelled. */
export function chooseSource(title: string, sub = 'PDFs, saved emails and other documents'): Promise<'files' | 'photos' | null> {
  return new Promise(ok => showMenu({ title, onCancel: () => ok(null), items: [
    { label: 'Choose a file', sub, icon: 'doc.fill', color: '#3b5bdb', onPress: () => ok('files') },
    { label: 'Choose a photo or screenshot', sub: 'From your photo library', icon: 'photo.on.rectangle', color: '#2b8a3e', onPress: () => ok('photos') },
  ] }));
}

export async function attachFile(tripId: string, res = '', onBusy?: (b: boolean) => void) {
  const from = await chooseSource('Attach a file');
  if (!from) return;
  const f = await pickFile(from).catch(() => null); if (!f) return;
  onBusy?.(true);
  try {
    await uploadTripFile(tripId, f, res);
    const s = tripStore(tripId); s.edit(E => core.logAct(E, s.me, 'attached', f.name));
    await reloadFiles(tripId);
  } catch (e: any) { Alert.alert('Couldn’t attach the file', e.message); }
  onBusy?.(false);
}

export function FileItems({ tripId, docs = [], files, canEdit, attachTo, last }: { tripId: string; docs?: any[]; files: TripFile[]; canEdit: boolean; attachTo?: string; last?: boolean }) {
  const c = useColors(), [busy, setBusy] = useState(false);
  const open = (p: Promise<void>) => p.catch(e => Alert.alert('Couldn’t open that file', e.message || 'Open it once online to keep it on this phone.'));
  const del = (f: TripFile) => Alert.alert(`Delete ${f.name}?`, 'It is removed for everyone on the trip.', [{ text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => deleteFile(tripId, f).catch(e => Alert.alert(e.message)) }]);
  const n = docs.length + files.length + (canEdit && attachTo != null ? 1 : 0);
  let i = 0; const isLast = () => !!last && ++i === n;
  return (
    <View>
      {docs.map(d => <MenuItem key={d.id} icon="ticket" label={d.title} last={isLast()} onPress={() => open(openFile(`/api/trips/${tripId}/docs/${d.id}`, (d.title || d.id).replace(/[^\w .()-]+/g, '') + '.pdf', 'application/pdf'))} />)}
      {files.map(f => <MenuItem key={f.id} icon="paperclip" label={f.name} sub={`${fmtSize(f.size)}${f.by ? ' · ' + f.by : ''} · ${core.ago(f.created)}`} last={isLast()}
        onPress={() => open(openFile(`/api/trips/${tripId}/files/${f.id}`, f.name, f.type))}
        right={canEdit ? <Pressable onPress={() => del(f)} hitSlop={10} accessibilityLabel={`Delete ${f.name}`}><Icon name="trash" size={16} color={c.ink3} /></Pressable> : undefined} />)}
      {canEdit && attachTo != null ? <MenuItem icon={busy ? 'arrow.up.circle' : 'paperclip.circle'} label={busy ? 'Uploading…' : 'Attach a file'} tint={c.blue} last={isLast()} onPress={() => !busy && attachFile(tripId, attachTo, setBusy)} /> : null}
    </View>
  );
}
