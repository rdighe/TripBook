/* TripBook shell: shared helpers, sign-in (Google, Apple), the Trips home, invites, and opening a trip.
   The server is this site's own origin; the iOS app loads this page with the same origin. */
const NATIVE = !!window.ReactNativeWebView;
// In the iPhone app the page itself never zooms (a pinch or double tap anywhere but the map zoomed the whole page, and
// the web view kept it). Maps handle their own pinch. The website stays zoomable.
if (NATIVE) {
  const vp = document.querySelector('meta[name=viewport]');
  if (vp) vp.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  document.documentElement.style.touchAction = 'pan-x pan-y';
}
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const LS = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
const LSJ = { get(k, d) { try { const v = JSON.parse(LS.get(k)); return v ?? d; } catch { return d; } }, set(k, v) { LS.set(k, JSON.stringify(v)); } };
/* Where the app lives (BASE) and where its server is (API). On tripbook.rohandighe1.workers.dev and in the iOS app the
   server is the same origin; when the app is hosted elsewhere (foodscape.blog/travel) it calls the TripBook server directly. */
const TB_SERVER = 'https://tripbook.rohandighe1.workers.dev';
const BASE = new URL(document.baseURI).pathname;
const PRIVACY_URL = NATIVE ? 'https://foodscape.blog/travel/privacy.html' : 'privacy.html';
const FV_SERVER = 'https://flightview.rohandighe1.workers.dev';
const API = NATIVE || location.origin === TB_SERVER || /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : TB_SERVER;
function postNative(msg) { if (NATIVE) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }

/* Appearance: light unless the reader picks dark or the system setting (the choice is kept on this device). */
function applyTheme(pref) {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=color-scheme]')?.setAttribute('content', dark ? 'dark' : 'light');
  document.getElementById('themeColor')?.setAttribute('content', dark ? '#0e0f11' : '#f3f4f6');
  postNative({ type: 'theme', dark });
}
const themePref = () => { try { return localStorage.getItem('tb:theme') || 'light'; } catch { return 'light'; } };
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => themePref() === 'system' && applyTheme('system'));
async function appearanceSheet() {
  const cur = themePref(), mark = v => v === cur ? ' ✓' : '';
  const a = await actionSheet('Appearance', [{ label: 'Light' + mark('light'), value: 'light' }, { label: 'Dark' + mark('dark'), value: 'dark' }, { label: 'Match system' + mark('system'), value: 'system', sub: 'Follow your device’s light or dark setting' }]);
  if (!a) return; try { localStorage.setItem('tb:theme', a); } catch {} applyTheme(a);
}
document.addEventListener('DOMContentLoaded', () => applyTheme(themePref()));
function toast(m) { if (showWaitlist.on) return; const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }

/* People: a stable colour per person, initials, display name. */
const PEOPLE_HUES = ['#3a6fd8', '#1f9d6b', '#c7851a', '#0e8fa3', '#b3418c', '#6b7f22', '#8d6a45', '#5a6b7d'];
const hueFor = s => PEOPLE_HUES[[...String(s || '?')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PEOPLE_HUES.length];
const initials = n => String(n || '?').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('');
const personName = m => m.name || (m.email || '').split('@')[0] || 'Tripmate';
const avatar = (m, cls = '') => `<span class="av ${cls}" title="${esc(personName(m))}" style="background:${hueFor(m.email || m.name)}">${esc(initials(personName(m)))}</span>`;

/* Dates */
const dFmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o);
const fmtRange = (a, b) => {
  const sameYear = a.slice(0, 4) === b.slice(0, 4), sameMonth = sameYear && a.slice(5, 7) === b.slice(5, 7);
  return `${dFmt(a, { month: 'short', day: 'numeric' })} – ${sameMonth ? dFmt(b, { day: 'numeric' }) : dFmt(b, { month: 'short', day: 'numeric' })}, ${b.slice(0, 4)}`;
};
const daysUntil = iso => Math.ceil((new Date(iso + 'T00:00:00') - new Date(new Date().toDateString())) / 864e5);

/* The route sketch: a trip's (or a day's) real route as a small line drawing. */
function routeSketch(points, color, w = 300, h = 132, pad = 18) {
  const pts = (points || []).filter(p => p && isFinite(p[0]) && isFinite(p[1]));
  if (!pts.length) return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><circle cx="${w / 2}" cy="${h / 2}" r="5" fill="none" stroke="${color}" stroke-width="2" opacity=".5"/></svg>`;
  const xs = pts.map(p => p[1]), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const sx = (w - 2 * pad) / Math.max(maxX - minX, 1e-6), sy = (h - 2 * pad) / Math.max(maxY - minY, 1e-6), s = Math.min(sx, sy);
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const P = pts.map(p => [ox + (p[1] - minX) * s, oy + (-p[0] - minY) * s]);
  const d = P.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const sw = w > 120 ? 2.5 : 2, r = w > 120 ? 3.5 : 2.6, end = P[P.length - 1];
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>` +
    P.slice(0, -1).map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="${color}"/>`).join('') +
    `<circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="${r + 2}" fill="var(--surface)" stroke="${color}" stroke-width="${sw}"/></svg>`;
}

/* Place photos, found by the TripBook server (/api/place-photo: Wikipedia, then Wikimedia Commons photos taken nearby that
   name the place, then Google Places), so a place you add gets a photo by default when there is one anywhere. Results are
   cached on the device; a place with no photo is asked about again after a day (MISS_AT), in case one turns up. */
const PHOTOS = LSJ.get('tb:photos3', {}), MISS_AT = LSJ.get('tb:photos3-miss', {});
for (const k of Object.keys(PHOTOS)) if (PHOTOS[k] === null && Date.now() - (MISS_AT[k] || 0) > 864e5) { delete PHOTOS[k]; delete MISS_AT[k]; }
const photoQ = []; let photoBusy = 0;
const photoKey = (name, near) => `${name.toLowerCase()}@${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}`;
function wikiPhoto(name, near, size = 400) {
  const k = photoKey(name, near); if (k in PHOTOS) return Promise.resolve(PHOTOS[k]);
  return new Promise(res => { photoQ.push({ k, name, near, size, res }); pumpPhotos(); });
}
function pumpPhotos() {
  while (photoBusy < 3 && photoQ.length && navigator.onLine) {
    const job = photoQ.shift(); photoBusy++;
    if (job.k in PHOTOS) { job.res(PHOTOS[job.k]); photoBusy--; continue; }
    fetch(`${API}/api/place-photo?q=${encodeURIComponent(job.name)}${job.near ? `&lat=${job.near.lat.toFixed(4)}&lng=${job.near.lng.toFixed(4)}` : ''}`, { headers: { Authorization: authHeader() } }).then(r => { if (!r.ok) throw r.status; return r.json(); }).then(j => {
      const p = j.photo || (j.photos || [])[0];
      PHOTOS[job.k] = p?.src ? { src: p.src, title: p.title || '', desc: p.desc || '', credit: p.credit || '', page: p.page || '' } : null;
      if (PHOTOS[job.k] === null) { MISS_AT[job.k] = Date.now(); LSJ.set('tb:photos3-miss', MISS_AT); }
      LSJ.set('tb:photos3', PHOTOS); job.res(PHOTOS[job.k]);
    }).catch(() => job.res(null)).finally(() => { photoBusy--; setTimeout(pumpPhotos, 120); });
  }
}
/* A Wikimedia photo at another width. Wikimedia only serves its standard widths (any other is an error), so round up to one. */
const WIKI_WIDTHS = [60, 120, 250, 330, 500, 960, 1280, 1920];
const bigger = (src, w) => src && /\/\d+px-/.test(src) ? src.replace(/\/(\d+)px-/, `/${WIKI_WIDTHS.find(x => x >= w) || 1920}px-`) : src;

/* Sheets: iOS-style bottom sheets with a grabber, Cancel/Done slots, swipe-free close by tapping the scrim. */
function openSheet({ title = '', left = 'Close', right = '', body = '', onRight, onClose, mount }) {
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-grab"></div>
    <div class="sheet-top"><span class="l">${left ? `<button class="btn" data-sheet-close>${esc(left)}</button>` : ''}</span><span class="t-head">${esc(title)}</span>
      <span class="r">${right ? `<button class="btn" data-sheet-right>${esc(right)}</button>` : ''}</span></div>
    <div class="sheet-body">${body}</div></div>`;
  const api = { el: bg.querySelector('.sheet'), close() { bg.remove(); document.removeEventListener('keydown', key); onClose?.(); }, set(html) { api.el.querySelector('.sheet-body').innerHTML = html; } };
  const key = e => { if (e.key === 'Escape') api.close(); };
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-sheet-close]')) api.close(); if (e.target.closest('[data-sheet-right]')) onRight?.(api); });
  document.addEventListener('keydown', key);
  document.body.appendChild(bg); mount?.(api);
  setTimeout(() => api.el.querySelector('[autofocus]')?.focus(), 60);
  return api;
}
/* An action sheet: a list of choices. */
function actionSheet(title, items) {
  return new Promise(res => {
    const s = openSheet({ title, left: 'Cancel', body: `<div class="menu-list">${items.map((it, i) => `<button class="menu-item ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? ic(it.icon) : ''}<span>${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`).join('')}</div>`,
      onClose: () => res(null), mount: api => api.el.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { const it = items[+b.dataset.i]; res(it.value ?? it.label); api.close(); } }) });
  });
}

/* Asking and confirming in the page, never with the browser's prompt() and confirm(). In the iPhone app those are
   native alerts that the web view has to present, and when one fails to appear the page waits for it forever: a frozen
   app (the Budget page's "Set budget" did this). These sheets work the same on the website and in the app.
   Both resolve when the sheet closes: confirmSheet with true or false, askSheet with the text or null (cancelled). */
function confirmSheet(title, text, yes = 'OK', { danger = false } = {}) {
  return new Promise(res => {
    let answer = false;
    openSheet({ title, left: 'Cancel', onClose: () => res(answer),
      body: `${text ? `<p class="t-sub" style="margin:0 2px 16px;white-space:pre-line">${esc(text)}</p>` : ''}<button type="button" class="btn ${danger ? 'danger' : 'black'} wide" data-confirm-yes>${esc(yes)}</button>`,
      mount: api => api.el.querySelector('[data-confirm-yes]').addEventListener('click', e => { e.stopPropagation(); answer = true; api.close(); }) });
  });
}
function askSheet(title, { text = '', value = '', placeholder = '', inputmode = 'text', ok = 'Done', readonly = false } = {}) {
  return new Promise(res => {
    let answer = null;
    openSheet({ title, left: 'Cancel', right: readonly ? '' : ok, onClose: () => res(answer), onRight: api => api.el.querySelector('form').requestSubmit(),
      body: `<form>${text ? `<p class="t-sub" style="margin:0 2px 12px">${esc(text)}</p>` : ''}<input class="field" name="v" value="${esc(String(value ?? ''))}" placeholder="${esc(placeholder)}" inputmode="${inputmode}" autocomplete="off" ${readonly ? 'readonly' : 'autofocus'} style="width:100%"><button hidden></button></form>`,
      mount: api => {
        const f = api.el.querySelector('form'), input = f.v;
        f.onsubmit = e => { e.preventDefault(); if (readonly) return; answer = input.value; api.close(); };
        if (readonly) setTimeout(() => { input.focus(); input.select(); }, 80);
      } });
  });
}

/* Dropdowns, dates and times in the iPhone app: in-page pickers, never the system's. A <select>, date or time field
   in a web page hands its picker to iOS, which the web view inside the app has to present; when that fails the field
   does nothing, and the page can stay stuck after leaving and coming back to the app (seen in Add reservation). So in
   the app every such field gets a button that opens a picker drawn by the page (a list for a dropdown, a month for a
   date, hours then minutes for a time). The field itself stays in the form, hidden, holding the value: forms, FormData
   and code that reads or sets .value work as before, and setting .value from code updates the button too.
   The website keeps the browser's own pickers. */
const PICKERS = NATIVE;
const PICK_SEL = 'select, input[type="date"], input[type="time"]';
function pickerTitle(el) {
  const row = el.closest('.form-row, label'), t = row?.querySelector('span')?.textContent?.trim();
  return t || el.getAttribute('aria-label') || (el.type === 'date' ? 'Date' : el.type === 'time' ? 'Time' : 'Choose');
}
function pickerText(el) {
  if (el.tagName === 'SELECT') { const o = el.options[el.selectedIndex]; return o ? o.text : 'Choose'; }
  if (!el.value) return el.required ? 'Choose' : 'None';
  if (el.type === 'date') { const d = new Date(el.value + 'T12:00:00'); return isNaN(d) ? el.value : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  return el.value.slice(0, 5);
}
function enhancePickers(root) {
  if (!PICKERS || !root?.querySelectorAll) return;
  const list = root.matches?.(PICK_SEL) ? [root] : [...root.querySelectorAll(PICK_SEL)];
  for (const el of list) {
    if (el.dataset.picker) continue;
    el.dataset.picker = '1'; el.classList.add('picker-src'); el.tabIndex = -1; el.setAttribute('aria-hidden', 'true');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'field picker';
    btn.setAttribute('aria-haspopup', 'dialog');
    el.after(btn);
    const sync = () => { btn.textContent = pickerText(el); btn.disabled = el.disabled; btn.classList.toggle('empty', el.tagName !== 'SELECT' && !el.value); btn.setAttribute('aria-label', `${pickerTitle(el)}: ${btn.textContent}`); };
    el.__pickerSync = sync; sync();
    el.addEventListener('change', sync); el.addEventListener('input', sync);
    btn.addEventListener('click', async e => {
      e.preventDefault(); e.stopPropagation();
      if (el.disabled) return;
      const v = el.tagName === 'SELECT' ? await pickOption(el) : el.type === 'date' ? await pickDate(el) : await pickTime(el);
      if (v === undefined || v === el.value) return;
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
}
/* A dropdown: its options as a list. Resolves with the chosen value, or undefined. */
function pickOption(el) {
  return new Promise(res => {
    let out;
    const opts = [...el.options].filter(o => !o.disabled && !o.hidden);
    openSheet({ title: pickerTitle(el), left: 'Cancel', onClose: () => res(out),
      body: `<div class="menu-list">${opts.map((o, i) => `<button type="button" class="menu-item" data-pick-i="${i}">${o.value === el.value ? ic('check') : '<svg class="ic"></svg>'}<span>${esc(o.text)}</span></button>`).join('')}</div>`,
      mount: api => api.el.addEventListener('click', e => { const b = e.target.closest('[data-pick-i]'); if (!b) return; e.stopPropagation(); out = opts[+b.dataset.pickI].value; api.close(); }) });
  });
}
/* A date: a month to tap a day in, within the field's min and max. "" clears an optional date. */
function pickDate(el) {
  return new Promise(res => {
    let out;
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const start = new Date((el.value || el.min || iso(new Date())) + 'T12:00:00');
    let y = start.getFullYear(), m = start.getMonth();
    const draw = api => {
      const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
      const cells = Array.from({ length: lead }, () => '<span></span>').concat(Array.from({ length: days }, (_, i) => {
        const v = iso(new Date(y, m, i + 1)), off = (el.min && v < el.min) || (el.max && v > el.max);
        return `<button type="button" data-pick-d="${v}" class="${v === el.value ? 'sel' : ''}${v === iso(new Date()) ? ' today' : ''}" ${off ? 'disabled' : ''}>${i + 1}</button>`;
      }));
      api.set(`<div class="cal-head"><button type="button" class="btn sm" data-pick-m="-1" aria-label="Previous month">${ic('chev-l', 'sm')}</button>
        <b>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</b>
        <button type="button" class="btn sm" data-pick-m="1" aria-label="Next month">${ic('chev-r', 'sm')}</button></div>
        <div class="cal-grid cal-dow">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
        ${el.required ? '' : '<button type="button" class="btn wide" data-pick-clear style="margin-top:14px">No date</button>'}`);
    };
    openSheet({ title: pickerTitle(el), left: 'Cancel', onClose: () => res(out),
      mount: api => {
        draw(api);
        api.el.addEventListener('click', e => {
          const mv = e.target.closest('[data-pick-m]'), d = e.target.closest('[data-pick-d]');
          if (mv) { e.stopPropagation(); m += +mv.dataset.pickM; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } return draw(api); }
          if (d && !d.disabled) { e.stopPropagation(); out = d.dataset.pickD; return api.close(); }
          if (e.target.closest('[data-pick-clear]')) { e.stopPropagation(); out = ''; api.close(); }
        });
      } });
  });
}
/* A time: the hour, then the minutes (every 5). "" clears an optional time. */
function pickTime(el) {
  return new Promise(res => {
    let out, hour = null;
    const [h0, m0] = el.value ? el.value.split(':').map(Number) : [-1, -1];
    const draw = api => api.set(hour == null
      ? `<p class="t-sub" style="margin:0 2px 10px">Hour</p><div class="cal-grid time-grid">${Array.from({ length: 24 }, (_, h) => `<button type="button" data-pick-h="${h}" class="${h === h0 ? 'sel' : ''}">${String(h).padStart(2, '0')}</button>`).join('')}</div>
         ${el.required ? '' : '<button type="button" class="btn wide" data-pick-clear style="margin-top:14px">No time</button>'}`
      : `<p class="t-sub" style="margin:0 2px 10px">${String(hour).padStart(2, '0')}: minutes</p><div class="cal-grid time-grid">${Array.from({ length: 12 }, (_, i) => i * 5).map(mm => `<button type="button" data-pick-mm="${mm}" class="${hour === h0 && mm === m0 ? 'sel' : ''}">${String(hour).padStart(2, '0')}:${String(mm).padStart(2, '0')}</button>`).join('')}</div>
         <button type="button" class="btn wide" data-pick-back style="margin-top:14px">${ic('chev-l', 'sm')}Another hour</button>`);
    openSheet({ title: pickerTitle(el), left: 'Cancel', onClose: () => res(out),
      mount: api => {
        draw(api);
        api.el.addEventListener('click', e => {
          const h = e.target.closest('[data-pick-h]'), mm = e.target.closest('[data-pick-mm]');
          if (h) { e.stopPropagation(); hour = +h.dataset.pickH; return draw(api); }
          if (mm) { e.stopPropagation(); out = `${String(hour).padStart(2, '0')}:${String(+mm.dataset.pickMm).padStart(2, '0')}`; return api.close(); }
          if (e.target.closest('[data-pick-back]')) { e.stopPropagation(); hour = null; return draw(api); }
          if (e.target.closest('[data-pick-clear]')) { e.stopPropagation(); out = ''; api.close(); }
        });
      } });
  });
}
if (PICKERS) {
  // Setting .value (or .selectedIndex) from code, as forms that fill themselves in do, updates the button too.
  for (const [P, props] of [[HTMLSelectElement.prototype, ['value', 'selectedIndex']], [HTMLInputElement.prototype, ['value']]]) {
    for (const prop of props) {
      const d = Object.getOwnPropertyDescriptor(P, prop); if (!d?.set) continue;
      Object.defineProperty(P, prop, { ...d, set(v) { d.set.call(this, v); this.__pickerSync?.(); } });
    }
  }
  // Every field a sheet or view adds is enhanced as it appears; a disabled field's button is disabled too.
  new MutationObserver(muts => {
    for (const mu of muts) {
      if (mu.type === 'attributes') { mu.target.__pickerSync?.(); continue; }
      mu.addedNodes.forEach(n => { if (n.nodeType === 1) enhancePickers(n); });
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  if (document.body) enhancePickers(document.body); else addEventListener('DOMContentLoaded', () => enhancePickers(document.body));
}

/* ---------- session & API ---------- */
const session = () => LSJ.get('tb:session', null);
function authHeader() { const s = session(); return s?.token ? 'Bearer ' + s.token : s?.dev ? 'Dev ' + s.dev : ''; }
async function apiFetch(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: authHeader(), ...(opt.headers || {}) } });
  if (r.status === 401 && session()) { signOut(); throw new Error('Please sign in again'); }
  const body = await r.json().catch(() => ({}));
  if (r.status === 403 && body.waitlist) { showWaitlist(body.status); throw new Error(body.error); }
  if (!r.ok) throw new Error(body.error || "Couldn't reach TripBook. Check your connection and try again.");
  return body;
}
/* On foodscape.blog, /travel/ is the sign-in page shared with FlightView (same account, same stored session). */
const HOSTED = !NATIVE && API !== '' && /^\/travel\//.test(BASE);
function signOut() { LS.del('tb:session'); LS.del('tb:c:trips'); LS.del('tb:c:me'); location.replace(HOSTED ? '/travel/' : BASE); }
const go = (q = '') => location.assign(BASE + q);
async function shareLink(title, text, url) {
  if (NATIVE) return postNative({ type: 'share', title, message: `${text}\n${url}`, url });
  if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch {} }
  try { await navigator.clipboard.writeText(url); toast('Invite link copied'); } catch { askSheet('Copy this invite link', { value: url, readonly: true }); }
}

/* ---------- sign-in ---------- */
function saveSession(s) { LSJ.set('tb:session', { token: s.token, email: s.email || '', name: s.name || '' }); }
window.tbSignedIn = s => { saveSession(s); location.replace(BASE + location.search); };
window.tbSignInError = msg => { const m = $('#signinMsg'); if (m) m.textContent = msg || "Sign-in didn't finish. Try again."; };
function showSignIn() {
  const el = $('#signin'); el.hidden = false;
  el.innerHTML = `<header class="signin-hero"><span class="sketch">${routeSketch([[-33.92, 18.42], [-34.19, 18.43], [-33.91, 19.12], [-34.36, 18.89], [-24.98, 31.48]], '#fff', 300, 190, 10)}</span>
      <img src="icon-192.png" alt=""><h1>TripBook</h1><p>Plan trips together. Every day, booking and expense in one place.</p></header>
    <main class="signin-body">
      <button class="sso" id="googleBtn">${ic('google')}Continue with Google</button>
      ${NATIVE ? `<button class="sso apple" id="appleBtn">${ic('apple')}Continue with Apple</button>` : ''}
      <p class="t-foot" id="signinMsg" role="alert" style="color:var(--red);min-height:18px;margin:6px 0 0;font-weight:700"></p>
      <p class="t-sub muted" style="margin-top:14px">Your trips are private to you and the tripmates you invite. <a href="${PRIVACY_URL}" target="_blank" rel="noopener">Privacy policy</a></p>
    </main>`;
  $('#googleBtn').onclick = () => {
    if (NATIVE) return postNative({ type: 'signin', provider: 'google' });
    location.href = API + '/api/auth/google/start?redirect=' + encodeURIComponent(location.origin + BASE + location.search);
  };
  $('#appleBtn')?.addEventListener('click', () => postNative({ type: 'signin', provider: 'apple' }));
}

/* ---------- Trips home ---------- */
async function showHome() {
  if (showWaitlist.on) return;
  const home = $('#home'); home.hidden = false;
  const me = session();
  let trips = LSJ.get('tb:c:trips', null), offline = false;
  const card = t => {
    const left = daysUntil(t.start), end = daysUntil(t.end);
    const when = left > 0 ? (left === 1 ? 'Tomorrow' : `In ${left} days`) : end >= 0 ? 'Happening now' : '';
    return `<button class="trip-card" data-open="${t.id}"><div class="trip-pic">${t.cover?.url ? `<img src="${esc(bigger(t.cover.url, 960))}" alt="" loading="lazy" onerror="this.onerror=null;this.src=this.src.replace(/\/\d+px-/,'/500px-')">` : `<div class="sk">${routeSketch(t.route, 'var(--coral)', 400, 196, 26)}</div>`}
      ${when ? `<span class="when">${when}</span>` : ''}</div>
      <div class="trip-meta"><div style="min-width:0"><div class="h-m">${esc(t.title)}</div><div class="t-sub">${fmtRange(t.start, t.end)}</div></div>
      <span class="avs">${(t.members || []).slice(0, 4).map(m => avatar(m)).join('')}</span></div></button>`;
  };
  const draw = () => {
    if (showWaitlist.on) return;
    const today = new Date().toISOString().slice(0, 10);
    const up = (trips || []).filter(t => t.end >= today).sort((a, b) => a.start.localeCompare(b.start)), past = (trips || []).filter(t => t.end < today);
    home.innerHTML = `<main class="home">
        <div class="home-top"><span class="brand"><img src="icon-192.png" alt="">TripBook</span><span class="top-actions"><a class="app-switch" id="fvLink" href="${HOSTED ? '/travel/flightview/' : FV_SERVER + '/'}" aria-label="Open FlightView"><svg class="app-logo" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 200"><mask id="fvm"><rect width="340" height="200" fill="#fff"/><circle cx="250" cy="4" r="12" fill="#000"/><circle cx="250" cy="196" r="12" fill="#000"/></mask><rect class="pass-body" x="4" y="4" width="332" height="192" rx="16" fill="#1B1A17" mask="url(#fvm)"/><path d="M250 24 V176" stroke="#F6F1E7" stroke-width="2" stroke-dasharray="4 6"/><path d="M30.28 109.8V90.2H42.83V93.73H33.98V98.21H42.66V101.74H33.98V109.8ZM50.25 109.8V90.2H53.95V106.27H62.85V109.8ZM70.11 109.8V106.27H74.81V93.73H70.11V90.2H83.21V93.73H78.51V106.27H83.21V109.8ZM95.9 110.19Q94.11 110.19 92.65 109.31Q91.2 108.43 90.33 106.66Q89.46 104.9 89.46 102.3V97.7Q89.46 95.16 90.4 93.39Q91.34 91.63 92.99 90.72Q94.64 89.81 96.8 89.81Q99.04 89.81 100.63 90.76Q102.23 91.71 103.07 93.32Q103.91 94.93 103.91 96.92V97.26H100.21V96.92Q100.21 95.16 99.3 94.25Q98.39 93.34 96.74 93.34Q95.2 93.34 94.18 94.37Q93.16 95.41 93.16 97.98V102.13Q93.16 106.66 96.85 106.66Q98.5 106.66 99.36 105.77Q100.21 104.87 100.21 103.42H95.51V99.89H103.91V109.8H100.55V107.62H100.04Q99.71 108.71 98.76 109.45Q97.8 110.19 95.9 110.19ZM110.07 109.8V90.2H113.77V98.21H120.1V90.2H123.79V109.8H120.1V101.74H113.77V109.8ZM135.22 109.8V93.73H130.01V90.2H144.12V93.73H138.92V109.8ZM153.73 109.8 149.31 90.2H153.12L156.95 107.95H157.46L161.29 90.2H165.1L160.68 109.8ZM170.79 109.8V106.27H175.49V93.73H170.79V90.2H183.89V93.73H179.19V106.27H183.89V109.8ZM191.2 109.8V90.2H203.58V93.73H194.9V98.21H203.24V101.74H194.9V106.27H203.92V109.8ZM209.94 109.8 209.27 90.2H212.63L213.08 105.1V107.62H213.75V105.1L214.64 90.2H220.58L221.48 105.1V107.62H222.15V105.1L222.6 90.2H225.96L225.28 109.8H218.84L217.95 94.9V92.22H217.28V94.9L216.38 109.8Z" fill="#D9472F"/><path d="M276 100 l44 0 M312 90 l10 10 l-10 10 M286 88 l14 12 l-14 12" fill="none" stroke="#D9472F" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></a><button class="icon-btn" id="meBtn" aria-label="Account">${avatar(me)}</button></span></div>
        ${offline ? '<p class="t-sub muted">Offline. Showing the trips saved on this device.</p>' : ''}
        <h2 class="h-l">${up.length ? 'Upcoming trips' : 'Your trips'}</h2>
        ${trips && !trips.length ? `<div class="empty-card"><div class="h-m" style="color:var(--ink);margin-bottom:6px">Where to next?</div>Plan a trip, or open an invite link from a friend.</div>` : ''}
        ${up.length ? `<div class="trip-grid">${up.map(card).join('')}</div>` : ''}
        ${past.length ? `<h2 class="h-l">Past trips</h2><div class="trip-grid">${past.map(card).join('')}</div>` : ''}
      </main>
      <button class="btn black new-fab" data-h="new" style="min-height:56px;border-radius:28px;padding:0 24px;box-shadow:var(--shadow-up)">${ic('plus')}Plan new trip</button>`;
  };
  if (trips) draw();
  loadAccount().then(() => { const b = $('#meBtn'); if (b && WAITING) { b.classList.add('has-badge'); b.dataset.badge = WAITING; } });
  try { trips = (await apiFetch('/api/trips')).trips; LSJ.set('tb:c:trips', trips); } catch (e) { if (!trips) trips = []; offline = !navigator.onLine; if (navigator.onLine) toast(e.message); }
  draw();
  if (showWaitlist.on) return; // the trips request found the account on the waitlist: its screen keeps the taps
  home.onclick = async e => {
    const o = e.target.closest('[data-open]'); if (o) return go('?trip=' + o.dataset.open);
    if (e.target.closest('#fvLink') && NATIVE) { e.preventDefault(); return postNative({ type: 'openFlightView' }); }
    if (e.target.closest('[data-h="new"]')) return newTripSheet();
    if (e.target.closest('#meBtn')) {
      const a = await actionSheet(me.name || me.email, [
        ...(ME_ACCOUNT?.admin ? [{ label: 'Members', icon: 'people', value: 'members', sub: WAITING ? `${WAITING} waiting for approval` : 'Who can use TripBook and FlightView' }] : []),
        { label: 'Join a trip with a link', icon: 'people', value: 'join' },
        { label: 'Appearance', icon: 'layers', value: 'theme' },
        { label: 'Sign out', icon: 'signout', value: 'out' },
        { label: 'Delete account', icon: 'trash', value: 'del', danger: true, sub: 'Removes you and trips only you are on' }]);
      if (a === 'out') signOut();
      if (a === 'members') membersSheet();
      if (a === 'theme') appearanceSheet();
      if (a === 'join') { const v = await askSheet('Join a trip', { text: 'Paste the invite link a tripmate sent you.', placeholder: 'https://…/join/…', inputmode: 'url', ok: 'Join' }); const code = (v || '').trim().split('/').pop(); if (code) go('join/' + code); }
      if (a === 'del') {
        if (!(await confirmSheet('Delete your account?', 'Trips only you are on are deleted. Trips you share stay with your tripmates.', 'Continue', { danger: true }))) return;
        if ((await askSheet('Type DELETE to confirm', { placeholder: 'DELETE', ok: 'Delete account' }))?.trim() !== 'DELETE') return;
        try { await apiFetch('/api/me', { method: 'DELETE' }); toast('Account deleted'); signOut(); } catch (err) { toast(err.message); }
      }
    }
  };
}
/* ---------- the waitlist ---------- */
/* New accounts wait until an admin approves them (server/auth.js). Until then this is all they see. */
let ME_ACCOUNT = LSJ.get('tb:c:me', null), WAITING = 0;
async function loadAccount() {
  try { ME_ACCOUNT = (await apiFetch('/api/me')).user; LSJ.set('tb:c:me', ME_ACCOUNT); } catch { return; }
  if (ME_ACCOUNT?.admin) { try { WAITING = (await apiFetch('/api/admin/members')).members.filter(m => m.status === 'waiting').length; } catch {} }
}
function showWaitlist(status) {
  if (showWaitlist.on) return; showWaitlist.on = true;
  ['#home', '#app', '#signin'].forEach(s => { const el = $(s); if (el) el.hidden = true; });
  const el = $('#home'); el.hidden = false;
  const me = session() || {}, denied = status === 'denied';
  el.innerHTML = `<main class="home waitlist"><div class="wl-card">
      <img src="icon.svg" alt="" class="wl-logo">
      <h1 class="h-l">${denied ? 'No access yet' : 'You’re on the waitlist'}</h1>
      <p>${denied ? 'This account hasn’t been given access to TripBook and FlightView.' : 'Thanks for signing up. TripBook and FlightView are invite-only for now: you’ll get in as soon as your account is approved.'}</p>
      <p class="muted">Signed in as ${esc(me.email || me.name || 'you')}</p>
      <button class="btn black wide" data-wl="check">Check again</button>
      <button class="btn wide" data-wl="out">Sign out</button>
      <button class="link" data-wl="del">Delete my account</button></div></main>`;
  el.onclick = async e => {
    const a = e.target.closest('[data-wl]')?.dataset.wl;
    if (a === 'check') return location.replace(BASE + location.search);
    if (a === 'out') return signOut();
    if (a === 'del' && await confirmSheet('Delete your account?', 'You leave the waitlist, and nothing is kept.', 'Delete account', { danger: true })) { try { await fetch(API + '/api/me', { method: 'DELETE', headers: { Authorization: authHeader() } }); } catch {} signOut(); }
  };
  // Approved while the app was open in the background: let them in when they come back.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    try { const r = await fetch(API + '/api/me', { headers: { Authorization: authHeader() } }); if ((await r.json()).user?.status === 'active') location.replace(BASE + location.search); } catch {}
  });
}
/* From a waitlist alert (the iPhone app's tripbook://members, or ?members=1 on the web): open Members once the account
   is known to be an admin's. */
window.tbOpenMembers = async () => { if (!ME_ACCOUNT?.admin) await loadAccount(); if (ME_ACCOUNT?.admin) membersSheet(); };
/* Admins: who can use the apps. Approve the waiting, decline, or take access away. */
async function membersSheet() {
  let list = [];
  const when = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const row = m => `<div class="mem-row"><span class="av-s">${esc((m.name || m.email || '?').trim()[0].toUpperCase())}</span>
      <span class="mem-who"><b>${esc(m.name || m.email)}</b><small>${esc(m.email)} · joined ${when(m.created)}</small></span>
      <span class="mem-acts">${m.admin ? '<span class="pill-s">Admin</span>'
        : m.status === 'waiting' ? `<button class="btn sm black" data-mem="${m.id}" data-to="active">Approve</button><button class="btn sm" data-mem="${m.id}" data-to="denied">Decline</button>`
        : m.status === 'active' ? `<button class="btn sm" data-mem="${m.id}" data-to="denied">Remove</button>`
        : `<button class="btn sm black" data-mem="${m.id}" data-to="active">Approve</button>`}</span></div>`;
  const section = (title, ms, empty) => `<h3 class="mem-h">${title}${ms.length ? ` <span class="muted">${ms.length}</span>` : ''}</h3>${ms.length ? ms.map(row).join('') : `<p class="muted mem-empty">${empty}</p>`}`;
  const html = () => section('Waiting for approval', list.filter(m => m.status === 'waiting'), 'Nobody is waiting.')
    + section('Members', list.filter(m => m.status === 'active'), 'No members yet.')
    + (list.some(m => m.status === 'denied') ? section('Declined', list.filter(m => m.status === 'denied'), '') : '');
  openSheet({ title: 'Members', body: '<div id="memList"><p class="muted">Loading…</p></div>', mount: async api => {
    const box = api.el.querySelector('#memList');
    const load = async () => { try { list = (await apiFetch('/api/admin/members')).members; box.innerHTML = html(); WAITING = list.filter(m => m.status === 'waiting').length; } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; } };
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-mem]'); if (!b) return;
      const m = list.find(x => String(x.id) === b.dataset.mem), to = b.dataset.to;
      if (to === 'denied' && m.status === 'active' && !(await confirmSheet(`Remove ${m.name || m.email}'s access?`, "Their trips and flights stay, but they can't open the apps until you approve them again.", 'Remove access', { danger: true }))) return;
      b.disabled = true;
      try { await apiFetch(`/api/admin/members/${m.id}`, { method: 'POST', body: JSON.stringify({ status: to }) }); toast(to === 'active' ? `${m.name || m.email} can use TripBook and FlightView` : to === 'denied' ? 'Access removed' : 'Moved back to the waitlist'); }
      catch (err) { toast(err.message); }
      await load();
    });
    await load();
  } });
}
function newTripSheet() {
  const d0 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), d1 = new Date(Date.now() + 34 * 864e5).toISOString().slice(0, 10);
  openSheet({ title: 'New trip', left: 'Cancel', right: 'Create',
    body: `<form id="newTrip"><label class="form-row"><span>Where to?</span><input class="field" name="title" placeholder="Lisbon and Porto" maxlength="120" required autofocus></label>
      <div class="form-grid"><label class="form-row"><span>Start</span><input class="field" type="date" name="start" value="${d0}" required></label>
      <label class="form-row"><span>End</span><input class="field" type="date" name="end" value="${d1}" required></label></div>
      <p class="t-foot muted">You can change the dates later. Invite tripmates once it's created.</p><button hidden></button></form>`,
    onRight: api => api.el.querySelector('form').requestSubmit(),
    mount: api => api.el.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      try { const { id } = await apiFetch('/api/trips', { method: 'POST', body: JSON.stringify({ title: f.get('title'), start: f.get('start'), end: f.get('end') }) }); go('?trip=' + id); }
      catch (err) { toast(err.message); }
    } });
}

/* ---------- invites ---------- */
async function showJoin(code) {
  const home = $('#home'); home.hidden = false;
  home.innerHTML = '<main class="home" style="padding-top:calc(60px + var(--safe-t))"><p class="muted">Opening invite…</p></main>';
  try {
    const inv = await apiFetch('/api/invites/' + code);
    if (inv.member) { LS.del('tb:join'); return go('?trip=' + inv.id); }
    home.innerHTML = `<main class="home" style="padding-top:calc(40px + var(--safe-t));max-width:460px">
      <div class="trip-card" style="cursor:default"><div class="trip-pic"><div class="sk">${routeSketch([], 'var(--coral)', 400, 196)}</div></div>
        <div class="trip-meta"><div><div class="h-m">${esc(inv.title)}</div><div class="t-sub">${fmtRange(inv.start, inv.end)}</div></div></div></div>
      <p style="margin:22px 4px">${esc(inv.invitedBy || 'A tripmate')} invited you to plan this trip together${inv.role === 'viewer' ? '. You’ll be able to see everything but not make changes' : ''}.</p>
      <button class="btn black wide" id="joinYes">Join trip</button>
      <button class="btn wide" id="joinNo" style="margin-top:10px">Not now</button></main>`;
    $('#joinNo').onclick = () => { LS.del('tb:join'); go(); };
    $('#joinYes').onclick = async () => { try { const r = await apiFetch(`/api/invites/${code}/accept`, { method: 'POST' }); LS.del('tb:join'); go('?trip=' + r.id); } catch (e) { toast(e.message); } };
  } catch (e) { LS.del('tb:join'); home.innerHTML = `<main class="home" style="padding-top:calc(60px + var(--safe-t))"><div class="empty-card" style="margin-bottom:14px"><div class="h-m" style="color:var(--ink)">This invite can’t be opened</div>${esc(e.message)}</div><button class="btn wide" onclick="go()">Back to trips</button></main>`; }
}

/* ---------- open a trip ---------- */
async function openTrip(id) {
  let t = LSJ.get('tb:c:trip:' + id, null);
  try { t = await apiFetch('/api/trips/' + id); LSJ.set('tb:c:trip:' + id, t); }
  catch (e) { if (!t) { toast(e.message); return showHome(); } }
  const me = session();
  window.TRIP = t.trip; window.TRIP_ID = id; window.ROLE = t.role; window.MEMBERS = t.members; window.ME_ID = t.me?.id;
  window.ME = t.me?.name || me.name || (me.email || '').split('@')[0];
  document.body.classList.toggle('readonly', t.role === 'viewer');
  $('#app').hidden = false;
  document.title = t.trip.title + ' · TripBook';
  postNative({ type: 'unlocked' });
  startApp();
}

addEventListener('DOMContentLoaded', () => {
  // Google sign-in on the web returns here with #token=…
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('token')) { saveSession({ token: h.get('token'), email: h.get('email'), name: h.get('name') }); history.replaceState(null, '', location.pathname + location.search); }
  else if (h.get('error')) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => window.tbSignInError(h.get('error')), 0); }
  const m = location.pathname.match(/\/join\/([a-f0-9]{8,40})/); if (m) { LS.set('tb:join', m[1]); history.replaceState(null, '', BASE); }
  if (!NATIVE && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register(BASE + 'sw.js', { scope: BASE }).catch(() => {});
  if (!session()) return HOSTED ? location.replace('/travel/?next=tripbook') : showSignIn();
  const join = LS.get('tb:join'); if (join) return showJoin(join);
  const trip = new URLSearchParams(location.search).get('trip');
  if (trip && /^[a-f0-9]{8,32}$/.test(trip)) return openTrip(trip);
  showHome();
  if (new URLSearchParams(location.search).get('members')) { history.replaceState(null, '', location.pathname); window.tbOpenMembers(); }
});
