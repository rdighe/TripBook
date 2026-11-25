// The TripBook server (rdighe/TripBook server/). Every call carries the session; a 401 signs out, a 403 {waitlist}
// sends the account to the waitlist screen.
import { router } from 'expo-router';
import { getSession, saveSession } from './session';

// A development build can point at a local server (`wrangler dev`): EXPO_PUBLIC_TRIPBOOK_SERVER=http://127.0.0.1:8787.
export const SERVER = (__DEV__ && process.env.EXPO_PUBLIC_TRIPBOOK_SERVER) || 'https://tripbook.rohandighe1.workers.dev';
export class ApiError extends Error { status = 0; waitlist = false; }

export const authHeader = () => { const s = getSession(); return s?.token ? 'Bearer ' + s.token : ''; };

export async function api<T = any>(path: string, opt: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = opt;
  let r: Response;
  try {
    r = await fetch(SERVER + path, { ...init, body: json !== undefined ? JSON.stringify(json) : init.body,
      headers: { 'Content-Type': 'application/json', Authorization: authHeader(), ...(init.headers as any) } });
  } catch { const e = new ApiError("Couldn't reach TripBook. Check your connection and try again."); throw e; }
  const body: any = await r.json().catch(() => ({}));
  if (r.status === 401 && getSession()) { await saveSession(null); router.replace('/'); }
  if (!r.ok) {
    const e = new ApiError(body.error || "Couldn't reach TripBook. Check your connection and try again.");
    e.status = r.status; e.waitlist = !!body.waitlist;
    if (r.status === 403 && body.waitlist) router.replace({ pathname: '/waitlist', params: { status: body.status || 'waiting' } });
    throw e;
  }
  return body as T;
}
