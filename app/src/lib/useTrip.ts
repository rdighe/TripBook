// One trip on this phone: the shared document (GET /api/trips/:id), this device's merged edits, and live sync with
// tripmates through the server, exactly as the website does it (web/app.js "merge & sync"): every device PUTs its whole
// edits document under its own id, and pulls and merges everyone else's.
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { api } from './api';
import { kv } from './storage';
import { getSession } from './session';
import { mergeEdits, normalizeEdits, prepareTrip, uid } from '../core/trip';
import { setPhotoPicks } from './places';

export type Member = { id: number; name: string; email: string; role: 'owner' | 'editor' | 'viewer'; joined?: number };
export type SyncState = 'off' | 'ok' | 'view' | 'pending' | 'offline' | 'error';
type Raw = { trip: any; role: Member['role']; members: Member[]; me?: { id: number; name: string } };

class TripStore {
  id: string; raw: Raw | null; E: any; device: string; since = 0; version = 0;
  sync: SyncState = 'off'; last = 0; error = ''; who: string[] = [];
  private subs = new Set<() => void>(); private pushT: any = null; private busy = false; private timer: any = null; private users = 0; private appSub: any = null;

  constructor(id: string) {
    this.id = id;
    this.raw = kv.get<Raw | null>(`tb:c:trip:${id}`, null);
    this.E = normalizeEdits(kv.get(`tb:${id}:edits`, {}));
    this.device = kv.get<string | null>(`tb:${id}:device`, null) || (() => { const d = 'n' + uid(); kv.set(`tb:${id}:device`, d); return d; })();
    this.since = kv.get(`tb:${id}:since`, 0);
  }
  subscribe = (f: () => void) => { this.subs.add(f); return () => this.subs.delete(f); };
  private emit() { this.version++; setPhotoPicks(this.E.photoPicks); this.subs.forEach(f => f()); }
  get canEdit() { return this.raw ? this.raw.role !== 'viewer' : false; }
  get me() { const s = getSession(); return this.raw?.me?.name || s?.name || (s?.email || '').split('@')[0] || 'Me'; }

  /** Opened by a screen: load, start syncing; the last screen to close stops it. */
  open() {
    if (this.users++ > 0) return;
    this.load();
    this.timer = setInterval(() => AppState.currentState === 'active' && this.pull(), 15000);
    this.appSub = AppState.addEventListener('change', s => { if (s === 'active') { this.pull(); this.push(); } });
  }
  close() {
    if (--this.users > 0) return;
    clearInterval(this.timer); this.appSub?.remove();
    if (this.pushT) { clearTimeout(this.pushT); this.pushT = null; this.push(); }
  }
  async load() {
    try {
      const r = await api<Raw>(`/api/trips/${this.id}`); if (!r?.trip) throw new Error('This trip can’t be opened'); this.raw = r; kv.set(`tb:c:trip:${this.id}`, this.raw); this.error = '';
    } catch (e: any) { if (!this.raw) this.error = e.message; }
    this.emit();
    if (!this.raw) return;
    await this.pull(); if (this.canEdit) await this.push();
  }
  async pull() {
    if (this.busy || !this.raw) return;
    this.busy = true;
    try {
      const { states } = await api<{ states: { device: string; by: string; data: any; updated: number }[] }>(`/api/trips/${this.id}/state?since=${this.since}`);
      const before = JSON.stringify(this.E), who = new Set<string>();
      for (const st of states) {
        this.since = Math.max(this.since, st.updated);
        if (st.device === this.device) continue;
        try { mergeEdits(this.E, st.data || {}); if (st.by) who.add(st.by); } catch {}
      }
      kv.set(`tb:${this.id}:since`, this.since);
      this.last = Date.now(); this.sync = this.canEdit ? 'ok' : 'view';
      if (JSON.stringify(this.E) !== before) { kv.set(`tb:${this.id}:edits`, this.E); this.who = [...who].filter(x => x !== this.me); this.schedulePush(); }
    } catch { this.sync = 'offline'; }
    this.busy = false; this.emit();
  }
  async push() {
    if (!this.canEdit) return;
    try { await api(`/api/trips/${this.id}/state/${this.device}`, { method: 'PUT', json: { data: this.E } }); this.last = Date.now(); this.sync = 'ok'; }
    catch { this.sync = 'offline'; }
    this.emit();
  }
  private schedulePush() { if (!this.canEdit) return; clearTimeout(this.pushT); this.sync = 'pending'; this.pushT = setTimeout(() => { this.pushT = null; this.push(); }, 1200); }

  /** Change the trip: fn edits E in place (src/core/trip.js helpers); it is saved here and sent to tripmates. */
  edit(fn: (E: any) => void) {
    if (!this.canEdit) return;
    fn(this.E); kv.set(`tb:${this.id}:edits`, this.E); this.schedulePush(); this.emit();
  }
  /** Change the shared trip document itself (title, dates, cover): PATCH /api/trips/:id. */
  async patch(fields: Record<string, unknown>) {
    await api(`/api/trips/${this.id}`, { method: 'PATCH', json: fields });
    if (this.raw) { this.raw = { ...this.raw, trip: { ...this.raw.trip, ...fields } }; kv.set(`tb:c:trip:${this.id}`, this.raw); }
    this.emit();
  }
}

const stores = new Map<string, TripStore>();
/** The open trip's id, provided by src/app/trip/[id]/_layout.tsx to every screen inside it (tabs included: a tab
 *  that isn't showing doesn't always get the route's params). */
export const TripId = createContext<string>('');
export const useTripId = () => useContext(TripId);
export const tripStore = (id: string) => { let s = stores.get(id); if (!s) { s = new TripStore(id); stores.set(id, s); } return s; };

export function useTrip(id: string) {
  const store = tripStore(id);
  useEffect(() => { store.open(); setPhotoPicks(store.E.photoPicks); return () => store.close(); }, [store]);
  const version = useSyncExternalStore(store.subscribe, () => store.version);
  const T = useMemo(() => (store.raw ? prepareTrip(store.raw.trip) : null), [store.raw]);
  return useMemo(() => ({
    store, T, E: store.E, version, raw: store.raw, role: store.raw?.role, members: store.raw?.members || [], me: store.me,
    canEdit: store.canEdit, sync: store.sync, error: store.error,
    edit: (fn: (E: any) => void) => store.edit(fn),
  }), [store, T, version]); // eslint-disable-line react-hooks/exhaustive-deps
}
