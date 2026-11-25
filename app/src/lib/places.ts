// Place photos (through the TripBook server's /api/place-photo: Wikipedia, then Wikimedia Commons photos taken nearby,
// then Google Places) and real travel times between stops
// (OpenStreetMap routing), cached on the phone like the website caches them. Both are best effort.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { kv } from './storage';
import { legKey, photoKey } from '../core/trip';

type Photo = { src: string; title: string; desc?: string; credit?: string; page?: string; from?: string } | null;
const PHOTOS: Record<string, Photo> = kv.get('tb:photos3', {});
const photoQ: { k: string; name: string; near: any; size: number; res: (p: Photo) => void }[] = [];
let photoBusy = 0, savePhotosT: any = null;

export function wikiPhoto(name: string, near: { lat: number; lng: number } | null, size = 400): Promise<Photo> {
  const k = photoKey(name, near); if (k in PHOTOS) return Promise.resolve(PHOTOS[k]);
  return new Promise(res => { photoQ.push({ k, name, near, size, res }); pumpPhotos(); });
}
function pumpPhotos() {
  while (photoBusy < 3 && photoQ.length) {
    const job = photoQ.shift()!; photoBusy++;
    if (job.k in PHOTOS) { job.res(PHOTOS[job.k]); photoBusy--; continue; }
    api<{ photo: Photo }>(`/api/place-photo?q=${encodeURIComponent(job.name)}${job.near ? `&lat=${job.near.lat.toFixed(4)}&lng=${job.near.lng.toFixed(4)}` : ''}`)
      .then(j => { PHOTOS[job.k] = j.photo || null; clearTimeout(savePhotosT); savePhotosT = setTimeout(() => kv.set('tb:photos3', PHOTOS), 500); job.res(PHOTOS[job.k]); })
      .catch(() => job.res(null))
      .finally(() => { photoBusy--; setTimeout(pumpPhotos, 120); });
  }
}
/** A place's photo: undefined while looking, null when there is none. */
export function usePhoto(name: string | null, near: { lat: number; lng: number } | null) {
  const k = name ? photoKey(name, near) : '';
  const [p, setP] = useState<Photo | undefined>(name ? (k in PHOTOS ? PHOTOS[k] : undefined) : null);
  useEffect(() => {
    if (!name) return setP(null);
    if (k in PHOTOS) return setP(PHOTOS[k]);
    let live = true; wikiPhoto(name, near).then(r => live && setP(r)); return () => { live = false; };
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return p;
}

/* Travel legs */
export const LEGS: Record<string, { m: number; km: number }> = kv.get('tb:legs', {});
const legQ: { k: string; a: any; b: any; mode: string }[] = []; let legBusy = 0, legVersion = 0, saveLegsT: any = null;
const legSubs = new Set<() => void>();
export function wantLeg(a: any, b: any, mode: string) {
  const k = legKey(a, b, mode); if (LEGS[k] || legQ.some(q => q.k === k)) return;
  legQ.push({ k, a, b, mode }); setTimeout(pumpLegs, 0);
}
function pumpLegs() {
  while (legBusy < 2 && legQ.length) {
    const { k, a, b, mode } = legQ.shift()!; legBusy++;
    fetch(`https://routing.openstreetmap.de/routed-${mode === 'walk' ? 'foot' : 'car'}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`)
      .then(r => r.json()).then(j => {
        const r = j.routes?.[0]; if (!r) return;
        LEGS[k] = { m: Math.round(r.duration / 60), km: r.distance / 1000 };
        clearTimeout(saveLegsT); saveLegsT = setTimeout(() => { kv.set('tb:legs', LEGS); legVersion++; legSubs.forEach(f => f()); }, 600);
      })
      .catch(() => {}).finally(() => { legBusy--; setTimeout(pumpLegs, 250); });
  }
}
/** Re-renders when new travel times arrive. */
export const useLegsVersion = () => useSyncExternalStore(f => { legSubs.add(f); return () => legSubs.delete(f); }, () => legVersion);

/* Leg modes (walk or drive), chosen per pair of stops on this phone */
export const legModes = (tripId: string): Record<string, string> => kv.get(`tb:${tripId}:legModes`, {});
export const setLegMode = (tripId: string, key: string, mode: string) => { const m = legModes(tripId); m[key] = mode; kv.set(`tb:${tripId}:legModes`, m); };

/* Place search (OpenStreetMap Nominatim, as the website's search box) */
export type Found = { name: string; addr: string; lat: number; lng: number; tags?: string };
export async function searchPlaces(q: string, near: { lat: number; lng: number } | null): Promise<Found[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&extratags=1&q=${encodeURIComponent(q)}${near ? `&viewbox=${near.lng - 2},${near.lat + 2},${near.lng + 2},${near.lat - 2}` : ''}`,
    { headers: { 'Accept-Language': 'en' } });
  const js: any[] = await r.json();
  const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  return js.map(x => ({ name: x.name || x.display_name.split(',')[0], addr: x.display_name.split(',').slice(1, 4).join(',').trim(), lat: +x.lat, lng: +x.lon, tags: cap(String(x.type || '').replace(/_/g, ' ')) }));
}

/** The first OpenStreetMap match for an address or a name, or {} (best effort). */
export async function geocode(q: string): Promise<{ lat?: number; lng?: number; addr?: string }> {
  if (!q) return {};
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } });
    const [x] = await r.json();
    return x ? { lat: +x.lat, lng: +x.lon, addr: x.display_name.split(',').slice(1, 4).join(',').trim() } : {};
  } catch { return {}; }
}
