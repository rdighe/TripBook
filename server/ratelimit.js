// Simple fixed-window rate limits kept in D1 (table tb_rate in schema.sql), for the endpoints that cost money or guard a
// password: App Review sign-in, the assistant, reading confirmations and file uploads.
//
//   if (await limited(env, `assist:${me.userId}`, 60, 3600e3)) return err(429, '…');
//
// Fails open: if the table is missing (schema not applied yet) or D1 has a hiccup, the request is allowed and the error
// logged, so a limiter problem never takes the app down.

/** True when `key` has been used more than `max` times in the current window of `windowMs`. Counts this use. */
export async function limited(env, key, max, windowMs) {
  try {
    const now = Date.now();
    const row = await env.DB.prepare(`INSERT INTO tb_rate (key, reset, n) VALUES (?1, ?2, 1)
      ON CONFLICT (key) DO UPDATE SET n = CASE WHEN tb_rate.reset <= ?3 THEN 1 ELSE tb_rate.n + 1 END,
                                      reset = CASE WHEN tb_rate.reset <= ?3 THEN ?2 ELSE tb_rate.reset END
      RETURNING n`).bind(String(key).slice(0, 200), now + windowMs, now).first();
    if (Math.random() < 0.01) await env.DB.prepare('DELETE FROM tb_rate WHERE reset < ?').bind(now - 864e5).run();
    return (row?.n || 0) > max;
  } catch (e) {
    console.error('rate limit', e.message);
    return false;
  }
}

/** The caller's IP address as Cloudflare saw it. */
export const clientIp = req => req.headers.get('CF-Connecting-IP') || 'unknown';
