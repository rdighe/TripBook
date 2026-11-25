// Opening a trip's sheets, and the "Add to the trip" menu (the black + button).
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { showMenu } from '../components/Menu';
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

/** The + button: everything that can be added to a trip. `day` is the day in view on the Itinerary (a place goes there by
 *  default); from the Overview a place goes to Places to visit. */
export function addMenu(id: string, day?: number) {
  showMenu({ title: 'Add to trip', items: [
    { label: 'Place', sub: day != null ? 'To this day, or to Places to visit' : 'To Places to visit, or to a day', icon: 'mappin.and.ellipse', color: '#f2543d', onPress: () => addPlace(id, day != null ? 'day' : 'places', day) },
    { label: 'Reservation', sub: 'A restaurant, tour, show or activity', icon: 'ticket.fill', color: '#e8590c', onPress: () => addRes(id, 'activity') },
    { label: 'Stay', sub: 'A hotel, lodge or rental', icon: 'bed.double.fill', color: '#6741d9', onPress: () => addRes(id, 'lodging') },
    { label: 'Flight', sub: 'By hand, from a confirmation, or from FlightView', icon: 'airplane', color: '#3b5bdb', onPress: () => addRes(id, 'flight') },
    { label: 'Expense', sub: 'What it cost and who paid', icon: 'creditcard.fill', color: '#2b8a3e', onPress: () => openExpense(id) },
    { label: 'File', sub: 'A boarding pass, voucher or screenshot', icon: 'paperclip', color: '#0b7285', onPress: () => attachFile(id, '') },
    { label: 'To-do', sub: 'Something to sort out before you go', icon: 'checklist', color: '#b25e09', onPress: () => addTodo(id) },
  ] });
}
