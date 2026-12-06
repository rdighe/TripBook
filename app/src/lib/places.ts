// Place photos (through the TripBook server's /api/place-photo: Wikipedia, then Wikimedia Commons photos taken nearby,
// then Google Places) and real travel times between stops
// (OpenStreetMap routing), cached on the phone like the website caches them. Both are best effort.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, SERVER } from './api';
import { kv } from './storage';
import { legKey, photoKey } from '../core/trip';

type Photo = { src: string; title: string; desc?: string; credit?: string; page?: string; from?: string } | null;
type Pick = { hide?: boolean; n?: number; file?: string; byName?: string };
// Each place's candidate photos from the server, best first (an empty list when there are none).
const PHOTOS: Record<string, NonNullable<Photo>[]> = kv.get('tb:photos6', {});
// A place with no photo anywhere is asked about again after a day (MISS_AT: when it was last missed), so a place you add
// gets one as soon as one turns up instead of being remembered as photo-less for good. As the website does.
const MISS_AT: Record<string, number> = kv.get('tb:photos6-miss', {});
for (const k of Object.keys(PHOTOS)) if (!PHOTOS[k]?.length && Date.now() - (MISS_AT[k] || 0) > 864e5) { delete PHOTOS[k]; delete MISS_AT[k]; }
// Google's photo addresses expire: a place with one is asked about again after six days.
for (const k of Object.keys(PHOTOS)) if (PHOTOS[k]?.some((p: any) => p.from === 'google' && Date.now() - (p.at || 0) > 6 * 864e5)) delete PHOTOS[k];
const photoQ: { k: string; name: string; near: any; res: (p: NonNullable<Photo>[]) => void }[] = [];
let photoBusy = 0, savePhotosT: any = null;

// The open trip's photo choices (removed, or another candidate), from its shared edits (useTrip keeps them current).
let PICKS: Record<string, Pick> = {}, picksVersion = 0;
const pickSubs = new Set<() => void>();
export function setPhotoPicks(p: Record<string, Pick> | undefined) {
  const next = p || {}; if (JSON.stringify(next) === JSON.stringify(PICKS)) return;
  PICKS = next; picksVersion++; pickSubs.forEach(f => f());
}
const usePicksVersion = () => useSyncExternalStore(f => { pickSubs.add(f); return () => pickSubs.delete(f); }, () => picksVersion);
// A photo a tripmate added is one of the trip's files (pick.file is its path); Photo sends the session to load it.
const choose = (k: string, list: NonNullable<Photo>[] | undefined): Photo | undefined => {
  const pk = PICKS[k];
  if (pk?.file && !pk.hide) return { src: SERVER + pk.file, title: '', credit: pk.byName ? `added by ${pk.byName}` : '', from: 'upload' };
  if (!list) return undefined; if (pk?.hide || !list.length) return null;
  return list[(pk?.n || 0) % list.length];
};

function candidates(k: string, name: string, near: any): Promise<NonNullable<Photo>[]> {
  if (k in PHOTOS) return Promise.resolve(PHOTOS[k]);
  return new Promise(res => { photoQ.push({ k, name, near, res }); pumpPhotos(); });
}
/** A place's first photo (cover candidates), or null. */
export const wikiPhoto = (name: string, near: { lat: number; lng: number } | null): Promise<Photo> => candidates(photoKey(name, near), name, near).then(l => l[0] || null);
function pumpPhotos() {
  while (photoBusy < 3 && photoQ.length) {
    const job = photoQ.shift()!; photoBusy++;
    if (job.k in PHOTOS) { job.res(PHOTOS[job.k]); photoBusy--; continue; }
    api<{ photos?: NonNullable<Photo>[]; photo?: Photo }>(`/api/place-photo?q=${encodeURIComponent(job.name)}${job.near ? `&lat=${job.near.lat.toFixed(4)}&lng=${job.near.lng.toFixed(4)}` : ''}`)
      .then(j => { if ((j as any).retry) return job.res([]); // a source failed: not "no photo", ask again next time
        PHOTOS[job.k] = j.photos || (j.photo ? [j.photo] : []); if (!PHOTOS[job.k].length) { MISS_AT[job.k] = Date.now(); kv.set('tb:photos6-miss', MISS_AT); } clearTimeout(savePhotosT); savePhotosT = setTimeout(() => kv.set('tb:photos6', PHOTOS), 500); job.res(PHOTOS[job.k]); })
      .catch(() => job.res([]))
      .finally(() => { photoBusy--; setTimeout(pumpPhotos, 120); });
  }
}
/** A place's photo, as the trip has chosen it: undefined while looking, null when there is none or it was removed. */
export function usePhoto(name: string | null, near: { lat: number; lng: number } | null) {
  return usePhotoChoice(name, near).photo;
}
/** A place's photo plus what can be done with it: how many candidates there are, which is showing, whether it was removed. */
export function usePhotoChoice(name: string | null, near: { lat: number; lng: number } | null) {
  const k = name ? photoKey(name, near) : '';
  usePicksVersion();
  const [list, setList] = useState<NonNullable<Photo>[] | undefined>(name ? PHOTOS[k] : []);
  useEffect(() => {
    if (!name) return setList([]);
    if (k in PHOTOS) return setList(PHOTOS[k]);
    let live = true; candidates(k, name, near).then(r => live && setList(r)); return () => { live = false; };
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  const pk = PICKS[k] || {};
  return { key: k, photo: name ? choose(k, list) : null, count: list?.length || 0, n: pk.n || 0, hidden: !!pk.hide, mine: !!pk.file && !pk.hide };
}

/* Travel legs */
export const LEGS: Record<string, { m: number; km: number }> = kv.get('tb:legs', {});
/** Each leg's route as a line (encoded polyline), for the map: legKey → line. The oldest go once there are many. */
export const ROUTES: Record<string, string> = kv.get('tb:routes', {});
{ const ks = Object.keys(ROUTES); if (ks.length > 400) ks.slice(0, ks.length - 300).forEach(k => delete ROUTES[k]); }
const legQ: { k: string; a: any; b: any; mode: string }[] = []; let legBusy = 0, legVersion = 0, saveLegsT: any = null;
const legSubs = new Set<() => void>();
export function wantLeg(a: any, b: any, mode: string) {
  const k = legKey(a, b, mode); if ((LEGS[k] && ROUTES[k]) || legQ.some(q => q.k === k)) return;
  legQ.push({ k, a, b, mode }); setTimeout(pumpLegs, 0);
}
function pumpLegs() {
  while (legBusy < 2 && legQ.length) {
    const { k, a, b, mode } = legQ.shift()!; legBusy++;
    // the whole line for short legs; a simplified one (still along the roads) for long drives, to keep it small
    const far = Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) > 0.3;
    fetch(`https://routing.openstreetmap.de/routed-${mode === 'walk' ? 'foot' : 'car'}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=${far ? 'simplified' : 'full'}&geometries=polyline`)
      .then(r => r.json()).then(j => {
        const r = j.routes?.[0]; if (!r) return;
        LEGS[k] = { m: Math.round(r.duration / 60), km: r.distance / 1000 }; if (r.geometry) ROUTES[k] = r.geometry;
        clearTimeout(saveLegsT); saveLegsT = setTimeout(() => { kv.set('tb:legs', LEGS); kv.set('tb:routes', ROUTES); legVersion++; legSubs.forEach(f => f()); }, 600);
      })
      .catch(() => {}).finally(() => { legBusy--; setTimeout(pumpLegs, 250); });
  }
}
/** Re-renders when new travel times arrive. */
export const useLegsVersion = () => useSyncExternalStore(f => { legSubs.add(f); return () => legSubs.delete(f); }, () => legVersion);

/* Leg modes (walk or drive), chosen per pair of stops on this phone */
export const legModes = (tripId: string): Record<string, string> => kv.get(`tb:${tripId}:legModes`, {});
export const setLegMode = (tripId: string, key: string, mode: string) => { const m = legModes(tripId); m[key] = mode; kv.set(`tb:${tripId}:legModes`, m); };

/* Place search: Google Places through the TripBook server (/api/place-search: it knows the wineries, restaurants and
   guesthouses OpenStreetMap often doesn't), then OpenStreetMap Nominatim for what Google didn't list, as the website's
   search box. Either can fail on its own. */
export type Found = { name: string; addr: string; lat: number; lng: number; tags?: string; gid?: string };
const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
const near1 = (a: Found, b: Found) => Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lng - b.lng) < 0.01;
async function osmSearch(q: string, near: { lat: number; lng: number } | null, limit = 6): Promise<Found[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&extratags=1&q=${encodeURIComponent(q)}${near ? `&viewbox=${near.lng - 2},${near.lat + 2},${near.lng + 2},${near.lat - 2}` : ''}`,
    { headers: { 'Accept-Language': 'en' } });
  const js: any[] = await r.json();
  const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  return js.map(x => ({ name: x.name || x.display_name.split(',')[0], addr: x.display_name.split(',').slice(1, 4).join(',').trim(), lat: +x.lat, lng: +x.lon, tags: cap(String(x.type || '').replace(/_/g, ' ')) }));
}
const googleSearch = (q: string, near: { lat: number; lng: number } | null) =>
  api<{ results?: Found[] }>(`/api/place-search?q=${encodeURIComponent(q)}${near ? `&lat=${near.lat.toFixed(3)}&lng=${near.lng.toFixed(3)}` : ''}`).then(j => j.results || []).catch(() => [] as Found[]);
export async function searchPlaces(q: string, near: { lat: number; lng: number } | null): Promise<Found[]> {
  const [g, o] = await Promise.all([googleSearch(q, near), osmSearch(q, near).catch(() => [] as Found[])]);
  return [...g, ...o.filter(x => !g.some(y => nameKey(y.name) === nameKey(x.name) || near1(x, y)))].slice(0, 8);
}

/** Where an address or a name is: Google's first match, else OpenStreetMap's, or {} (best effort). */
export async function geocode(q: string): Promise<{ lat?: number; lng?: number; addr?: string }> {
  if (!q) return {};
  const [g] = await googleSearch(q, null); if (g) return { lat: g.lat, lng: g.lng, addr: g.addr };
  try { const [x] = await osmSearch(q, null, 1); return x ? { lat: x.lat, lng: x.lng, addr: x.addr } : {}; } catch { return {}; }
}
