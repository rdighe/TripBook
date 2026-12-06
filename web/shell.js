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
   name the place, then Google Places). Each place's candidates are cached on the device (CANDS, misses included); PHOTOS
   holds the one to show, after the trip's choices (a removed photo, or another candidate: E.photoPicks, set by app.js). */
const CANDS = LSJ.get('tb:photos6', {}), PHOTOS = {};
/* A place with no photo anywhere is asked about again after a day (CANDS_MISS: when it was last missed), so a place you
   add gets one as soon as one turns up instead of being remembered as photo-less for good. */
const CANDS_MISS = LSJ.get('tb:photos6-miss', {});
for (const k of Object.keys(CANDS)) if (!CANDS[k]?.length && Date.now() - (CANDS_MISS[k] || 0) > 864e5) { delete CANDS[k]; delete CANDS_MISS[k]; }
// Google's photo addresses expire: a place with one is asked about again after six days.
for (const k of Object.keys(CANDS)) if (CANDS[k]?.some(p => p.from === 'google' && Date.now() - (p.at || 0) > 6 * 864e5)) delete CANDS[k];
let PHOTO_PICKS = {};
/* A photo a tripmate added themselves is one of the trip's files ({file: '/api/trips/<id>/files/<fid>'} in the pick); it
   needs the session to fetch, so it is shown from a blob: URL (PICK_SRC) once loaded. */
const PICK_SRC = {}, PICK_LOAD = {};
function pickFileSrc(path) {
  if (PICK_SRC[path]) return Promise.resolve(PICK_SRC[path]);
  return (PICK_LOAD[path] ||= fetch(API + path, { headers: { Authorization: authHeader() } }).then(r => { if (!r.ok) throw r.status; return r.blob(); })
    .then(b => (PICK_SRC[path] = URL.createObjectURL(b))).catch(() => { delete PICK_LOAD[path]; return null; }));
}
const choosePhoto = k => {
  const pk = PHOTO_PICKS[k];
  if (pk?.file && !pk.hide) return PICK_SRC[pk.file] ? { src: PICK_SRC[pk.file], file: pk.file, credit: pk.byName ? `added by ${pk.byName}` : '' } : undefined;
  const l = CANDS[k]; if (!l) return undefined; return pk?.hide || !l.length ? null : l[(pk?.n || 0) % l.length];
};
function setPhotoPicks(p) {
  PHOTO_PICKS = p || {};
  for (const k of new Set([...Object.keys(CANDS), ...Object.keys(PHOTO_PICKS)])) { const v = choosePhoto(k); if (v === undefined) delete PHOTOS[k]; else PHOTOS[k] = v; }
}
setPhotoPicks({});
const photoQ = []; let photoBusy = 0;
const photoKey = (name, near) => `${name.toLowerCase()}@${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}`;
function wikiPhoto(name, near, size = 400) {
  const k = photoKey(name, near), pk = PHOTO_PICKS[k];
  if (pk?.file && !pk.hide) return pickFileSrc(pk.file).then(() => { const v = choosePhoto(k); if (v) PHOTOS[k] = v; return v || null; });
  if (k in CANDS) return Promise.resolve(PHOTOS[k]);
  return new Promise(res => { photoQ.push({ k, name, near, size, res }); pumpPhotos(); });
}
function pumpPhotos() {
  while (photoBusy < 3 && photoQ.length && navigator.onLine) {
    const job = photoQ.shift(); photoBusy++;
    if (job.k in CANDS) { job.res(PHOTOS[job.k]); photoBusy--; continue; }
    fetch(`${API}/api/place-photo?q=${encodeURIComponent(job.name)}${job.near ? `&lat=${job.near.lat.toFixed(4)}&lng=${job.near.lng.toFixed(4)}` : ''}`, { headers: { Authorization: authHeader() } }).then(r => { if (!r.ok) throw r.status; return r.json(); }).then(j => {
      if (j.retry) return job.res(null); // a source failed: not "no photo", ask again next time
      CANDS[job.k] = j.photos || (j.photo ? [j.photo] : []); PHOTOS[job.k] = choosePhoto(job.k);
      if (!CANDS[job.k].length) { CANDS_MISS[job.k] = Date.now(); LSJ.set('tb:photos6-miss', CANDS_MISS); }
      LSJ.set('tb:photos6', CANDS); job.res(PHOTOS[job.k]);
    }).catch(() => job.res(null)).finally(() => { photoBusy--; setTimeout(pumpPhotos, 120); });
  }
}
/* A Wikimedia photo at another width. Wikimedia only serves its standard widths (any other is an error), so round up to one. */
const WIKI_WIDTHS = [60, 120, 250, 330, 500, 960, 1280, 1920];
const bigger = (src, w) => src && /\/\d+px-/.test(src) ? src.replace(/\/(\d+)px-/, `/${WIKI_WIDTHS.find(x => x >= w) || 1920}px-`) : src;

/* Sheets: iOS-style bottom sheets with a grabber, Cancel/Done slots, swipe-free close by tapping the scrim. */
const closeSheets = () => document.querySelectorAll('.sheet-bg').forEach(s => s.remove());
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

/* AI agents connected to TripBook and FlightView over MCP (server/mcp/): how to connect one, and the ones connected.
   Claude takes an install link that opens its "Add custom connector" dialog with the name and address filled in; ChatGPT
   has no such link, so its button opens its Apps & Connectors settings and the steps say what to paste. */
const MCP_URL = 'https://mcp.foodscape.blog/mcp';
const CLAUDE_ADD = u => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('TripBook & FlightView')}&connectorUrl=${encodeURIComponent(u)}`;
const CHATGPT_ADD = 'https://chatgpt.com/#settings/Connectors';
const CLAUDE_APP = u => 'claude://' + CLAUDE_ADD(u).slice('https://'.length);
/* Open Claude or ChatGPT in its installed app when there is one.
   - Phones and tablets, and the iPhone apps' web views: an ordinary tap on the https link. Claude's app claims
     claude.ai/customize/connectors?modal=add-custom-connector as a universal link, so iOS opens the app when it's
     installed and the browser when it isn't. ChatGPT creates custom connectors on its website only, so its link
     isn't one its app claims and opens in the browser.
   - Computers: Claude Desktop answers claude:// links (claude://claude.ai/<path> opens that claude.ai page in the
     app). Try it first; if the page hasn't lost focus to the app's prompt or the app within 1.5 s, there's no app, so
     open claude.ai instead. Not in Safari, which shows an error page for a link no app answers. */
const TOUCH_DEVICE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const DESKTOP_SAFARI = !TOUCH_DEVICE && /Safari\//.test(navigator.userAgent) && !/Chrome\/|Chromium\/|Edg\/|Firefox\/|OPR\//.test(navigator.userAgent);
/* A new tab, without a handle back to this page; this page itself when a new tab can't open. */
const openTab = u => { const w = window.open(u, '_blank'); if (w) w.opener = null; else location.assign(u); };
function openAgentLink(e, a) {
  e.preventDefault();
  if (NATIVE || TOUCH_DEVICE) { location.href = a.href; return; }
  if (!a.dataset.app || DESKTOP_SAFARI) { openTab(a.href); return; }
  let left = false;
  const gone = () => { left = true; };
  addEventListener('blur', gone); document.addEventListener('visibilitychange', gone);
  location.href = a.dataset.app;
  setTimeout(() => {
    removeEventListener('blur', gone); document.removeEventListener('visibilitychange', gone);
    if (!left) openTab(a.href);
  }, 1500);
}
function agentHowTo(url = MCP_URL) {
  return `<p class="t-sub" style="margin:0 2px 14px">Ask Claude or ChatGPT about your plans (“when do we land in Lisbon?”), or forward it a booking email and have it add the reservation and flights for you.</p>
    <div style="display:grid;gap:10px;margin:0 0 14px">
      <a class="btn black" data-ext data-app="${esc(CLAUDE_APP(url))}" href="${esc(CLAUDE_ADD(url))}" target="_blank" rel="noopener" style="min-height:48px">${ic('sparkle')}Add to Claude</a>
      <a class="btn" data-ext href="${CHATGPT_ADD}" target="_blank" rel="noopener" style="min-height:48px">${ic('sparkle')}Add to ChatGPT</a>
    </div>
    <ol class="t-sub" style="margin:0 0 14px;padding-left:22px;display:grid;gap:6px">
      <li><b>Claude:</b> the button opens Claude’s “Add custom connector” with everything filled in. Tap Add, then Connect.</li>
      <li><b>ChatGPT:</b> in Apps &amp; Connectors, turn on Developer mode under Advanced settings, choose Create, and paste the address below (authentication: OAuth).</li>
      <li><b>Any other AI app</b> that connects to MCP servers: add a custom connector with this address.</li>
      <li>Sign in with your TripBook account and choose what it may do: read, add, and change and delete.</li>
    </ol>
    <div style="display:flex;gap:8px;align-items:center;margin:0 0 14px"><input class="field" readonly data-agent-url value="${esc(url)}" style="flex:1"><button type="button" class="btn sm" data-agent-copy>Copy</button></div>
    <p class="t-foot muted" style="margin:0 2px 16px">An agent changes or deletes things only when you ask it to, and only if you let it when connecting. What it adds or changes shows as done by your agent in the trip’s activity. Disconnect it any time under Connect your AI assistant in your account menu.</p>`;
}
/* Copy, and the Claude and ChatGPT buttons (openAgentLink), in a sheet that shows agentHowTo. */
async function agentHowToClick(e, root) {
  const ext = e.target.closest('[data-ext]');
  if (ext) { openAgentLink(e, ext); return true; }
  const cp = e.target.closest('[data-agent-copy]'); if (!cp) return !!ext;
  e.stopPropagation(); const v = root.querySelector('[data-agent-url]').value;
  try { await navigator.clipboard.writeText(v); toast('Address copied'); } catch { askSheet('Copy this address', { value: v, readonly: true }); }
  return true;
}
function agentsSheet() {
  const when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  openSheet({ title: 'Connect your AI assistant', body: '<p class="muted">Loading…</p>', mount: async api => {
    const draw = async () => {
      let r; try { r = await apiFetch('/api/me/agents'); } catch (e) { return api.set(agentHowTo() + `<p class="muted">${esc(e.message)}</p>`); }
      api.set(`${agentHowTo(r.url || MCP_URL)}
        <h3 class="h-s" style="margin:4px 2px 8px">Connected</h3>
        ${r.agents.length ? `<div class="menu-list">${r.agents.map(g => `<div class="menu-item" style="cursor:default">${ic('sparkle')}<span>${esc(g.name)}<small>${g.canEdit ? 'Can read, add and change' : g.canAdd ? 'Can read and add' : 'Can read'} · connected ${esc(when(g.connected))}</small></span><button type="button" class="btn sm danger" data-agent-off="${esc(g.id)}" data-agent-name="${esc(g.name)}">Disconnect</button></div>`).join('')}</div>`
          : '<p class="muted" style="margin:0 2px">No agents connected yet.</p>'}`);
    };
    api.el.addEventListener('click', async e => {
      if (await agentHowToClick(e, api.el)) return;
      const off = e.target.closest('[data-agent-off]'); if (!off) return; e.stopPropagation();
      if (!(await confirmSheet(`Disconnect ${off.dataset.agentName}?`, 'It can no longer read or add to your trips and flights. What it added stays.', 'Disconnect', { danger: true }))) return;
      try { await apiFetch(`/api/me/agents/${encodeURIComponent(off.dataset.agentOff)}`, { method: 'DELETE' }); toast('Disconnected'); draw(); } catch (err) { toast(err.message); }
    });
    draw();
  } });
}
/* Shown once, the first time someone signed in opens TripBook here (and kept when they sign out). */
const AGENTS_INTRO = 'tb:agents-intro';
function agentsIntro() {
  if (LS.get(AGENTS_INTRO)) return;
  LS.set(AGENTS_INTRO, '1');
  openSheet({ title: 'New: use TripBook from your AI', left: 'Not now', body: agentHowTo(), mount: api => api.el.addEventListener('click', e => agentHowToClick(e, api.el)) });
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
/* Signing out leaves nothing personal behind on a shared computer: the session (shared with FlightView on
   foodscape.blog), cached trips and flights, each trip's local copy, and the offline tickets, files and map tiles.
   Only the theme choice stays. */
function signOut() {
  try { for (const k of Object.keys(localStorage)) if (/^(tb|fv):/.test(k) && !/:(theme|agents-intro)$/.test(k)) localStorage.removeItem(k); } catch {}
  const leave = () => location.replace(HOSTED ? '/travel/' : BASE);
  const wipe = typeof caches === 'undefined' ? Promise.resolve() : Promise.all(['tb-docs', 'tb-tiles', 'fv-tiles'].map(c => caches.delete(c).catch(() => {})));
  Promise.race([wipe, new Promise(r => setTimeout(r, 1500))]).then(leave, leave);
}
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
      <details class="review-signin" style="margin-top:14px;font-size:14px"><summary style="cursor:pointer;opacity:.75">App Review sign-in</summary>
        <form id="reviewForm" style="display:grid;gap:8px;margin-top:10px">
          <input class="field" name="email" type="email" placeholder="Email" autocomplete="username" autocapitalize="none" required>
          <input class="field" name="password" type="password" placeholder="Password" autocomplete="current-password" required>
          <button class="sso" type="submit">Sign in</button></form></details>
    </main>`;
  $('#googleBtn').onclick = () => {
    if (NATIVE) return postNative({ type: 'signin', provider: 'google' });
    location.href = API + '/api/auth/google/start?redirect=' + encodeURIComponent(location.origin + BASE + location.search);
  };
  $('#appleBtn')?.addEventListener('click', () => postNative({ type: 'signin', provider: 'apple' }));
  $('#reviewForm').onsubmit = async e => {
    e.preventDefault(); const f = e.target, btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await fetch(API + '/api/auth/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.email.value, password: f.password.value }) });
      const b = await r.json().catch(() => ({})); if (!r.ok || !b.token) throw new Error(b.error || 'Sign-in failed; try again');
      window.tbSignedIn(b);
    } catch (err) { window.tbSignInError(err.message); btn.disabled = false; }
  };
}

/* ---------- Trips home ---------- */
/* The luggage-tag mark (app/assets/tripbook.icon: tag, label and wordmark), without the app icon's tile. */
const TB_MARK = '<svg class="brand-mark" viewBox="8 8 324 204" aria-hidden="true" focusable="false"><path d="M10 70 L70 10 H320 a10 10 0 0 1 10 10 V200 a10 10 0 0 1 -10 10 H70 L10 150 Z M34 110 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0 Z" fill="#D9472F" fill-rule="evenodd"/><rect x="92" y="40" width="216" height="140" rx="6" fill="#fff"/><path d="M126.56 118.43Q125.4 118.43 124.67 117.68Q123.94 116.94 123.94 115.78V105.65H118.94V101.57H123.94V94.63H128.23V101.57H134.31V105.65H128.23V113.33Q128.23 114.35 129.14 114.35H133.7V118.43ZM139 118.43V114.35H142.47V105.65H139.41V101.57H146.55V104.02H147.16Q147.64 102.62 148.8 101.86Q149.95 101.09 151.52 101.09Q154.03 101.09 155.56 102.67Q157.09 104.25 157.09 107.48V108.23L152.67 108.64V108.16Q152.67 106.77 151.96 105.94Q151.24 105.1 149.82 105.1Q148.39 105.1 147.57 106.09Q146.76 107.08 146.76 108.91V114.35H150.63V118.43ZM169.16 99.8Q167.84 99.8 166.88 98.87Q165.93 97.93 165.93 96.57Q165.93 95.21 166.88 94.28Q167.84 93.34 169.16 93.34Q170.49 93.34 171.44 94.28Q172.39 95.21 172.39 96.57Q172.39 97.93 171.44 98.87Q170.49 99.8 169.16 99.8ZM161.34 118.43V114.35H167.05V105.65H161.75V101.57H171.34V114.35H176.23V118.43ZM180.96 125.23V101.57H185.24V104.02H185.86Q186.54 102.62 187.84 101.86Q189.15 101.09 191.13 101.09Q193.13 101.09 194.8 102.11Q196.46 103.13 197.48 105.05Q198.5 106.97 198.5 109.69V110.31Q198.5 113.06 197.52 114.98Q196.53 116.9 194.87 117.91Q193.2 118.91 191.13 118.91Q188.85 118.91 187.64 118.01Q186.43 117.11 185.86 115.98H185.24V125.23ZM189.73 114.83Q191.74 114.83 192.98 113.57Q194.22 112.31 194.22 110.2V109.8Q194.22 107.69 192.98 106.43Q191.74 105.17 189.73 105.17Q187.76 105.17 186.5 106.45Q185.24 107.72 185.24 109.8V110.2Q185.24 112.28 186.5 113.55Q187.76 114.83 189.73 114.83ZM212.1 118.91Q209.83 118.91 208.62 118.01Q207.41 117.11 206.83 115.98H206.22V118.43H201.94V94.63H206.22V104.02H206.83Q207.51 102.62 208.82 101.86Q210.13 101.09 212.1 101.09Q214.11 101.09 215.78 102.11Q217.44 103.13 218.46 105.05Q219.48 106.97 219.48 109.69V110.31Q219.48 113.06 218.5 114.98Q217.51 116.9 215.84 117.91Q214.18 118.91 212.1 118.91ZM210.71 114.83Q212.72 114.83 213.96 113.57Q215.2 112.31 215.2 110.2V109.8Q215.2 107.69 213.96 106.43Q212.72 105.17 210.71 105.17Q208.74 105.17 207.48 106.45Q206.22 107.72 206.22 109.8V110.2Q206.22 112.28 207.48 113.55Q208.74 114.83 210.71 114.83ZM231.21 118.91Q228.9 118.91 226.89 117.89Q224.89 116.87 223.66 114.93Q222.44 112.99 222.44 110.2V109.8Q222.44 107.04 223.66 105.09Q224.89 103.13 226.89 102.11Q228.9 101.09 231.21 101.09Q233.52 101.09 235.53 102.11Q237.54 103.13 238.76 105.09Q239.98 107.04 239.98 109.8V110.2Q239.98 112.99 238.76 114.93Q237.54 116.87 235.53 117.89Q233.52 118.91 231.21 118.91ZM231.21 114.83Q233.08 114.83 234.39 113.62Q235.7 112.41 235.7 110.34V109.66Q235.7 107.55 234.39 106.36Q233.08 105.17 231.21 105.17Q229.34 105.17 228.03 106.36Q226.72 107.55 226.72 109.66V110.34Q226.72 112.41 228.03 113.62Q229.34 114.83 231.21 114.83ZM252.02 118.91Q249.71 118.91 247.7 117.89Q245.7 116.87 244.47 114.93Q243.25 112.99 243.25 110.2V109.8Q243.25 107.04 244.47 105.09Q245.7 103.13 247.7 102.11Q249.71 101.09 252.02 101.09Q254.33 101.09 256.34 102.11Q258.34 103.13 259.57 105.09Q260.79 107.04 260.79 109.8V110.2Q260.79 112.99 259.57 114.93Q258.34 116.87 256.34 117.89Q254.33 118.91 252.02 118.91ZM252.02 114.83Q253.89 114.83 255.2 113.62Q256.51 112.41 256.51 110.34V109.66Q256.51 107.55 255.2 106.36Q253.89 105.17 252.02 105.17Q250.15 105.17 248.84 106.36Q247.53 107.55 247.53 109.66V110.34Q247.53 112.41 248.84 113.62Q250.15 114.83 252.02 114.83ZM266.44 118.43V94.63H270.72V107.76H271.54L276.02 101.57H280.72V101.77L275.28 109.49V110.1L281.26 118.23V118.43H276.36L271.54 111.84H270.72V118.43Z" fill="#D9472F"/></svg>';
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
        <div class="home-top"><span class="brand">${TB_MARK}TripBook</span><span class="top-actions"><a class="fv-pill" id="fvLink" href="${HOSTED ? '/travel/flightview/' : FV_SERVER + '/'}" aria-label="Go to FlightView">GO TO FLIGHTVIEW<span aria-hidden="true">→</span></a><button class="icon-btn" id="meBtn" aria-label="Account">${avatar(me)}</button></span></div>
        ${offline ? '<p class="t-sub muted">Offline. Showing the trips saved on this device.</p>' : ''}
        <h2 class="h-l">${up.length ? 'Upcoming trips' : 'Your trips'}</h2>
        ${trips && !trips.length ? `<div class="empty-card"><div class="h-m" style="color:var(--ink);margin-bottom:6px">Where to next?</div>Plan a trip, or open an invite link from a friend.</div>` : ''}
        ${up.length ? `<div class="trip-grid">${up.map(card).join('')}</div>` : ''}
        ${past.length ? `<h2 class="h-l">Past trips</h2><div class="trip-grid">${past.map(card).join('')}</div>` : ''}
        <button type="button" class="empty-card agent-card" data-h="agents" style="display:flex;gap:12px;align-items:center;width:100%;text-align:left;margin-top:24px;cursor:pointer;font:inherit">${ic('sparkle')}<span style="flex:1"><span class="h-m" style="display:block;color:var(--ink)">Connect your AI assistant</span>Ask Claude or ChatGPT about your trips, or have it add bookings from your emails.</span><span aria-hidden="true">→</span></button>
      </main>
      <button class="btn black new-fab" data-h="new" style="min-height:56px;border-radius:28px;padding:0 24px;box-shadow:var(--shadow-up)">${ic('plus')}Plan new trip</button>`;
  };
  if (trips) draw();
  loadAccount().then(() => { const b = $('#meBtn'); if (b && WAITING) { b.classList.add('has-badge'); b.dataset.badge = WAITING; } });
  try { trips = (await apiFetch('/api/trips')).trips; LSJ.set('tb:c:trips', trips); } catch (e) { if (!trips) trips = []; offline = !navigator.onLine; if (navigator.onLine) toast(e.message); }
  draw();
  if (showWaitlist.on) return; // the trips request found the account on the waitlist: its screen keeps the taps
  if (!NATIVE) agentsIntro(); // the iPhone app shows its own
  home.onclick = async e => {
    const o = e.target.closest('[data-open]'); if (o) return go('?trip=' + o.dataset.open);
    if (e.target.closest('#fvLink') && NATIVE) { e.preventDefault(); return postNative({ type: 'openFlightView' }); }
    if (e.target.closest('[data-h="new"]')) return newTripSheet();
    if (e.target.closest('[data-h="agents"]')) return agentsSheet();
    if (e.target.closest('#meBtn')) {
      const a = await actionSheet(me.name || me.email, [
        ...(ME_ACCOUNT?.admin ? [{ label: 'Members', icon: 'people', value: 'members', sub: WAITING ? `${WAITING} waiting for approval` : 'Who can use TripBook and FlightView' }] : []),
        { label: 'Connect your AI assistant', icon: 'sparkle', value: 'agents', sub: 'Use your trips and flights from Claude or ChatGPT' },
        { label: 'Join a trip with a link', icon: 'people', value: 'join' },
        { label: 'Appearance', icon: 'layers', value: 'theme' },
        { label: 'Sign out', icon: 'signout', value: 'out' },
        { label: 'Sign out everywhere', icon: 'signout', value: 'outall', sub: 'Every phone and browser, TripBook and FlightView' },
        { label: 'Delete account', icon: 'trash', value: 'del', danger: true, sub: 'Removes you and trips only you are on' }]);
      if (a === 'out') signOut();
      if (a === 'agents') agentsSheet();
      if (a === 'outall') {
        if (!(await confirmSheet('Sign out everywhere?', 'Sign out of TripBook and FlightView on every phone and browser, including this one.', 'Sign out everywhere'))) return;
        try { await apiFetch('/api/me/signout-all', { method: 'POST' }); signOut(); } catch (err) { toast(err.message); }
      }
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
