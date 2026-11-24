// Opening a trip's sheets, and the "Add to the trip" menu (the black + button).
import { router } from 'expo-router';
import { ActionSheetIOS, Alert } from 'react-native';
import { attachFile } from '../components/Files';
import * as core from '../core/trip';
import { tripStore } from './useTrip';

const go = (id: string, screen: string, params: Record<string, string | number | undefined> = {}) =>
  router.push({ pathname: `/trip/[id]/${screen}` as any, params: { id, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])) } });

export const openRes = (id: string, rid: string) => go(id, 'res', { rid });
export const addRes = (id: string, kind = 'flight', from?: 'import' | 'flightview') => go(id, 'add-res', { kind, from });
export const openStop = (id: string, day: number, key: string) => go(id, 'stop', { day, key });
export const openPlace = (id: string, pid: string) => go(id, 'place', { pid });
export const openExpense = (id: string, eid?: string) => go(id, 'expense', { eid });
export const openCover = (id: string) => go(id, 'cover');
export const openPeople = (id: string) => go(id, 'people');
export const openActivity = (id: string) => go(id, 'activity');
export const openFiles = (id: string) => go(id, 'files');
export const openDetails = (id: string) => go(id, 'details');
export const addPlace = (id: string, to: 'day' | 'places', day?: number) => go(id, 'add', { to, day });

/** A note on a day: the first line is its title. */
export function addNote(id: string, di: number) {
  const s = tripStore(id), T = s.raw && core.prepareTrip(s.raw.trip); if (!T) return;
  Alert.prompt('Add a note', `To ${core.fmtShort(T.days[di].date)}. The first line is the title.`, v => {
    const text = (v || '').trim(); if (!text) return;
    const [h, ...rest] = text.split('\n'); s.edit(E => core.addStop(T, E, s.me, di, { name: h.slice(0, 80) }, { type: 'note', note: rest.join(' ') }));
  });
}
export function addTodo(id: string) {
  const s = tripStore(id);
  Alert.prompt('Add a to-do', undefined, v => { const t = (v || '').trim(); if (t) s.edit(E => core.addTodo(E, s.me, t, 'todo')); });
}

/** The + button: what can be added, as the website's add menu. `day` is the day in view (0 if none). */
export function addMenu(id: string, day = 0) {
  const opts: [string, () => void][] = [
    ['Place', () => addPlace(id, 'day', day)],
    ['Reservation', () => addRes(id)],
    ['Import a confirmation', () => addRes(id, 'other', 'import')],
    ['Expense', () => openExpense(id)],
    ['Note', () => addNote(id, day)],
    ['File', () => attachFile(id, '')],
    ['To-do', () => addTodo(id)],
  ];
  ActionSheetIOS.showActionSheetWithOptions({ title: 'Add to trip', options: [...opts.map(o => o[0]), 'Cancel'], cancelButtonIndex: opts.length }, i => opts[i]?.[1]());
}
