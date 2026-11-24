// A trip's uploaded files (GET /api/trips/:id/files), shared by every screen that lists them and kept on the phone.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { kv } from './storage';

export type TripFile = { id: string; name: string; type: string; size: number; res: string; by: string; created: number };
const lists = new Map<string, TripFile[]>(), subs = new Set<() => void>();
let version = 0;

export async function reloadFiles(id: string) {
  try { const r = await api<{ files: TripFile[] }>(`/api/trips/${id}/files`); lists.set(id, r.files); kv.set(`tb:c:files:${id}`, r.files); version++; subs.forEach(f => f()); } catch {}
}
export async function deleteFile(id: string, f: TripFile) {
  await api(`/api/trips/${id}/files/${f.id}`, { method: 'DELETE' });
  await reloadFiles(id);
}
export const fmtSize = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

export function useFiles(id: string) {
  useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => version);
  if (!lists.has(id)) lists.set(id, kv.get(`tb:c:files:${id}`, []));
  useEffect(() => { reloadFiles(id); }, [id]);
  const reload = useCallback(() => reloadFiles(id), [id]);
  return { files: lists.get(id) || [], reload };
}
