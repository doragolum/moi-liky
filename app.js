import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js';

const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const DEFAULT_MEDS = [
  { name: 'Глікопіроніум', dose_label: '2–3 таблетки', dose_options: [2, 3], kind: 'daily', plan_time: '09:30', window_label: '9:00–10:00', note: 'за 2 год до їжі', color: '#e6a700', sort: 1 },
  { name: 'Золофт', dose_label: '2 × 50 мг', kind: 'daily', plan_time: '11:00', note: 'після їжі', color: '#3fa3e0', sort: 2 },
  { name: 'Лактінет', dose_label: '1 таблетка', kind: 'daily', plan_time: '22:00', note: 'щодня в один час', color: '#e66aa8', sort: 3 },
  { name: 'Мунджаро', dose_label: '1 укол', kind: 'weekly', weekday: 6, plan_time: '22:00', note: 'ін’єкція', color: '#6c5ce7', track_sites: true, sort: 4 }
];
const SITES = ['Стегно праве', 'Стегно ліве', 'Живіт праворуч', 'Живіт ліворуч'];
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const WD_FULL = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'];

const S = {
  user: null, meds: [], intakes: new Map(), settings: null,
  view: 'today', month: null, sel: null, sheet: null, quick: null, toast: null, loading: true
};

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const todayStr = () => ymd(new Date());
const addMin = (hhmm, mins) => { const [h, m] = hhmm.split(':').map(Number); const x = new Date(); x.setHours(h, m + mins, 0, 0); return hm(x); };
const k = (medId, day) => `${medId}|${day}`;
const WD_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const activeMeds = () => S.meds.filter((m) => m.active);
const wdays = (m) => m.weekdays?.length ? m.weekdays : (m.weekday != null ? [m.weekday] : []);
function dueOn(m, s) {
  if (!m.active) return false;
  if (m.start_date && s < m.start_date) return false;
  if (m.kind === 'daily') return true;
  const d = parseYmd(s);
  if (m.kind === 'weekly') return wdays(m).includes(d.getDay());
  if (m.kind === 'interval') {
    const st = m.start_date || s; if (s < st) return false;
    const diff = Math.round((d - parseYmd(st)) / 86400000); return diff % (m.interval_days || 1) === 0;
  }
  return false;
}
// що показувати/рахувати в цей день: заплановане + те, що відмічено, хоч і не за планом
const dayMeds = (s) => S.meds.filter((m) => dueOn(m, s) || S.intakes.get(k(m.id, s)));
function nextDue(m, from = todayStr()) {
  const d = parseYmd(from);
  for (let i = 0; i < 400; i++) { const s = ymd(d); if (dueOn(m, s)) return { day: s, until: i }; d.setDate(d.getDate() + 1); }
  return null;
}
function sinceLabel(start) {
  if (!start) return '';
  const today = todayStr();
  if (start > today) { const d = Math.round((parseYmd(start) - parseYmd(today)) / 86400000); return d === 1 ? 'старт завтра' : `старт через ${d} дн.`; }
  const a = parseYmd(start), b = parseYmd(today);
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months--;
  const anchor = new Date(a); anchor.setMonth(a.getMonth() + months);
  const days = Math.round((b - anchor) / 86400000);
  if (months <= 0) return days === 0 ? 'старт сьогодні' : `приймаю ${days + 1} дн.`;
  const y = Math.floor(months / 12), mo = months % 12;
  return 'приймаю ' + [y ? `${y} р.` : '', mo ? `${mo} міс.` : '', days ? `${days} дн.` : ''].filter(Boolean).join(' ');
}
function schedLabel(m) {
  if (m.kind === 'daily') return 'щодня';
  if (m.kind === 'weekly') { const w = wdays(m); return w.length === 7 ? 'щодня' : [1, 2, 3, 4, 5, 6, 0].filter((x) => w.includes(x)).map((x) => WD_SHORT[x]).join(', '); }
  if (m.kind === 'interval') return `кожні ${m.interval_days} дн.`;
  return '';
}
const planHM = (m) => (m.plan_time || '').slice(0, 5);
const fmtDay = (s, opts) => parseYmd(s).toLocaleDateString('uk-UA', opts);

const ICON_PILL = (c) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 20.5 3.5 13.5a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7Z"/><path d="m8.5 8.5 7 7"/></svg>`;
const ICON_SYR = (c) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/><path d="m14 4 6 6"/></svg>`;
const ICON_CHECK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
const tint = (hex) => hex + '22';

// ---------- data ----------
async function loadAll() {
  const [{ data: meds, error: e1 }, { data: ints, error: e2 }, { data: st }] = await Promise.all([
    sb.from('meds').select('*').order('sort'),
    sb.from('intakes').select('*').order('day', { ascending: false }).limit(3000),
    sb.from('settings').select('*').maybeSingle()
  ]);
  if (e1 || e2) throw e1 || e2;
  S.meds = meds || [];
  S.intakes = new Map((ints || []).map((r) => [k(r.med_id, r.day), r]));
  S.settings = st;
  await Promise.all([loadMj(), loadCare(), loadDoses()]);
}

async function ensureSeed() {
  const { data: st } = await sb.from('settings').select('*').maybeSingle();
  if (!st) await sb.from('settings').insert({});
  const { count } = await sb.from('meds').select('id', { count: 'exact', head: true });
  if (!count) {
    const base = { dose_options: null, weekday: null, window_label: null, note: null, track_sites: false };
    const { error } = await sb.from('meds').insert(DEFAULT_MEDS.map((m) => ({ ...base, ...m })));
    if (error) throw error;
  }
}

// ---- офлайн-черга: відмітки зберігаються на телефоні й надсилаються, коли зʼявиться інтернет ----
const QKEY = 'moi-liky-queue';
const isNetErr = (e) => !navigator.onLine || /fetch|network|load failed/i.test(e?.message || '');
const qGet = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch (_) { return []; } };
const qSet = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (_) {} };
function enqueue(op) { const q = qGet().filter((x) => !(op.key && x.key === op.key)); q.push(op); qSet(q); }
let flushing = false;
async function flushQueue() {
  if (flushing || !S.user || !navigator.onLine) return; const q = qGet(); if (!q.length) return;
  flushing = true; const rest = [];
  for (const op of q) {
    let error;
    if (op.t === 'intake') ({ error } = await sb.from('intakes').upsert(op.row, { onConflict: 'med_id,day' }));
    else if (op.t === 'intake-del') ({ error } = await sb.from('intakes').delete().eq('med_id', op.med_id).eq('day', op.day));
    else if (op.t === 'water') ({ error } = await sb.from('water_logs').insert(op.row));
    if (error && isNetErr(error)) rest.push(op);
  }
  qSet(rest); flushing = false;
  if (rest.length < q.length) { toast('Офлайн-відмітки надіслано'); lastLoad = 0; refresh(); }
}
window.addEventListener('online', flushQueue);

async function saveIntake(med, day, patch) {
  const row = { med_id: med.id, day, source: 'app', ...patch };
  const prev = S.intakes.get(k(med.id, day));
  S.intakes.set(k(med.id, day), { ...(prev || {}), ...row });
  render();
  const { data, error } = await sb.from('intakes').upsert(row, { onConflict: 'med_id,day' }).select().single();
  if (error && isNetErr(error)) { enqueue({ t: 'intake', key: k(med.id, day), row }); toast('Немає інтернету — збережу, щойно зʼявиться'); return; }
  if (error) { toast('Не вдалося зберегти: ' + error.message); if (prev) S.intakes.set(k(med.id, day), prev); else S.intakes.delete(k(med.id, day)); render(); return; }
  S.intakes.set(k(med.id, day), data);
  render();
}

// змінити лише зону записаного уколу: час, доза, коментар і джерело лишаються
async function fixSite(m, r, site) {
  const old = r.site; const row = (z) => ({ status: r.status, taken_at: r.taken_at, dose: r.dose ?? null, dose_mg: r.dose_mg ?? null, note: r.note ?? null, source: r.source, site: z });
  if (S.sheet?.day === r.day) S.sheet.site = site;
  await saveIntake(m, r.day, row(site));
  if (S.intakes.get(k(m.id, r.day))?.site !== site) return;
  toast(`Зона: ${site.toLowerCase()}`, async () => { S.toast = null; renderToast(); if (S.sheet?.day === r.day) S.sheet.site = old; await saveIntake(m, r.day, row(old)); });
}

async function deleteIntake(med, day) {
  const prev = S.intakes.get(k(med.id, day));
  S.intakes.delete(k(med.id, day));
  render();
  const { error } = await sb.from('intakes').delete().eq('med_id', med.id).eq('day', day);
  if (error && isNetErr(error)) { enqueue({ t: 'intake-del', key: k(med.id, day), med_id: med.id, day }); return prev; }
  if (error) { toast('Не вдалося скасувати'); if (prev) S.intakes.set(k(med.id, day), prev); render(); }
  return prev;
}

function takenAtFor(day, hhmm) {
  const d = parseYmd(day); const [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d.toISOString();
}
const timeOf = (r) => r && r.taken_at ? hm(new Date(r.taken_at)) : '';
// час із днем тижня, якщо зроблено не в запланований день (із запізненням)
const whenOf = (r) => { if (!r?.taken_at) return ''; const d = new Date(r.taken_at); return ymd(d) !== r.day ? `${d.toLocaleDateString('uk-UA', { weekday: 'short' })} ${hm(d)}` : hm(d); };
// пропущена доза, яку ще можна зробити (вікно late_window_days)
function overdue(m) {
  const w = m.late_window_days || 0; if (!w || !m.active || m.kind === 'daily') return null;
  const t = parseYmd(todayStr());
  for (let i = 1; i <= w; i++) {
    const d = new Date(t); d.setDate(t.getDate() - i); const s = ymd(d);
    if (dueOn(m, s)) { if (S.intakes.get(k(m.id, s))) return null; return { day: s, left: w - i }; }
  }
  return null;
}
// скільки днів до наступного планового прийому після сьогодні
function daysToNext(m) { const t = new Date(parseYmd(todayStr())); t.setDate(t.getDate() + 1); const n = nextDue(m, ymd(t)); return n ? n.until + 1 : null; }

// ---------- дози уколу: кожен рядок dose_steps — «з цього дня така доза» (або нова ручка на тій самій дозі) ----------
const MG = [2.5, 5, 7.5, 10, 12.5, 15];
const mgn = (v) => String(Number(v)).replace('.', ',');
const mgs = (v) => mgn(v) + ' мг';
const plural = (n, a, b, c) => { const x = n % 100, y = n % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };
const nInj = (n) => `${n} ${plural(n, 'укол', 'уколи', 'уколів')}`;
async function loadDoses() {
  const { data, error } = await sb.from('dose_steps').select('*').order('start_day');
  if (!error) S.doses = data || [];
}
const stepsOf = (m) => (S.doses || []).filter((d) => d.med_id === m.id).sort((a, b) => a.start_day < b.start_day ? -1 : 1);
function stepOn(m, day) { const st = stepsOf(m); let c = null; for (const d of st) if (d.start_day <= day) c = d; return c || st[0] || null; }
const mgOn = (m, day = todayStr()) => Number(stepOn(m, day)?.dose_mg ?? S.settings?.mj_dose_mg ?? 2.5);
const takenOf = (m) => [...S.intakes.values()].filter((r) => r.med_id === m.id && r.status === 'taken').sort((a, b) => a.day < b.day ? -1 : 1);
// сусідні кроки з тією самою дозою (нова ручка) — це один період
function doseGroups(m) {
  const gs = [];
  for (const d of stepsOf(m)) { const l = gs[gs.length - 1]; if (l && l.mg === Number(d.dose_mg)) l.steps.push(d); else gs.push({ mg: Number(d.dose_mg), from: d.start_day, steps: [d] }); }
  const tk = takenOf(m);
  gs.forEach((g, i) => { const end = gs[i + 1]?.from; g.taken = tk.filter((r) => (i === 0 || r.day >= g.from) && (!end || r.day < end)); });
  return gs;
}
// перший укол на новій дозі (на найпершій дозі не показуємо)
function firstOnDose(m, day) {
  const gs = doseGroups(m); let i = -1; gs.forEach((g, j) => { if (g.from <= day) i = j; });
  return i > 0 && !gs[i].taken.some((r) => r.day < day);
}
// ручка: скільки доз лишилось (лише якщо їх кількість вказано)
function penOf(m, day = todayStr()) {
  const d = stepsOf(m).filter((x) => x.start_day <= day).pop(); if (!d?.pen_doses) return null;
  const used = takenOf(m).filter((r) => r.day >= d.start_day).length;
  return { all: d.pen_doses, used: Math.min(used, d.pen_doses), left: Math.max(0, d.pen_doses - used) };
}
// найближчий день уколу, який ще не відмічено
function nextOpen(m) {
  const t = todayStr(); let n = nextDue(m, t);
  if (n && S.intakes.get(k(m.id, n.day))) n = nextDue(m, shiftDay(n.day, 1));
  return n?.day || t;
}

// залишок: stock_count на момент stock_set_at мінус прийняте після цього
function dailyUse(m) {
  const per = Number(m.stock_per_dose || 1);
  if (m.kind === 'weekly') return per * (wdays(m).length || 1) / 7;
  if (m.kind === 'interval') return per / (m.interval_days || 1);
  return per;
}
function stockOf(m) {
  if (m.track_sites) { const p = penOf(m); if (!p || stepsOf(m).some((d) => d.start_day > todayStr())) return null; const du = dailyUse({ ...m, stock_per_dose: 1 }); return { left: p.left, days: p.left / du, low: p.left <= 1 }; }
  if (m.stock_count == null) return null;
  const since = m.stock_set_at ? new Date(m.stock_set_at).getTime() : 0; let used = 0;
  for (const r of S.intakes.values()) if (r.med_id === m.id && r.status === 'taken' && r.taken_at && new Date(r.taken_at).getTime() >= since) used += m.dose_options?.length && r.dose ? Number(r.dose) : Number(m.stock_per_dose || 1);
  const left = Math.max(0, Number(m.stock_count) - used); const du = dailyUse(m);
  return { left, days: du > 0 ? left / du : null, low: du > 0 && left / du <= (m.stock_alert_days ?? 7) };
}
const n1s = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
// before: враховувати лише уколи до цього дня (порада для вже записаного уколу)
function lastSite(med, before = null) {
  let best = null;
  for (const r of S.intakes.values()) if (r.med_id === med.id && r.site && r.status === 'taken' && (!before || r.day < before) && (!best || r.day > best.day)) best = r;
  return best;
}
function zonesHtml(m, cur, act, before = null) {
  const sug = suggestSite(m, before), ls = lastSite(m, before);
  return `<div class="opts zones">${SITES.map((z) => `<button type="button" class="opt ${cur === z ? 'on' : ''}" aria-pressed="${cur === z}" data-a="${act}" data-v="${esc(z)}">${esc(z)}${z === sug ? `<small>${act === 'ssitefix' ? 'була порада' : 'радить застосунок'}</small>` : ls?.site === z ? '<small class="was">минулого разу</small>' : ''}</button>`).join('')}</div>`;
}
function suggestSite(med, before = null) { const l = lastSite(med, before); return SITES[(l ? SITES.indexOf(l.site) + 1 : 0) % SITES.length]; }

function dayStatus(day) {
  const ms = dayMeds(day); let t = 0, any = 0;
  for (const m of ms) { const r = S.intakes.get(k(m.id, day)); if (r) { any++; if (r.status === 'taken') t++; } }
  return { t, any, n: ms.length };
}

function startDay() {
  const c = S.settings?.created_at ? ymd(new Date(S.settings.created_at)) : todayStr();
  let first = c;
  for (const r of S.intakes.values()) if (r.day < first) first = r.day;
  return first;
}

// ---------- push notifications ----------
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const P = { sub: null };
const b64u = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function checkPush() {
  if (!pushSupported()) return;
  try { const reg = await navigator.serviceWorker.ready; P.sub = await reg.pushManager.getSubscription(); } catch (_) {}
}
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Дозвіл не надано'); render(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(CONFIG.vapidPublicKey) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent }, { onConflict: 'endpoint' });
    if (error) throw error;
    P.sub = sub;
    if (!S.settings.notify_push) await updateSettings({ notify_push: true });
    reg.showNotification('Мої ліки', { body: 'Сповіщення увімкнено — тепер нагадування приходитимуть сюди.', icon: 'icons/icon-192.png', tag: 'enabled' });
    render();
  } catch (e) { toast('Не вдалося увімкнути: ' + (e.message || e)); }
}
async function disablePush() {
  const sub = P.sub;
  if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); try { await sub.unsubscribe(); } catch (_) {} }
  P.sub = null; render(); toast('Сповіщення на цьому телефоні вимкнено');
}
async function updateSettings(patch) {
  Object.assign(S.settings, patch); render();
  const { error } = await sb.from('settings').update(patch).eq('user_id', S.user.id);
  if (error) toast('Не вдалося зберегти налаштування');
}

// ---------- toast ----------
let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  S.toast = { text, undo };
  renderToast();
  toastTimer = setTimeout(() => { S.toast = null; renderToast(); }, 4000);
}
function renderToast() {
  const t = S.toast;
  $('#toast-root').innerHTML = t ? `<div class="toast" role="status"><span>${esc(t.text)}</span>${t.undo ? '<button data-a="undo">Скасувати</button>' : ''}</div>` : '';
}

// ---------- views ----------
function headerHtml() {
  const d = new Date(); const h = d.getHours();
  const today = todayStr(); const st = dayStatus(today);
  const greet = h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Добрий день' : 'Добрий вечір';
  const left = st.n - st.any;
  const sum = left === 0 ? 'На сьогодні все відмічено' : `Залишилось: ${left}`;
  const off = (213.6 * (1 - (st.n ? st.any / st.n : 0))).toFixed(1);
  return `<header class="head">
    <div><div class="date">${esc(d.toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    <h1>${greet}</h1><div class="sum">${sum}</div></div>
    <div class="ring" aria-label="Відмічено ${st.any} з ${st.n}"><svg width="80" height="80" viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r="34" fill="none" style="stroke:var(--track)" stroke-width="10"/>
      <circle cx="42" cy="42" r="34" fill="none" stroke="#6c5ce7" stroke-width="10" stroke-linecap="round" stroke-dasharray="213.6" stroke-dashoffset="${off}" transform="rotate(-90 42 42)"/>
    </svg><span>${st.any}/${st.n}</span></div></header>`;
}

// понеділок тижня, в якому лежить день s
const weekMon = (s) => shiftDay(s, -((parseYmd(s).getDay() + 6) % 7));
function weekNavHtml() {
  const today = todayStr(); const mon = weekMon(S.daySel || today); const sun = shiftDay(mon, 6);
  const cur = mon === weekMon(today); const canPrev = shiftDay(mon, -1) >= startDay();
  const a = parseYmd(mon), b = parseYmd(sun);
  const lbl = cur ? 'Цей тиждень' : a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${fmtDay(sun, { month: 'long', day: 'numeric' }).replace(/^\d+\s*/, '')}`
    : `${fmtDay(mon, { day: 'numeric', month: 'long' })} – ${fmtDay(sun, { day: 'numeric', month: 'long' })}`;
  return `<div class="wnav"><button data-a="wprev" ${canPrev ? '' : 'disabled'} aria-label="Попередній тиждень"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
    <b>${esc(lbl)}</b>
    <button data-a="wnext" ${cur ? 'disabled' : ''} aria-label="Наступний тиждень"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button></div>`;
}

function weekHtml() {
  const today = todayStr(); const d = parseYmd(S.daySel || today); const dow = (d.getDay() + 6) % 7; const first = startDay();
  return weekNavHtml() + `<div class="week">` + WD.map((l, i) => {
    const x = new Date(d); x.setDate(d.getDate() - dow + i); const s = ymd(x);
    const st = dayStatus(s); let dot = 'transparent';
    if (s < today && s >= first) dot = st.t === st.n ? '#1f8a5b' : st.any ? '#f2b544' : '#f0a58f';
    if (s === today) dot = st.t === st.n ? '#1f8a5b' : st.any ? '#f2b544' : '#c9c2dd';
    const sel = (S.daySel || today) === s;
    return `<button class="wd ${s === today ? 'today' : ''} ${sel && s !== today ? 'sel' : ''}" data-a="wpick" data-day="${s}" aria-pressed="${sel}" aria-label="${esc(fmtDay(s, { weekday: 'long', day: 'numeric', month: 'long' }))}"><span class="l">${l}</span><span class="n">${x.getDate()}</span><span class="dot" style="background:${dot}"></span></button>`;
  }).join('') + `</div>`;
}

function medCardHtml(m, day = todayStr()) {
  const today = todayStr(); const r = S.intakes.get(k(m.id, day));
  const future = day > today, past = day < today;
  const taken = r && r.status === 'taken'; const skipped = r && r.status === 'skipped';
  let sub = `${m.dose_label} · ${m.window_label || planHM(m)}${m.note ? ' · ' + m.note : ''}`;
  let hint = '', hintOk = false;
  if (taken) {
    sub = (m.dose_options?.length && r.dose ? `${r.dose} таблетки` : m.dose_label) + (r.note ? ' · ' + r.note : '');
    if (/до їжі/.test(m.note || '')) {
      const left = Math.round((new Date(r.taken_at).getTime() + 7200000 - Date.now()) / 60000);
      if (day === today && left > 0) hint = `Їсти через ${left >= 60 ? Math.floor(left / 60) + ' год ' : ''}${left % 60} хв (о ${addMin(timeOf(r), 120)})`;
      else { hint = day === today ? 'Можна їсти' : 'Їсти можна з ' + addMin(timeOf(r), 120); hintOk = true; }
    }
  } else if (skipped) {
    sub = 'Пропущено' + (r.note ? ' · ' + r.note : '');
  } else if (!future && /після їжі/.test(m.note || '')) {
    const pre = activeMeds().find((x) => /до їжі/.test(x.note || ''));
    const pr = pre && S.intakes.get(k(pre.id, day));
    hint = pr && pr.status === 'taken' ? `Спершу поїсти (можна з ${addMin(timeOf(pr), 120)})` : 'Спершу поїсти';
  }
  const right = taken ? `<span class="chip ok">${ICON_CHECK}${timeOf(r)}</span>`
    : skipped ? `<span class="chip skip">Пропуск</span>`
    : future ? `<span class="chip plan">${planHM(m)}</span>`
    : past ? `<button class="btn-quick" data-a="open" data-id="${m.id}" data-day="${day}" aria-label="Відмітити ${esc(m.name)}">Відмітити</button>`
    : `<button class="btn-quick" data-a="quick" data-id="${m.id}" aria-label="Відмітити ${esc(m.name)} зараз">Прийняла</button>`;
  const swipe = day === today && !r ? `data-swipe="${m.id}"` : '';
  return `<div class="card ${taken ? 'taken' : skipped ? 'skipped' : ''} ${S.pop === m.id ? 'pop' : ''}" ${swipe}>
    <button class="main" ${future ? 'disabled' : `data-a="open" data-id="${m.id}" data-day="${day}"`} aria-label="Деталі: ${esc(m.name)}">
      <span class="ico" style="background:${tint(m.color)}">${ICON_PILL(m.color)}</span>
      <span class="txt"><span class="nm">${esc(m.name)}</span><span class="sb">${esc(sub)}</span>${hint ? `<span class="hint ${hintOk ? 'ok' : ''}">${esc(hint)}</span>` : ''}</span>
    </button>${right}</div>`;
}

function lastIntake(m) {
  let best = null; for (const r of S.intakes.values()) if (r.med_id === m.id && r.status === 'taken' && (!best || r.day > best.day)) best = r; return best;
}

function injHtml(m, day = todayStr()) {
  const today = todayStr(); const r = S.intakes.get(k(m.id, day));
  const done = r && r.status === 'taken'; const future = day > today;
  const when = day === today ? 'Сьогодні' : fmtDay(day, { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase());
  let sub, site;
  const mg = r?.dose_mg ?? mgOn(m, day); const first = firstOnDose(m, day);
  if (done) { sub = `Зроблено ${whenOf(r)}`; site = r.site || ''; }
  else if (r) { sub = `${when} — пропуск`; site = ''; }
  else { sub = `${when}, ${planHM(m)}`; site = 'Порада: ' + suggestSite(m).toLowerCase(); }
  return `<div class="inj"><span class="ico">${ICON_SYR('#d8cffc')}</span>
    <span class="txt" style="flex:1"><span class="nm">${esc(m.name)}${r && !done ? '' : ` <span class="mgp">${mgs(mg)}</span>`}</span><span class="sb">${esc(sub)}</span>${first && !(r && !done) ? '<span class="newd">нова доза</span>' : ''}${site ? `<span class="site">${esc(site)}</span>` : ''}</span>
    ${future ? `<span class="chip plan" style="background:#463d66;color:#fff">${planHM(m)}</span>` : `<button class="act ${r ? 'done' : ''}" data-a="open" data-id="${m.id}" data-day="${day}">${r ? 'Деталі' : 'Відмітити'}</button>`}</div>`;
}

// що лишилось невідміченим за останні 7 днів (без сьогодні і без того, що вже показує банер «пропущено»)
const ACC = ['неділю', 'понеділок', 'вівторок', 'середу', 'четвер', 'пʼятницю', 'суботу'];
function missedDays() {
  const today = todayStr(); const first = startDay(); const out = [];
  for (let i = 1; i <= 7; i++) {
    const s = shiftDay(today, -i); if (s < first) break;
    const ms = S.meds.filter((m) => dueOn(m, s) && !S.intakes.get(k(m.id, s))
      && !(m.created_at && s < ymd(new Date(m.created_at))) && overdue(m)?.day !== s);
    if (ms.length) out.push({ day: s, ms });
  }
  return out.slice(0, 3);
}
function missedHtml() {
  return missedDays().map(({ day, ms }) => {
    const t = fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
    return `<div class="miss"><div class="mh"><b>${esc(t)}</b><span>не відмічено: ${ms.length}</span></div>
      ${ms.map((m) => `<div class="r"><span class="ico" style="background:${m.track_sites ? 'var(--accent-soft)' : tint(m.color)}">${m.track_sites ? ICON_SYR('#6c5ce7') : ICON_PILL(m.color)}</span>
        <span class="t"><b>${esc(m.name)}</b><small>${m.track_sites ? 'укол · ' : ''}план ${planHM(m)}</small></span>
        <button class="go" data-a="open" data-id="${m.id}" data-day="${day}" aria-label="Відмітити ${esc(m.name)} за ${esc(fmtDay(day, { weekday: 'long' }))}">Відмітити</button></div>`).join('')}
      <div class="f"><button data-a="missskip" data-day="${day}">Пропустила</button><button class="open" data-a="wpick" data-day="${day}">Відкрити ${ACC[parseYmd(day).getDay()]}</button></div></div>`;
  }).join('');
}

function todayView() {
  const today = todayStr(); const day = S.daySel || today;
  const ms = dayMeds(day);
  const pills = ms.filter((m) => !m.track_sites); const inj = ms.filter((m) => m.track_sites);
  const isToday = day === today, future = day > today;
  const title = isToday ? 'Сьогодні' : fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
  const tip = isToday ? '' : future ? 'План на цей день' : 'Можна відмітити заднім числом';
  const empty = !ms.length ? `<div class="panel"><p>${isToday ? 'Сьогодні' : 'Цього дня'} нічого не заплановано.</p></div>` : '';
  const back = isToday ? '' : '<button class="btn link" data-a="wpick" data-day="">← Повернутись до сьогодні</button>';
  const late = isToday ? activeMeds().map((m) => ({ m, o: overdue(m) })).filter((x) => x.o).map(({ m, o }) => {
    const until = new Date(parseYmd(o.day)); until.setDate(until.getDate() + (m.late_window_days || 0));
    return `<div class="late"><b>${esc(m.name)}: пропущено ${esc(fmtDay(o.day, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>
      <span>Можна зробити ${o.left === 0 ? 'лише сьогодні' : 'до ' + esc(fmtDay(ymd(until), { weekday: 'long' }))} включно. Потім цю дозу краще пропустити.</span>
      <div class="two"><button class="btn" data-a="open" data-id="${m.id}" data-day="${o.day}" data-late="1">${m.track_sites ? 'Зробила зараз' : 'Прийняла зараз'}</button><button class="btn ghost" data-a="lateskip" data-id="${m.id}" data-day="${o.day}">Пропустити дозу</button></div></div>`;
  }).join('') : '';
  // «Далі»: найближчий невідмічений прийом сьогодні
  let next = '';
  if (isToday) {
    const pend = ms.filter((m) => !S.intakes.get(k(m.id, today)) && dueOn(m, today)).sort((a, b) => planHM(a) < planHM(b) ? -1 : 1)[0];
    if (pend) {
      const [h, mi] = planHM(pend).split(':').map(Number); const t = new Date(); t.setHours(h, mi, 0, 0);
      const diff = Math.round((t - Date.now()) / 60000); const a = Math.abs(diff);
      const rel = a < 2 ? 'зараз' : (diff > 0 ? 'через ' : 'запізнення ') + (a >= 60 ? Math.floor(a / 60) + ' год ' : '') + (a % 60 ? (a % 60) + ' хв' : '');
      next = `<div class="next ${diff < -15 ? 'lateish' : ''}"><span><small>Далі</small><b>${esc(pend.name)} · ${planHM(pend)}</b><small>${esc(rel.trim())}</small></span>
        <button class="btn" ${pend.track_sites ? `data-a="open" data-id="${pend.id}" data-day="${today}"` : `data-a="quick" data-id="${pend.id}"`}>${pend.track_sites ? 'Відмітити' : 'Прийняла'}</button></div>`;
    }
  }
  // залишок закінчується
  const low = isToday ? activeMeds().map((m) => ({ m, st: stockOf(m) })).filter((x) => x.st?.low).map(({ m, st }) =>
    m.track_sites
    ? `<button class="lowstock" data-a="dsnew" data-id="${m.id}"><b>${esc(m.name)}</b>: ${st.left ? 'у ручці лишилась 1 доза' : 'ручка закінчилась. Відмітити нову ›'}</button>`
    : `<button class="lowstock" data-a="edopen" data-id="${m.id}">Закінчується <b>${esc(m.name)}</b>: ${n1s(st.left)} ${esc(m.stock_unit || '')} · ~${Math.floor(st.days)} дн.</button>`).join('') : '';
  const inj0 = injMed(); const nxi = inj0 && !future ? nextDue(inj0) : null;
  const extra = (!future ? careTodayHtml(day) : '') + (!future ? `<div class="two" style="margin:10px 22px 0">
      <button class="chipbtn" data-a="nav" data-v="mj"><b>Мунджаро</b><small>${nxi ? esc((nxi.until === 0 ? 'сьогодні' : nxi.until === 1 ? 'завтра' : fmtDay(nxi.day, { weekday: 'short', day: 'numeric', month: 'short' })) + ' · ' + mgs(mgOn(inj0, nxi.day)) + ' · ' + suggestSite(inj0).toLowerCase()) : 'укол відмічено'}</small></button>
      <button class="chipbtn warnc" data-a="issopen" data-day="${day}"><b>Щось не так?</b><small>${(S.mj?.checkins || []).some((c) => c.day === day && (c.symptoms?.length || c.severity > 0)) ? 'вже є запис' : 'нудота, біль, апетит…'}</small></button></div>` : '');
  const miss = isToday ? missedHtml() : '';
  return headerHtml() + weekHtml() + miss + next + late + low +
    `<div class="sec"><h2>${esc(title)}</h2>${tip ? `<span class="tip">${tip}</span>` : ''}</div>
     <div class="list">${pills.map((m) => medCardHtml(m, day)).join('')}</div>` + inj.map((m) => injHtml(m, day)).join('') + empty + extra + back;
}

function historyView() {
  const today = todayStr(); const first = startDay();
  const m0 = S.month || new Date(); const y = m0.getFullYear(), mo = m0.getMonth();
  const lead = (new Date(y, mo, 1).getDay() + 6) % 7; const days = new Date(y, mo + 1, 0).getDate();
  const sel = S.sel || today;
  const legendMeds = S.meds.filter((m) => !m.track_sites && (m.active || [...S.intakes.values()].some((r) => r.med_id === m.id)));
  const hasInj = S.meds.some((m) => m.track_sites);
  let ok = 0, all = 0; const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let n = 1; n <= days; n++) {
    const s = `${y}-${pad(mo + 1)}-${pad(n)}`;
    const inRange = s >= first && s <= today;
    const dm = inRange ? dayMeds(s) : [];
    const dots = dm.filter((m) => !m.track_sites).map((m) => {
      const r = S.intakes.get(k(m.id, s));
      if (r) return r.status === 'taken' ? m.color : '#b9b3c9';
      return s === today ? '#d9d4e3' : '#f0a58f';
    });
    if (inRange && s < today) for (const m of dm) { all++; const r = S.intakes.get(k(m.id, s)); if (r && r.status === 'taken') ok++; }
    const injDone = S.meds.some((m) => { if (!m.track_sites) return false; const r = S.intakes.get(k(m.id, s)); return r && r.status === 'taken'; });
    const injPlan = S.meds.some((m) => m.track_sites && dueOn(m, s)) && s >= today;
    const cls = ['cell', s === today ? 'today' : s < today ? 'past' : 'future', s === sel && s !== today ? 'sel' : '', injDone ? 'inj' : injPlan ? 'injplan' : ''].join(' ');
    const ds = S.meds.filter((m) => m.track_sites).map((m) => doseGroups(m).slice(1).find((g) => g.from === s)).find(Boolean);
    cells.push(`<button class="${cls}" data-a="pick" data-day="${s}" ${s > today ? 'disabled' : ''} aria-label="${n} число"><span class="n">${n}</span><span class="ds">${dots.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${ds ? `<em class="mgc">${mgn(ds.mg)}</em>` : ''}</button>`);
  }
  // streak
  let streak = 0; { const x = new Date(); { const st0 = dayStatus(today); if (st0.t !== st0.n) x.setDate(x.getDate() - 1); }
    while (ymd(x) >= first) { const st = dayStatus(ymd(x)); if (st.t === st.n && st.n) { streak++; x.setDate(x.getDate() - 1); } else break; } }
  const statCards = `<div class="stats"><div><b>${all ? Math.round(ok / all * 100) + '%' : '—'}</b><small>прийомів</small></div><div><b>${streak}</b><small>днів поспіль</small></div><div><b>${all - ok}</b><small>пропусків</small></div></div>`;

  const rows = dayMeds(sel).map((m) => {
    const r = S.intakes.get(k(m.id, sel));
    let st, col;
    if (r && r.status === 'taken') { st = whenOf(r) + (r.dose && m.dose_options?.length ? ` · ${r.dose} таб.` : '') + (r.dose_mg ? ` · ${mgs(r.dose_mg)}` : '') + (r.site ? ` · ${r.site}` : ''); col = '#c6f36b'; }
    else if (r) { st = 'пропуск'; col = '#d4cfe6'; }
    else { st = sel === today ? 'ще ні' : 'не відмічено'; col = sel === today ? '#d4cfe6' : '#ffb4a2'; }
    return `<button class="drow" data-a="open" data-id="${m.id}" data-day="${sel}"><span class="r"><i style="background:${m.color}"></i><span class="f">${esc(m.name)}</span><b style="color:${col}">${esc(st)}</b></span>${r && r.note ? `<span class="nt">${esc(r.note)}</span>` : ''}</button>`;
  }).join('');
  const isCur = y === new Date().getFullYear() && mo === new Date().getMonth();

  return headerHtml() +
    `<div class="sec"><div class="mnav"><button data-a="mprev" aria-label="Попередній місяць"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
       <h2>${esc(new Date(y, mo, 1).toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }))}</h2>
       ${isCur ? '' : '<button data-a="mnext" aria-label="Наступний місяць"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>'}</div>
       </div>
     ${statCards}
     <div class="cal"><div class="hd">${WD.map((w) => `<span>${w}</span>`).join('')}</div><div class="gr">${cells.join('')}</div>
       <div class="legend">${legendMeds.map((m) => `<span><i style="background:${m.color}"></i>${esc(m.name)}</span>`).join('')}${hasInj ? '<span><i class="sq"></i>укол</span><span><em class="mgc in">5</em>нова доза, мг</span>' : ''}</div>
       <div class="legend" style="padding-top:0">сіра крапка — пропуск · рожева — не відмічено</div></div>
     <div class="detail"><span class="t">${sel === today ? 'Сьогодні, ' : ''}${esc(fmtDay(sel, { weekday: 'long', day: 'numeric', month: 'long' }))}</span>${rows}
       <span class="help">Натисни на рядок, щоб відмітити або змінити.</span></div>`;
}

function medsView() {
  const list = S.meds.map((m) => {
    const nx = m.active && m.kind !== 'daily' ? nextDue(m) : null;
    const nxt = nx ? (nx.until === 0 ? ' · сьогодні' : nx.until === 1 ? ' · завтра' : ' · наступний ' + fmtDay(nx.day, { day: 'numeric', month: 'long' })) : '';
    const st = stockOf(m);
    return `<button class="mrow mbtn ${m.active ? '' : 'paused'}" data-a="edopen" data-id="${m.id}"><i style="background:${m.color}"></i><span class="f"><b>${esc(m.name)}${m.active ? '' : ' · на паузі'}</b>
      <small>${esc(m.track_sites && stepsOf(m).length ? mgs(mgOn(m)) : m.dose_label)} · ${esc(schedLabel(m))}, ${planHM(m)}${esc(nxt)}</small>
      ${m.start_date ? `<small>з ${esc(fmtDay(m.start_date, { day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(sinceLabel(m.start_date))}</small>` : ''}
      ${st ? `<small class="${st.low ? 'warnt' : ''}">${m.track_sites ? `У ручці: ${st.left} з ${penOf(m).all} доз` : `Залишок: ${n1s(st.left)} ${esc(m.stock_unit || '')}${st.days != null ? ` · ~${Math.floor(st.days)} дн.` : ''}`}</small>` : ''}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>`;
  }).join('');
  return `<header class="head"><div><div class="date">Розклад і залишок</div><h1>Мої ліки</h1></div>
      <button class="shx gear" data-a="gear" aria-label="Налаштування"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button></header>
    <div class="panel">${list}<button class="btn ghost" data-a="ednew">+ Додати ліки</button></div>
    <div class="panel"><div class="two"><button class="btn ghost" data-a="nav" data-v="history">Історія прийомів</button><button class="btn ghost" data-a="report">Звіт для лікаря</button></div></div>`;
}

// ---------- звіт для лікаря ----------
function reportView() {
  const N = S.reportWeeks || 4; const today = todayStr();
  const fromD = new Date(parseYmd(today)); fromD.setDate(fromD.getDate() - N * 7 + 1); const from = ymd(fromD);
  const first = startDay(); const st = S.settings || {};
  const days = []; for (let d = new Date(fromD); ymd(d) <= today; d.setDate(d.getDate() + 1)) days.push(ymd(d));
  const fmt = (d) => fmtDay(d, { day: 'numeric', month: 'short' });
  const SEV = ['без симптомів', 'легко', 'помірно', 'сильно'];
  // ліки
  const medRows = S.meds.filter((m) => !m.track_sites).map((m) => {
    let due = 0, ok = 0, onTime = 0, skip = 0; const miss = [];
    for (const d of days) {
      if (d < first || !dueOn(m, d)) continue;
      const r = S.intakes.get(k(m.id, d));
      if (d === today && !r) continue; due++;
      if (r?.status === 'taken') { ok++; const [h, mi] = planHM(m).split(':').map(Number); const t = new Date(r.taken_at); if (Math.abs(t.getHours() * 60 + t.getMinutes() - (h * 60 + mi)) <= 60 && ymd(t) === d) onTime++; }
      else if (r?.status === 'skipped') { skip++; miss.push(d); }
      else if (d < today) miss.push(d);
    }
    // стиснути послідовні дати в діапазони: «3–7 лист.»
    const ranges = []; for (const d of miss) { const last = ranges[ranges.length - 1]; const prev = last && new Date(parseYmd(last[1])); if (prev) prev.setDate(prev.getDate() + 1); if (last && ymd(prev) === d) last[1] = d; else ranges.push([d, d]); }
    const missTxt = ranges.map(([a, b]) => a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`);
    if (!due) return '';
    return `<tr><td><b>${esc(m.name)}</b><br><small>${esc(m.dose_label)} · ${esc(schedLabel(m))}, ${planHM(m)}</small></td><td>${ok}/${due}<br><small>${Math.round(ok / due * 100)}%</small></td><td>${onTime}</td><td><small>${miss.length ? esc(missTxt.join(', ')) + (skip ? ` (з них пропуск: ${skip})` : '') : '—'}</small></td></tr>`;
  }).join('');
  // уколи
  const im = injMed();
  const injRows = im ? days.filter((d) => dueOn(im, d) || S.intakes.get(k(im.id, d))).map((d) => {
    const r = S.intakes.get(k(im.id, d));
    const actual = r?.taken_at ? fmtDay(ymd(new Date(r.taken_at)), { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + timeOf(r) : '';
    return `<tr><td>${esc(fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${r?.status === 'taken' ? esc(actual) + (ymd(new Date(r.taken_at)) !== d ? '<br><small>із запізненням</small>' : '') : r ? 'пропуск' : d <= today ? '<b>не відмічено</b>' : '—'}</td><td>${r?.dose_mg ? String(r.dose_mg).replace('.', ',') + ' мг' : '—'}</td><td>${esc(r?.site || '—')}</td></tr>`;
  }).join('') : '';
  // вага і обʼєми
  const bodyIn = S.mj.body.filter((b) => b.day >= from && b.day <= today);
  const wIn = bodyIn.filter((b) => b.weight_kg != null);
  const wStart = st.weight_start ? Number(st.weight_start) : null;
  const wLast = wIn.length ? Number(wIn[wIn.length - 1].weight_kg) : null;
  const wFirst = wIn.length ? Number(wIn[0].weight_kg) : null;
  const measRows = MEASURES.map(([f, l]) => { const v = bodyIn.filter((b) => b[f] != null); if (!v.length) return ''; const a = Number(v[0][f]), z = Number(v[v.length - 1][f]); return `<tr><td>${l}</td><td>${n1s(a)}</td><td>${n1s(z)}</td><td>${v.length > 1 ? (z - a <= 0 ? '−' : '+') + n1s(Math.abs(z - a)) : '—'}</td></tr>`; }).join('');
  // самопочуття
  const cks = S.mj.checkins.filter((c) => c.day >= from && c.day <= today);
  const symCount = {}; for (const c of cks) for (const x of c.symptoms || []) symCount[x] = (symCount[x] || 0) + 1;
  const symDays = days.map((d) => {
    const dc = cks.filter((c) => c.day === d); if (!dc.length) return '';
    const sev = Math.max(...dc.map((c) => c.severity ?? 0)); const sy = [...new Set(dc.flatMap((c) => c.symptoms || []))];
    if (!sy.length && sev === 0) return '';
    return `<tr><td>${esc(fmt(d))}</td><td>${esc(sy.join(', ') || '—')}</td><td>${SEV[sev] || '—'}</td></tr>`;
  }).join('');
  const sleeps = cks.filter((c) => c.slot === 'morning').map(sleepMins).filter((x) => x != null);
  const wdays2 = days.filter((d) => d >= first); const wTot = S.mj.water.filter((w) => w.day >= from && w.day <= today).reduce((a, w) => a + w.ml, 0);
  const notes = [...[...S.intakes.values()].filter((r) => r.day >= from && r.note).map((r) => ({ d: r.day, t: (S.meds.find((m) => m.id === r.med_id)?.name || '') + ': ' + r.note })),
    ...cks.filter((c) => c.note).map((c) => ({ d: c.day, t: 'Самопочуття: ' + c.note }))].sort((a, b) => a.d < b.d ? -1 : 1);
  return mjHead('Звіт для лікаря', 'Мої ліки') + `
    <div class="noprint" style="margin:6px 22px 0"><div class="seg">${[4, 8, 12].map((w) => `<button type="button" class="${N === w ? 'on' : ''}" data-a="rweeks" data-v="${w}">${w} тижні${w > 4 ? 'в' : ''}</button>`).join('')}</div>
      <button class="btn" data-a="print" style="width:100%;margin-top:10px">Зберегти PDF / роздрукувати</button></div>
    <div class="report">
      <h2>Звіт за ${esc(fmtDay(from, { day: 'numeric', month: 'long' }))} — ${esc(fmtDay(today, { day: 'numeric', month: 'long', year: 'numeric' }))}</h2>
      <h3>Регулярні ліки</h3>
      <table><tr><th>Препарат</th><th>Прийнято</th><th>Вчасно (±1 год)</th><th>Пропущено / не відмічено</th></tr>${medRows || '<tr><td colspan="4">Немає даних</td></tr>'}</table>
      ${im ? `<h3>${esc(im.name)} — дози</h3><ul>${doseGroups(im).filter((g) => g.from <= today).map((g) => `<li><b>${mgs(g.mg)}</b> — ${esc(groupDates(g))}, ${nInj(g.taken.length)}</li>`).join('')}</ul><h3>${esc(im.name)} — уколи</h3><table><tr><th>За планом</th><th>Фактично</th><th>Доза</th><th>Місце</th></tr>${injRows || '<tr><td colspan="4">Ще не було уколів</td></tr>'}</table>` : ''}
      <h3>Вага й обʼєми</h3>
      <p>${wStart ? `Стартова вага: <b>${n1s(wStart)} кг</b>. ` : ''}${wLast != null ? `За період: ${n1s(wFirst)} → <b>${n1s(wLast)} кг</b> (${wLast - wFirst <= 0 ? '−' : '+'}${n1s(Math.abs(wLast - wFirst))} кг)${wStart ? `, від старту ${wLast - wStart <= 0 ? '−' : '+'}${n1s(Math.abs(wLast - wStart))} кг` : ''}.` : 'Зважувань за період немає.'}${st.weight_goal ? ` Ціль: ${n1s(Number(st.weight_goal))} кг.` : ''}</p>
      ${measRows ? `<table><tr><th>Обʼєм, см</th><th>Перший</th><th>Останній</th><th>Зміна</th></tr>${measRows}</table>` : ''}
      <h3>Самопочуття</h3>
      <p>Записів: ${cks.length}. ${Object.keys(symCount).length ? 'Найчастіше: ' + esc(Object.entries(symCount).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${x.toLowerCase()} (${n})`).join(', ')) + '.' : 'Скарг не відмічено.'}</p>
      ${symDays ? `<table><tr><th>День</th><th>Симптоми</th><th>Найсильніше</th></tr>${symDays}</table>` : ''}
      ${notes.length ? `<h3>Коментарі</h3><ul>${notes.map((n) => `<li><b>${esc(fmt(n.d))}</b> — ${esc(n.t)}</li>`).join('')}</ul>` : ''}
    </div>`;
}

function settingsView() {
  const st = S.settings || {};
  const linked = !!st.telegram_chat_id;
  const botLink = CONFIG.botUsername && st.link_code ? `https://t.me/${CONFIG.botUsername}?start=${st.link_code}` : '';
  const sw = (on, act, label) => `<button class="sw" role="switch" aria-checked="${!!on}" aria-label="${label}" data-a="${act}"></button>`;
  const route = st.notify_route || 'push_main';
  return mjHead('Налаштування', 'Мої ліки') + `
    <div class="panel"><h3>Сповіщення</h3>
      ${pushPanel()}
      <div class="nrow"><span>Telegram<small>${linked ? 'Підключено · кнопки «Прийняла», «Через 15 хв»' : 'Не підключено'}</small></span>${linked ? sw(st.notify_telegram, 'tgtoggle', 'Telegram') : ''}</div>
      ${!linked && botLink ? `<a class="btn" href="${botLink}" target="_blank" rel="noopener">Підключити Telegram</a>` : ''}
      ${linked && P.sub ? `<div class="lbl">Що куди надсилати<div class="seg">${[['push_main', 'Телефон'], ['tg_main', 'Telegram'], ['both', 'Обидва']].map(([v, l]) => `<button type="button" class="${route === v ? 'on' : ''}" data-a="route" data-v="${v}">${l}</button>`).join('')}</div>
        <small style="font-weight:500;color:var(--muted)">${route === 'push_main' ? 'Звичайні нагадування — на телефон; повтори, пропуски, «можна їсти» і підсумки — у Telegram.' : route === 'tg_main' ? 'Усе — в Telegram; на телефон лише якщо Telegram недоступний.' : 'Кожне нагадування — і на телефон, і в Telegram.'}</small></div>` : ''}
    </div>
    <div class="panel"><h3>Нагадування</h3>
      <div class="nrow"><span>Догляд за обличчям<small>ранок і вечір</small></span>${sw(st.care_reminders !== false, 'caretoggle', 'Догляд')}</div>
      ${st.care_reminders !== false ? `<div class="opts"><label class="lbl">Ранок<input type="time" data-caretime="0" value="${esc(careTimes()[0])}"></label><label class="lbl">Вечір<input type="time" data-caretime="1" value="${esc(careTimes()[1])}"></label></div>` : ''}
      <div class="nrow"><span>«Можна їсти»<small>через 2 год після ліків «до їжі»</small></span>${sw(st.eat_reminder, 'eattoggle', 'Можна їсти')}</div>
      <div class="nrow"><span>Тижневий підсумок<small>щонеділі о 20:00</small></span>${sw(st.summary_enabled, 'sumtoggle', 'Підсумок')}</div>
    </div>
    <div class="panel"><h3>Тема</h3><div class="seg">${[['light', 'Світла'], ['dark', 'Темна'], ['auto', 'Авто']].map(([v, l]) => `<button type="button" class="${getTheme() === v ? 'on' : ''}" data-a="theme" data-v="${v}">${l}</button>`).join('')}</div></div>
    ${isStandalone() ? '' : '<div class="panel"><h3>На головний екран</h3><p>iPhone: Safari → «Поділитися» → «На екран „Додому“».</p></div>'}
    <div class="panel"><button class="btn ghost" data-a="logout">Вийти з акаунта</button><p style="font-size:12px;text-align:center">Версія ${APP_VERSION}</p></div>`;
}

function pushPanel() {
  const st = S.settings;
  let info = '', ctrl = '';
  if (!pushSupported()) {
    info = isIOS && !isStandalone() ? 'Щоб увімкнути, спершу додай додаток на головний екран і відкрий його з іконки.' : 'Цей браузер не підтримує сповіщення.';
  } else if (Notification.permission === 'denied') {
    info = 'Сповіщення заборонені. Увімкни: Налаштування iPhone → Сповіщення → Мої ліки.';
  } else if (P.sub) {
    info = 'Банер на екрані, навіть коли телефон заблоковано';
    ctrl = `<button class="sw" role="switch" aria-checked="${!!st.notify_push}" aria-label="Сповіщення на телефоні" data-a="pushtoggle"></button>`;
  } else {
    info = 'Банер на екрані, навіть коли телефон заблоковано';
  }
  const row = `<div class="nrow"><span>На цьому телефоні<small>${esc(info)}</small></span>${ctrl}</div>`;
  const btn = pushSupported() && Notification.permission !== 'denied' && !P.sub ? '<button class="btn" data-a="pushon">Увімкнути сповіщення</button>' : '';
  const off = P.sub ? '<button class="btn link" data-a="pushoff">Відʼєднати цей телефон</button>' : '';
  return row + btn + off;
}

function navHtml() {
  const cur = S.view === 'settings' || S.view === 'report' || S.view === 'history' ? 'meds' : S.view;
  const b = (v, label, svg) => `<button class="${cur === v ? 'on' : ''}" data-a="nav" data-v="${v}">${svg}${label}</button>`;
  return `<nav class="nav">${b('today', 'Сьогодні', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>')}
    ${b('care', 'Догляд', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/></svg>')}
    ${b('mj', 'Мунджаро', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/></svg>')}
    ${b('meds', 'Мої ліки', '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>')}</nav>`;
}

let loginMode = 'in'; // 'in' | 'up'
function loginView(err = '', info = '') {
  const up = loginMode === 'up';
  return `<form class="login" data-form="login">
    <h1>Мої ліки</h1><p>${up ? 'Створи акаунт — це потрібно лише один раз.' : 'Увійди один раз — телефон запамʼятає.'}</p>
    <div class="seg" role="tablist">
      <button type="button" role="tab" aria-selected="${!up}" class="${up ? '' : 'on'}" data-a="lmode" data-v="in">Вхід</button>
      <button type="button" role="tab" aria-selected="${up}" class="${up ? 'on' : ''}" data-a="lmode" data-v="up">Новий акаунт</button>
    </div>
    <label class="lbl">Email<input type="email" name="email" autocomplete="email" required value="${esc(CONFIG.ownerEmail || '')}"></label>
    <label class="lbl">${up ? 'Придумай пароль (від 6 символів)' : 'Пароль'}<input type="password" name="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required></label>
    ${up ? '<label class="lbl">Повтори пароль<input type="password" name="password2" autocomplete="new-password" minlength="6" required></label>' : ''}
    ${err ? `<div class="err">${esc(err)}</div>` : ''}${info ? `<p>${esc(info)}</p>` : ''}
    <button class="btn" type="submit">${up ? 'Створити акаунт' : 'Увійти'}</button>
  </form>`;
}

// ---------- quick screen (opened from a notification) ----------
const ICON_CLOCK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const ICON_CHECK_L = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

function openQuickFromUrl(href) {
  let u; try { u = new URL(href || location.href); } catch (_) { return; }
  const cpart = u.searchParams.get('care');
  if (cpart === 'morning' || cpart === 'evening') { history.replaceState(null, '', location.pathname); S.sheet = null; renderSheet(); S.view = 'care'; S.careSub = null; S.careDay = null; S.carePart = cpart; render(); window.scrollTo(0, 0); return; }
  const cslot = u.searchParams.get('c');
  if (cslot && SLOTS.some((x) => x.id === cslot)) { history.replaceState(null, '', location.pathname); S.sheet = null; renderSheet(); S.mjDay = null; S.mjFrom = null; openCheckin(cslot); return; }
  const id = u.searchParams.get('q'); if (!id) return;
  const day = u.searchParams.get('d') || todayStr();
  const late = u.searchParams.get('f') === '1';
  history.replaceState(null, '', location.pathname);
  const m = S.meds.find((x) => x.id === id); if (!m) return;
  S.sheet = null; renderSheet();
  S.quick = { m, day, late, site: m.track_sites ? suggestSite(m) : null, done: null };
  renderQuick();
}

function streakFor(m) {
  let n = 0; const x = new Date(); x.setDate(x.getDate() - 1);
  for (;;) { const r = S.intakes.get(k(m.id, ymd(x))); if (r && r.status === 'taken') { n++; x.setDate(x.getDate() - 1); } else break; }
  return n;
}

function quickInfo(m, day) {
  const lines = [];
  if (/після їжі/.test(m.note || '')) {
    const pre = activeMeds().find((x) => /до їжі/.test(x.note || ''));
    const pr = pre && S.intakes.get(k(pre.id, day));
    lines.push(pr && pr.status === 'taken' ? `${pre.name} о ${timeOf(pr)} → їсти можна з ${addMin(timeOf(pr), 120)}. Спершу поїж.` : 'Спершу поїж — натщесерце краще не приймати.');
  }
  if (/до їжі/.test(m.note || '')) lines.push('Після відмітки покажу, з котрої можна їсти.');
  if (m.kind === 'daily' && !/їжі/.test(m.note || '')) {
    const y = new Date(); y.setDate(y.getDate() - 1); const r = S.intakes.get(k(m.id, ymd(y)));
    const st = streakFor(m);
    lines.push((r && r.status === 'taken' ? `Вчора: ${timeOf(r)}` : 'Вчора не відмічено') + (st > 1 ? ` · без пропусків ${st} дн.` : ''));
  }
  return lines.map((l) => `<span class="info">${esc(l)}</span>`).join('');
}

function renderQuick() {
  const root = $('#quick-root'); const q = S.quick;
  if (!q) { root.innerHTML = ''; return; }
  const { m, day } = q; const r = S.intakes.get(k(m.id, day));
  const plan = planHM(m);
  const ban = q.late ? `Ще не відмічено · план був о ${plan}` : (day === todayStr() ? `Нагадування · план ${plan}` : fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }));
  let body, acts;
  if (q.done || r) {
    const msg = q.done || (r.status === 'skipped' ? 'Вже відмічено як пропуск' : `Вже відмічено о ${timeOf(r)}` + (r.site ? ` · ${r.site}` : ''));
    body = `<div class="ok">${esc(msg)}</div>`;
    acts = `<button class="p" data-a="qclose">Готово</button>${r ? '<button class="t" data-a="qmore">Змінити або скасувати</button>' : ''}`;
  } else {
    const chips = m.note && !m.track_sites ? `<span class="chipx">${esc(m.note[0].toUpperCase() + m.note.slice(1))}</span>` : '';
    let sites = '';
    if (m.track_sites) {
      sites = `<div class="lbl">Куди вколола?${zonesHtml(m, q.site, 'qsite', day)}</div>`;
    }
    const fresh = m.track_sites && firstOnDose(m, day) ? `<span class="newd lg">Перший укол на новій дозі: ${mgs(mgOn(m, day))}</span>` : '';
    body = chips + fresh + quickInfo(m, day) + sites;
    const now = hm(new Date());
    let main;
    if (m.track_sites) main = `<button class="p" data-a="qtake">${ICON_CHECK_L}Зробила · ${esc(q.site.toLowerCase())}</button>`;
    else if (m.dose_options?.length) main = `<span style="font-size:14px;font-weight:700;color:var(--muted2)">Прийняла зараз · ${now}:</span><div class="two">${m.dose_options.map((n) => `<button class="p" data-a="qtake" data-v="${n}">${n} таблетки</button>`).join('')}</div>`;
    else main = `<button class="p" data-a="qtake">${ICON_CHECK_L}Прийняла зараз · ${now}</button>`;
    acts = `${main}
      ${day === todayStr() ? `<button class="s" data-a="qsnooze">${ICON_CLOCK}Нагадати через 15 хв</button>` : ''}
      <div class="two"><button class="t" data-a="qskip">Пропустити</button><button class="t" data-a="qmore">Інший час / коментар</button></div>`;
  }
  const ico = m.track_sites ? ICON_SYR(m.color) : ICON_PILL(m.color);
  root.innerHTML = `<div class="qk" role="dialog" aria-modal="true" aria-label="${esc(m.name)}"><div class="in">
    <div class="top"><span class="ban ${q.late ? 'late' : ''}">${ICON_CLOCK}${esc(ban)}</span><button class="x" data-a="qclose" aria-label="Закрити"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="box"><div class="hd"><span class="big" style="background:${tint(m.color)}">${ico.replace('width="24" height="24"', 'width="32" height="32"')}</span>
      <span><div class="nm">${esc(m.name)}</div><div class="pl">План ${plan} · ${esc(m.track_sites ? mgs(r?.dose_mg ?? mgOn(m, day)) : m.dose_label)}</div></span></div>${body}</div>
    <div class="acts">${acts}</div></div></div>`;
}

let quickTimer;
function quickDone(msg) {
  S.quick.done = msg; renderQuick();
  clearTimeout(quickTimer);
  quickTimer = setTimeout(() => { if (S.quick && S.quick.done === msg) { S.quick = null; renderQuick(); } }, 2500);
}

// ---------- sheet ----------
function openSheet(medId, day, late = false) {
  const m = S.meds.find((x) => x.id === medId); if (!m) return;
  const today = todayStr();
  S.sheet = { m, day, late, edit: false, mode: day === today || late ? 'now' : 'custom', time: day === today ? hm(new Date()) : planHM(m),
    dose: m.dose_options?.[0] ?? null, site: m.track_sites ? suggestSite(m) : null, note: '' };
  const r = S.intakes.get(k(m.id, day));
  if (r) { S.sheet.note = r.note || ''; if (r.dose) S.sheet.dose = r.dose; if (r.site) S.sheet.site = r.site; if (r.taken_at) { S.sheet.time = timeOf(r); S.sheet.mode = 'custom'; } }
  renderSheet();
}

function renderSheet() {
  const sh = S.sheet; const root = $('#sheet-root');
  if (!sh) { root.innerHTML = ''; return; }
  const { m, day } = sh; const today = todayStr();
  const r = S.intakes.get(k(m.id, day));
  const dayLbl = day === today ? 'сьогодні' : fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
  let body;
  if (r && !sh.edit) {
    const t = r.status === 'skipped' ? 'Відмічено як пропуск' : `Відмічено ${ymd(new Date(r.taken_at)) !== r.day ? fmtDay(ymd(new Date(r.taken_at)), { weekday: 'long' }) + ' о ' + timeOf(r) + ' (із запізненням)' : 'о ' + timeOf(r)}` + (r.dose && m.dose_options?.length ? ` · ${r.dose} таб.` : '') + (r.site ? ` · ${r.site}` : '') + (r.dose_mg ? ` · ${String(r.dose_mg).replace('.', ',')} мг` : '');
    body = `<div class="done-box ${r.status === 'skipped' ? 'skip' : ''}">${esc(t)}${r.note ? '<br>' + esc(r.note) : ''}${r.source === 'telegram' ? '<br><small>через Telegram</small>' : ''}</div>
      ${m.track_sites && r.status === 'taken' ? `<div class="lbl">Куди вколола? Тапни, щоб змінити${zonesHtml(m, r.site, 'ssitefix', day)}</div>` : ''}
      <button class="btn ghost" data-a="sedit">${m.track_sites ? 'Змінити час, дозу чи коментар' : 'Змінити'}</button>
      <button class="btn link" data-a="sdel">Скасувати відмітку</button>`;
  } else {
    const doses = m.dose_options?.length ? `<div class="lbl">Скільки таблеток<div class="opts">${m.dose_options.map((n) => `<button class="opt ${sh.dose === n ? 'on' : ''}" data-a="sdose" data-v="${n}">${n} таблетки</button>`).join('')}</div></div>` : '';
    if (m.track_sites && sh.mg == null) sh.mg = Number(r?.dose_mg ?? mgOn(m, day));
    const planMg = m.track_sites ? mgOn(m, day) : null;
    const mg = !m.track_sites ? '' : `<div class="lbl"><div class="row"><span>Доза</span><button type="button" class="linkb" data-a="smgopen">${sh.mgOpen ? 'Сховати' : 'Інша доза'}</button></div>
      ${sh.mgOpen ? `<div class="opts three">${MG.map((v) => `<button class="opt ${Number(sh.mg) === v ? 'on' : ''}" data-a="smg" data-v="${v}">${mgs(v)}${v === planMg ? '<small>за планом</small>' : ''}</button>`).join('')}</div>` : `<div class="mgbox"><b>${mgs(sh.mg)}</b>${firstOnDose(m, day) && Number(sh.mg) === planMg ? '<span class="newd">нова доза</span>' : ''}</div>`}</div>
      ${Number(sh.mg) !== planMg ? `<div class="lbl">Це одноразово чи нова доза?<div class="opts"><button class="opt ${sh.mgStep ? '' : 'on'}" data-a="smgstep" data-v="0">Лише цей укол</button><button class="opt ${sh.mgStep ? 'on' : ''}" data-a="smgstep" data-v="1">Нова доза з цього дня</button></div></div>` : ''}`;
    const sites = m.track_sites ? `<div class="lbl">Куди вколола?${zonesHtml(m, sh.site, 'ssite', day)}</div>` : '';
    const timeSel = day === today || sh.late
      ? `<div class="opts"><button class="opt ${sh.mode === 'now' ? 'on' : ''}" data-a="smode" data-v="now">Зараз · ${hm(new Date())}</button><button class="opt ${sh.mode === 'custom' ? 'on' : ''}" data-a="smode" data-v="custom">Вказати час</button></div>` : '';
    const timeIn = sh.mode === 'custom' ? `<label class="row">Коли<input type="time" data-in="time" value="${esc(sh.time)}"></label>` : '';
    const tShow = sh.mode === 'now' ? hm(new Date()) : sh.time;
    const gap = sh.late ? daysToNext(m) : null;
    const lateInfo = sh.late ? `<div class="done-box skip">Доза за ${esc(fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}, робиш сьогодні.${gap != null && gap < 3 ? ` Наступна за планом через ${gap} дн. — між уколами має бути щонайменше 3 дні, уточни з лікарем, чи зсунути наступну.` : ''}</div>` : '';
    body = `${lateInfo}${doses}${mg}${sites}${timeSel}${timeIn}
      <label class="lbl">Коментар (не обовʼязково)<textarea rows="2" data-in="note" placeholder="Наприклад: поїла раніше, нудило…">${esc(sh.note)}</textarea></label>
      <button class="btn" data-a="ssave">${m.track_sites ? 'Відмітити укол' : 'Прийняла'} · ${tShow}</button>
      <button class="btn link" data-a="sskip">${day === today ? 'Пропускаю сьогодні' : 'Відмітити як пропуск'}</button>`;
  }
  const keepY = root.querySelector('.sh')?.scrollTop || 0;
  root.innerHTML = `<div class="ov ${root.firstElementChild ? 'still' : ''}" role="dialog" aria-modal="true" aria-label="${esc(m.name)}"><button class="bg" data-a="sclose" aria-label="Закрити"></button>
    <div class="sh"><span class="grab"></span><div class="shh"><div><div class="ttl">${esc(m.name)}</div><div class="sub">${m.track_sites ? '' : esc(m.dose_label) + ' · '}${esc(dayLbl)} · план ${planHM(m)}${m.note ? ' · ' + esc(m.note) : ''}</div></div><button class="shx" data-a="sclose" aria-label="Закрити"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>${body}</div></div>`;
  root.querySelector('.sh').scrollTop = keepY;
}

// ---------- Мунджаро: самопочуття, вода, сон, вага, активність ----------
const SLOTS = [{ id: 'morning', name: 'Ранок' }, { id: 'day', name: 'День' }, { id: 'evening', name: 'Вечір' }];
const SYMPTOMS = ['Нудота', 'Біль у животі', 'Немає апетиту', 'Печія / відрижка', 'Здуття', 'Закреп', 'Діарея', 'Блювання', 'Слабкість', 'Шкіра'];
const EXERCISES = [['Вставання зі стільця', '2 × 8'], ['Віджимання від стіни', '2 × 8–10'], ['Тяга еспандера', '2 × 10'], ['Сідничний місток', '2 × 10']];
const slotTimes = () => S.settings?.checkin_times?.length === 3 ? S.settings.checkin_times : ['10:30', '16:00', '22:30'];
const litres = (ml) => (Math.round(ml / 100) / 10).toLocaleString('uk-UA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ICON_BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

async function loadMj() {
  const since = new Date(); since.setDate(since.getDate() - 200); const s = ymd(since);
  const [c, w, b, a] = await Promise.all([
    sb.from('checkins').select('*').gte('day', s),
    sb.from('water_logs').select('*').gte('day', s).order('created_at'),
    sb.from('body_logs').select('*').order('day'),
    sb.from('activity_logs').select('*').gte('day', s)
  ]);
  S.mj = { checkins: c.data || [], water: w.data || [], body: b.data || [], activity: a.data || [] };
}
const injMed = () => S.meds.find((m) => m.track_sites && m.active) || S.meds.find((m) => m.track_sites);
function firstInjection(m) {
  let f = null; for (const r of S.intakes.values()) if (r.med_id === m.id && r.status === 'taken' && (!f || r.day < f)) f = r.day; return f;
}
function currentSlot() {
  const now = hm(new Date()); const t = slotTimes();
  if (now >= t[2]) return 'evening'; if (now >= t[1]) return 'day'; return 'morning';
}
const checkinOf = (day, slot) => S.mj.checkins.find((c) => c.day === day && c.slot === slot);
const waterOn = (day) => S.mj.water.filter((w) => w.day === day).reduce((a, w) => a + w.ml, 0);
function sleepMins(c) {
  if (!c?.sleep_start || !c?.sleep_end) return null;
  const toM = (t) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m; };
  let d = toM(c.sleep_end) - toM(c.sleep_start); if (d < 0) d += 1440; return d;
}
const fmtMins = (m) => `${Math.floor(m / 60)} год${m % 60 ? ' ' + (m % 60) + ' хв' : ''}`;
const mjd = () => S.mjDay || todayStr();
function shiftDay(d, n) { const x = parseYmd(d); x.setDate(x.getDate() + n); return ymd(x); }
function dayLabel(d) { const t = todayStr(); return d === t ? 'Сьогодні' : d === shiftDay(t, -1) ? 'Вчора' : fmtDay(d, { weekday: 'short', day: 'numeric', month: 'long' }); }
function dayBar() {
  const d = mjd(), t = todayStr();
  return `<div class="daybar"><button class="shx" data-a="mjday" data-v="-1" aria-label="Попередній день">‹</button>
    <label class="dbl"><b>${esc(dayLabel(d))}</b><small>${d === t ? 'торкнись, щоб вибрати інший день' : 'запис за минулий день'}</small><input type="date" data-mjdate max="${t}" value="${d}" aria-label="Вибрати день"></label>
    <button class="shx" data-a="mjday" data-v="1" aria-label="Наступний день" ${d >= t ? 'disabled' : ''}>›</button></div>`;
}
function weekDays(off = 0) { const d = new Date(); d.setDate(d.getDate() + off * 7); const dow = (d.getDay() + 6) % 7; return [0, 1, 2, 3, 4, 5, 6].map((i) => { const x = new Date(d); x.setDate(d.getDate() - dow + i); return ymd(x); }); }
const activityOn = (day) => S.mj.activity.find((a) => a.day === day && a.done);
const lastBody = (f) => [...S.mj.body].reverse().find((b) => b[f] != null);

function mjHead(title, sub, back = true) {
  return `<header class="head"><div style="display:flex;align-items:center;gap:10px">${back ? `<button class="shx" data-a="mjback" aria-label="Назад">${ICON_BACK}</button>` : ''}<div><div class="date">${esc(sub)}</div><h1>${esc(title)}</h1></div></div></header>`;
}

function mjOverview() {
  const today = todayStr(); const m = injMed(); const st = S.settings || {};
  let prog = '', inj = '';
  if (m) {
    prog = dosePanel(m);
    const nx = nextDue(m); const r = S.intakes.get(k(m.id, today));
    const sug = suggestSite(m);
    const when = r && r.status === 'taken' ? `Зроблено сьогодні о ${timeOf(r)}` : nx ? `${fmtDay(nx.day, { weekday: 'long', day: 'numeric', month: 'long' })} · ${planHM(m)}` : '';
    const badge = r ? '' : nx ? (nx.until === 0 ? 'сьогодні' : nx.until === 1 ? 'завтра' : `через ${nx.until} дн.`) : '';
    const lt = takenOf(m).pop();
    if (lt) inj = `<button class="lastz" data-a="open" data-id="${m.id}" data-day="${lt.day}"><span><small>Останній укол · ${esc(fmtDay(lt.day, { weekday: 'short', day: 'numeric', month: 'long' }))}</small><b>${esc(lt.site || 'зону не вказано')}</b></span><em>Змінити</em></button>`;
    inj += `<button class="injbig" ${nx && nx.until === 0 ? `data-a="open" data-id="${m.id}" data-day="${today}"` : 'data-a="noop"'}>
      <span class="row" style="color:#fff"><span style="text-align:left"><b style="display:block;font-size:16px">${r ? 'Укол' : 'Наступний укол'}</b><small style="color:var(--plum-muted);font-size:13px">${esc(when)}${nx && !r ? ' · <b class="lime">' + mgs(mgOn(m, nx.day)) + '</b>' : ''}</small></span>${badge ? `<span class="bdg">${badge}</span>` : ''}</span>
      <span class="sites">${SITES.map((s) => `<i class="${s === sug && !r ? 'on' : ''}">${esc(s.replace('ліворуч', 'Л').replace('праворуч', 'П').replace('ліве', 'Л').replace('праве', 'П'))}</i>`).join('')}</span>
      <small style="color:var(--plum-muted);font-size:12px;text-align:left">Це порада. Зону вибираєш сама, коли відмічаєш укол.</small></button>`;
  }
  const lb = lastBody('weight_kg');
  const tile = (sub, t, v, s2, viz = '') => `<button class="tile" data-a="mjsub" data-v="${sub}"><span>${t}</span><b>${v}</b><small>${s2}</small>${viz}</button>`;
  const wts = [st.weight_start ? Number(st.weight_start) : null, ...S.mj.body.filter((b) => b.weight_kg != null).map((b) => Number(b.weight_kg))].filter((v) => v != null).slice(-8);
  let spark = '';
  if (wts.length > 1) { const hi = Math.max(...wts), lo = Math.min(...wts), rg = hi - lo || 1; spark = `<svg class="tviz" width="56" height="28" viewBox="0 0 56 28" aria-hidden="true"><polyline fill="none" stroke="#6c5ce7" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${wts.map((v, i) => `${(i * 52 / (wts.length - 1) + 2).toFixed(1)},${(2 + (hi - v) / rg * 24).toFixed(1)}`).join(' ')}"/></svg>`; }
  return `<header class="head"><div><div class="date">${esc(new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' }))}</div><h1>Мунджаро</h1></div></header>
    ${prog}${inj ? `<div style="margin:12px 22px 0">${inj}</div>` : ''}
    <div class="tiles">
      ${tile('weight', 'Вага', lb ? `${String(lb.weight_kg).replace('.', ',')} кг` : (st.weight_start ? `${String(st.weight_start).replace('.', ',')} кг` : '—'), st.weight_goal ? `ціль ${String(st.weight_goal).replace('.', ',')}` : 'додай зважування', spark)}
      ${tile('weight', 'Обʼєми', 'см', 'раз на 2–4 тижні')}
    </div>
    ${issuesHtml()}
    <div style="margin:10px 22px 0"><button class="btn ghost" data-a="report" style="width:100%">Звіт для лікаря</button></div>`;
}

function mjWater() {
  const today = mjd(); const st = S.settings || {};
  const goal = st.water_goal_ml || 3000, bottle = st.bottle_ml || 1180, glass = st.glass_ml || 250;
  const wt = waterOn(today); const n = Math.ceil(goal / bottle);
  const bottles = Array.from({ length: n }, (_, i) => {
    const cap = Math.min(bottle, goal - i * bottle); const f = Math.max(0, Math.min(1, (wt - i * bottle) / bottle));
    const h = Math.round(150 * f) ;
    return `<div class="btl"><svg width="70" height="150" viewBox="0 0 90 190" aria-hidden="true">
      <rect x="30" y="2" width="30" height="16" rx="5" fill="#2b2540"/><rect x="18" y="16" width="54" height="10" rx="4" fill="#463d66"/>
      <clipPath id="bc${i}"><path d="M14 30 H76 L68 182 Q67 188 61 188 H29 Q23 188 22 182 Z"/></clipPath>
      <path d="M14 30 H76 L68 182 Q67 188 61 188 H29 Q23 188 22 182 Z" style="fill:var(--accent-soft);stroke:var(--track)" stroke-width="2"/>
      <rect x="0" y="${188 - Math.round(158 * f)}" width="90" height="${Math.round(158 * f)}" fill="#3fa3e0" opacity=".85" clip-path="url(#bc${i})"/>
      <path d="M76 50 Q90 52 88 80 Q86 104 72 104" fill="none" stroke="#463d66" stroke-width="7" stroke-linecap="round"/></svg>
      <small>${cap < bottle ? litres(cap) + ' л' : 'пляшка ' + (i + 1)}</small></div>`;
  }).join('');
  const log = S.mj.water.filter((w) => w.day === today).slice().reverse().map((w) =>
    `<div class="mrow"><span class="f">+${w.ml} мл<small>${w.day === todayStr() ? hm(new Date(w.created_at)) : 'додано ' + esc(fmtDay(ymd(new Date(w.created_at)), { day: 'numeric', month: 'short' }))}</small></span><button class="shx" data-a="mjwdel" data-id="${w.id}" aria-label="Видалити">✕</button></div>`).join('');
  const mc = checkinOf(today, 'morning'); const ck = S.sleepDraft || { start: mc?.sleep_start?.slice(0, 5) || '', end: mc?.sleep_end?.slice(0, 5) || '', q: mc?.sleep_quality ?? null };
  S.sleepDraft = ck;
  const sm = sleepMins({ sleep_start: ck.start, sleep_end: ck.end });
  return mjHead('Вода і сон', 'Вода й сон за день') + dayBar() + `
    <div class="panel">
      <div class="row" style="color:var(--ink)"><span style="font-size:26px;font-weight:800">${litres(wt)} <span style="font-size:15px;color:var(--muted)">з ${litres(goal)} л</span></span><span style="font-size:12px">${wt >= goal ? 'ціль виконано' : 'ще ' + litres(goal - wt) + ' л'}</span></div>
      <div class="btls">${bottles}</div>
      <div class="opts" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <button class="opt" data-a="mjw" data-v="${Math.round(bottle / 2)}">½ пляшки</button>
        <button class="opt on" data-a="mjw" data-v="${bottle}">Пляшка</button>
        <button class="opt" data-a="mjw" data-v="${glass}">Склянка</button></div>
      <p style="font-size:12px">Пляшка Stanley — ${litres(bottle)} л, склянка — ${glass} мл. Пий потроху протягом дня.</p>
      ${log}
    </div>
    <div class="panel"><h3>Сон ${today === todayStr() ? 'минулої ночі' : 'в ніч перед цим днем'}</h3>
      <div class="opts"><label class="lbl">Заснула<input type="time" data-sin="start" value="${esc(ck.start)}"></label><label class="lbl">Прокинулась<input type="time" data-sin="end" value="${esc(ck.end)}"></label></div>
      <div class="seg">${['Погано', 'Нормально', 'Добре'].map((l, i) => `<button type="button" class="${ck.q === i ? 'on' : ''}" data-a="mjsq" data-v="${i}">${l}</button>`).join('')}</div>
      ${sm != null ? `<p style="font-size:13px">Тривалість: <b>${fmtMins(sm)}</b></p>` : ''}
      <button class="btn" data-a="mjsleep">Зберегти сон</button></div>`;
}

const MEASURES = [
  ['waist_cm', 'Талія', 'найвужче місце, приблизно на 2–3 см вище пупка'],
  ['belly_cm', 'Живіт', 'на рівні пупка'],
  ['hips_cm', 'Стегна (сідниці)', 'по найширшій частині сідниць, ноги разом'],
  ['chest_cm', 'Груди', 'під пахвами, по найвищій точці грудей'],
  ['thigh_cm', 'Стегно', 'найширше місце одного стегна, завжди тієї самої ноги'],
  ['arm_cm', 'Плече', 'посередині між плечем і ліктем, рука розслаблена']
];
const n1 = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
function mjWeight() {
  const bd = mjd(); const ex = S.mj.body.find((b) => b.day === bd) || {}; const st = S.settings || {}; const rows = S.mj.body.filter((b) => b.weight_kg != null);
  const start = Number(st.weight_start || rows[0]?.weight_kg || 0), goal = Number(st.weight_goal || 0);
  let chart = '';
  if (start) {
    const pts = [{ day: 'старт', v: start }, ...rows.map((r) => ({ day: r.day, v: Number(r.weight_kg) }))].slice(-12);
    const vals = pts.map((p) => p.v).concat(goal ? [goal] : []); const hi = Math.max(...vals) + 1, lo = Math.min(...vals) - 1;
    const X = (i) => 20 + i * (290 / Math.max(1, pts.length - 1)), Y = (v) => 10 + (hi - v) / (hi - lo) * 100;
    chart = `<svg viewBox="0 0 320 120" width="100%" role="img" aria-label="Графік ваги">
      ${goal ? `<line x1="10" x2="315" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#9bd43f" stroke-width="2" stroke-dasharray="5 5"/><text x="312" y="${Y(goal) - 5}" font-size="10" text-anchor="end" fill="#4d7c0f">ціль ${goal}</text>` : ''}
      ${pts.length > 1 ? `<polyline fill="none" stroke="#6c5ce7" stroke-width="3" stroke-linejoin="round" points="${pts.map((p, i) => `${X(i)},${Y(p.v)}`).join(' ')}"/>` : ''}
      ${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.v)}" r="5" fill="#6c5ce7"/>`).join('')}</svg>`;
  }
  const cur = rows.length ? Number(rows[rows.length - 1].weight_kg) : start;
  const list = [...S.mj.body].reverse().slice(0, 10).map((b) => {
    const parts = [b.weight_kg != null ? n1(b.weight_kg) + ' кг' : null, ...MEASURES.filter(([f]) => b[f] != null).map(([f, l]) => `${l.split(' ')[0].toLowerCase()} ${n1(b[f])}`)].filter(Boolean);
    return `<div class="mrow"><span class="f"><b>${esc(fmtDay(b.day, { day: 'numeric', month: 'long' }))}</b><small>${esc(parts.join(' · '))}</small></span><button class="shx" data-a="mjbdel" data-id="${b.id}" aria-label="Видалити">✕</button></div>`;
  }).join('');
  // зміни обʼємів: перший замір → останній
  const mrows = MEASURES.map(([f, l]) => {
    const vals = S.mj.body.filter((b) => b[f] != null); if (!vals.length) return '';
    const a = Number(vals[0][f]), z = Number(vals[vals.length - 1][f]); const d = Math.round((z - a) * 10) / 10;
    return `<div class="row" style="color:var(--ink);font-weight:500"><span>${l}</span><span><b>${n1(z)} см</b>${vals.length > 1 ? ` <small style="color:${d <= 0 ? 'var(--ok-ink)' : '#b45309'}">${d <= 0 ? '−' : '+'}${n1(Math.abs(d))}</small>` : ''}</span></div>`;
  }).join('');
  return mjHead('Вага й обʼєми', 'Раз на тиждень, зранку') + `
    <div class="panel"><div class="row" style="color:var(--ink)"><span style="font-size:28px;font-weight:800">${cur ? String(cur).replace('.', ',') : '—'} <span style="font-size:15px;color:var(--muted)">кг</span></span>
      <span style="font-size:12px">${start && cur ? (cur <= start ? '−' : '+') + String(Math.abs(Math.round((start - cur) * 10) / 10)).replace('.', ',') + ' кг від старту' : ''}${goal && cur ? ' · до цілі ' + String(Math.max(0, Math.round((cur - goal) * 10) / 10)).replace('.', ',') : ''}</span></div>${chart}</div>
    <div class="panel"><h3>${ex.id ? 'Запис за день' : 'Новий запис'}</h3>${dayBar().replace('class="daybar"', 'class="daybar in"')}
      <label class="lbl">Вага, кг<input type="number" step="0.1" inputmode="decimal" data-bin="weight_kg" placeholder="напр. 107,4" value="${ex.weight_kg ?? ''}"></label>
      <p style="font-size:12px">Зважуйся в той самий день тижня, зранку, після туалету — так цифри можна порівнювати.</p>
      <details class="meas"><summary>Обʼєми, см · раз на 2–4 тижні</summary>
        ${MEASURES.map(([f, l, hint]) => `<label class="lbl">${l}<small>${hint}</small><input type="number" step="0.5" inputmode="decimal" data-bin="${f}" placeholder="см" value="${ex[f] ?? ''}"></label>`).join('')}
        <p style="font-size:12px">Міряй зранку, стоячи, розслаблено, на видиху. Сантиметр горизонтально, щільно, але не втискаючи.</p>
      </details>
      <button class="btn" data-a="mjbody">Зберегти · ${esc(dayLabel(bd).toLowerCase())}</button></div>
    ${mrows ? `<div class="panel"><h3>Обʼєми · зміна від першого заміру</h3>${mrows}</div>` : ''}
    ${list ? `<div class="panel"><h3>Історія</h3>${list}</div>` : ''}
    <div class="panel"><h3>Старт і ціль</h3>
      <div class="opts"><label class="lbl">Стартова вага, кг<input type="number" step="0.1" inputmode="decimal" data-gin="start" value="${st.weight_start ?? ''}"></label><label class="lbl">Ціль, кг<input type="number" step="0.1" inputmode="decimal" data-gin="goal" value="${st.weight_goal ?? ''}"></label></div>
      <button class="btn ghost" data-a="mjgoal">Зберегти старт і ціль</button></div>`;
}

function mjActivity() {
  const plan = S.settings?.activity_plan || []; const today = todayStr(); const off = S.actWeek || 0; const wd = weekDays(off);
  const rows = wd.map((d) => {
    const dow = parseYmd(d).getDay(); const p = plan.find((x) => x.dow === dow); const on = !!activityOn(d);
    return `<button class="arow ${d === today ? 'today' : ''}" data-a="mjact" data-day="${d}" ${d > today ? 'disabled' : ''}><span class="cb ${on ? 'on' : ''}">${on ? ICON_CHECK : ''}</span><b>${WD[(dow + 6) % 7]}</b><span>${esc(p?.title || '—')}</span></button>`;
  }).join('');
  const wl = off === 0 ? 'Цей тиждень' : off === -1 ? 'Минулий тиждень' : `${fmtDay(wd[0], { day: 'numeric', month: 'short' })} – ${fmtDay(wd[6], { day: 'numeric', month: 'short' })}`;
  return mjHead('Активність', 'Відмічай за самопочуттям') + `
    <div class="daybar"><button class="shx" data-a="mjweek" data-v="-1" aria-label="Попередній тиждень">‹</button><span class="dbl"><b>${esc(wl)}</b><small>${wd.filter((d) => activityOn(d)).length} / 7 днів</small></span><button class="shx" data-a="mjweek" data-v="1" aria-label="Наступний тиждень" ${off >= 0 ? 'disabled' : ''}>›</button></div>
    <div class="panel" style="gap:0">${rows}</div>
    <div class="panel"><h3>Силове вдома · вт, пт</h3>${EXERCISES.map(([a, b]) => `<div class="row" style="color:var(--ink);font-weight:500"><span>${a}</span><b>${b}</b></div>`).join('')}
      <p style="font-size:12px">Болить — не роби через силу, зменш амплітуду.</p></div>`;
}

function openCheckin(slot) {
  const today = mjd(); const c = checkinOf(today, slot);
  S.ck = { slot, symptoms: new Set(c?.symptoms || []), severity: c?.severity ?? null, appetite: c?.appetite ?? null, energy: c?.energy ?? null, protein: c?.protein ?? null,
    sleep_start: c?.sleep_start?.slice(0, 5) || '', sleep_end: c?.sleep_end?.slice(0, 5) || '', sleep_quality: c?.sleep_quality ?? null, note: c?.note || '' };
  S.view = 'mj'; S.mjSub = 'checkin'; render(); window.scrollTo(0, 0);
}
async function quickOk(slot) {
  const today = S.mjSub === 'checkin' ? mjd() : todayStr(); const prev = checkinOf(today, slot) || {};
  const c = S.ck && S.ck.slot === slot ? S.ck : null;
  const row = { day: today, slot, symptoms: [], severity: 0, appetite: prev.appetite ?? 0, energy: prev.energy ?? 1,
    sleep_start: slot === 'morning' ? (c?.sleep_start || prev.sleep_start || null) : null, sleep_end: slot === 'morning' ? (c?.sleep_end || prev.sleep_end || null) : null,
    sleep_quality: slot === 'morning' ? (c?.sleep_quality ?? prev.sleep_quality ?? null) : null, protein: slot === 'evening' ? (c?.protein ?? prev.protein ?? null) : null, note: prev.note || null };
  const { data, error } = await sb.from('checkins').upsert(row, { onConflict: 'user_id,day,slot' }).select().single();
  if (error) return toast('Не вдалося зберегти');
  S.mj.checkins = S.mj.checkins.filter((x) => !(x.day === today && x.slot === slot)).concat(data);
  S.ck = null; if (S.mjSub === 'checkin') { S.mjSub = null; if (S.mjFrom === 'today') leaveMj(); } render(); toast('Записала: усе добре');
}
function mjCheckin() {
  const today = mjd(); const c = S.ck; const t = slotTimes();
  const segq = (field, labels) => `<div class="seg">${labels.map((l, i) => `<button type="button" class="${c[field] === i ? 'on' : ''}" data-a="mjcf" data-f="${field}" data-v="${i}">${l}</button>`).join('')}</div>`;
  const tabs = SLOTS.map((s, i) => { const d = !!checkinOf(today, s.id); return `<button class="slot ${c.slot === s.id ? 'on' : ''} ${d ? 'done' : ''}" data-a="mjcheck" data-v="${s.id}"><b>${s.name}</b><small>${t[i]}${d ? ' · ✓' : ''}</small></button>`; }).join('');
  const none = c.symptoms.size === 0;
  const danger = c.severity === 3 || ((c.symptoms.has('Біль у животі') || c.symptoms.has('Блювання')) && c.severity >= 2);
  return mjHead('Самопочуття', 'Три короткі відмітки на день') + dayBar() + `
    <div class="slots">${tabs}</div>
    <div style="margin:10px 22px 0"><button class="btn okbtn" data-a="mjok" data-v="${c.slot}" style="width:100%">Все добре — без симптомів</button></div>
    ${c.slot === 'morning' ? `<div class="panel"><h3>Сон</h3><div class="opts"><label class="lbl">Заснула<input type="time" data-cin="sleep_start" value="${esc(c.sleep_start)}"></label><label class="lbl">Прокинулась<input type="time" data-cin="sleep_end" value="${esc(c.sleep_end)}"></label></div>${segq('sleep_quality', ['Погано', 'Нормально', 'Добре'])}</div>` : ''}
    <div class="panel"><h3>Що зараз відчуваєш?</h3><div class="chips">${SYMPTOMS.map((s) => `<button type="button" class="opt ${c.symptoms.has(s) ? 'on' : ''}" data-a="mjsym" data-v="${esc(s)}">${esc(s)}</button>`).join('')}<button type="button" class="opt ${none ? 'on' : ''}" data-a="mjsym" data-v="">Нічого</button></div></div>
    <div class="panel"><h3>Наскільки сильно?</h3>${segq('severity', ['Немає', 'Легко', 'Помірно', 'Сильно'])}</div>
    ${danger ? '<div class="panel warn"><b>Будь уважна</b><p>Сильний постійний біль у животі (особливо з віддачею в спину), багаторазове блювання, неможливість пити, сильне запаморочення або дуже мало сечі — звернись до лікаря терміново.</p></div>' : ''}
    <div class="panel"><h3>Апетит</h3>${segq('appetite', ['Звичайний', 'Знизився', 'Майже нема'])}</div>
    <div class="panel"><h3>Енергія</h3>${segq('energy', ['Мало', 'Норм', 'Багато'])}</div>
    ${c.slot === 'evening' ? `<div class="panel"><h3>Білок за день</h3>${segq('protein', ['Мало', 'Норм', 'Добре'])}</div>` : ''}
    <div class="panel"><label class="lbl">Коментар (не обовʼязково)<textarea rows="2" data-cin="note">${esc(c.note)}</textarea></label>
      <button class="btn" data-a="mjcsave">Зберегти · ${SLOTS.find((s) => s.id === c.slot).name.toLowerCase()}</button></div>
    <div class="panel"><div class="nrow"><span>Нагадування<small>${t.join(', ')} — на телефон і в Telegram</small></span><button class="sw" role="switch" aria-checked="${!!S.settings?.checkin_reminders}" data-a="mjrem" aria-label="Нагадування про самопочуття"></button></div></div>`;
}

function leaveMj() {
  if (S.mjFrom === 'today') S.view = 'today';
  S.iss = null; S.mjSub = null; S.ck = null; S.sleepDraft = null; S.mjDay = null; S.mjFrom = null;
}
function mjView() {
  if (!S.mj) return '<div class="boot">Завантаження…</div>';
  if (S.mjSub === 'issue' && S.iss) return issueView();
  if (S.mjSub === 'water') return mjWater();
  if (S.mjSub === 'weight') return mjWeight();
  if (S.mjSub === 'activity') return mjActivity();
  if (S.mjSub === 'checkin' && S.ck) return mjCheckin();
  return mjOverview();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-a]'); if (!el || !el.dataset.a.startsWith('mj')) return;
  const a = el.dataset.a; const today = todayStr();
  if (a === 'mjback') { if (S.view === 'settings' || S.view === 'report') S.view = 'meds'; leaveMj(); render(); window.scrollTo(0, 0); }
  else if (a === 'mjsub') { S.mjSub = el.dataset.v; S.sleepDraft = null; S.mjDay = null; S.mjFrom = null; S.actWeek = 0; render(); window.scrollTo(0, 0); }
  else if (a === 'mjcheck') { if (S.mjSub !== 'checkin') { S.mjDay = null; S.mjFrom = null; } openCheckin(el.dataset.v); }
  else if (a === 'mjok') quickOk(el.dataset.v);
  else if (a === 'mjw') {
    const ml = Number(el.dataset.v); const wday = el.dataset.day || mjd();
    const { data, error } = await sb.from('water_logs').insert({ day: wday, ml }).select().single();
    if (error && isNetErr(error)) { const row = { day: wday, ml }; enqueue({ t: 'water', row }); S.mj.water.push({ ...row, id: 'off-' + Date.now(), created_at: new Date().toISOString() }); render(); return toast(`+${ml} мл · збережу, щойно зʼявиться інтернет`); }
    if (error) return toast('Не вдалося зберегти');
    S.mj.water.push(data); render(); toast(`+${ml} мл${wday !== today ? ' · ' + dayLabel(wday).toLowerCase() : ''}`, async () => { S.toast = null; renderToast(); await sb.from('water_logs').delete().eq('id', data.id); S.mj.water = S.mj.water.filter((w) => w.id !== data.id); render(); });
  }
  else if (a === 'mjwdel') { const id = el.dataset.id; await sb.from('water_logs').delete().eq('id', id); S.mj.water = S.mj.water.filter((w) => w.id !== id); render(); }
  else if (a === 'mjsq') { S.sleepDraft.q = Number(el.dataset.v); render(); }
  else if (a === 'mjsleep') {
    const d = S.sleepDraft; const sday = mjd(); const prev = checkinOf(sday, 'morning');
    const row = { day: sday, slot: 'morning', sleep_start: d.start || null, sleep_end: d.end || null, sleep_quality: d.q, symptoms: prev?.symptoms || [] };
    const { data, error } = await sb.from('checkins').upsert(row, { onConflict: 'user_id,day,slot' }).select().single();
    if (error) return toast('Не вдалося зберегти: ' + error.message);
    S.mj.checkins = S.mj.checkins.filter((c) => !(c.day === sday && c.slot === 'morning')).concat(data); S.sleepDraft = null; render(); toast('Сон збережено');
  }
  else if (a === 'mjbody') {
    const val = (f) => parseFloat(String(document.querySelector(`[data-bin="${f}"]`)?.value || '').replace(',', '.'));
    const bday = mjd(); const prev = S.mj.body.find((b) => b.day === bday) || {};
    const row = { day: bday }; let any = false;
    const w = val('weight_kg'); if (w > 30 && w < 300) { row.weight_kg = w; any = true; } else row.weight_kg = prev.weight_kg ?? null;
    for (const [f] of MEASURES) { const v = val(f); if (v > 10 && v < 250) { row[f] = v; any = true; } else row[f] = prev[f] ?? null; }
    if (!any) return toast('Введи вагу або хоча б один обʼєм');
    const { data, error } = await sb.from('body_logs').upsert(row, { onConflict: 'user_id,day' }).select().single();
    if (error) return toast('Не вдалося зберегти: ' + error.message);
    S.mj.body = S.mj.body.filter((b) => b.day !== bday).concat(data).sort((x, y) => x.day < y.day ? -1 : 1); render(); toast('Збережено');
  }
  else if (a === 'mjgoal') {
    const num = (f) => { const v = parseFloat(String(document.querySelector(`[data-gin="${f}"]`)?.value || '').replace(',', '.')); return v > 30 && v < 300 ? Math.round(v * 10) / 10 : null; };
    const ws = num('start'), wg = num('goal');
    if (ws == null && wg == null) return toast('Введи вагу від 30 до 300 кг');
    await updateSettings({ weight_start: ws, weight_goal: wg }); toast('Старт і ціль збережено');
  }
  else if (a === 'mjbdel') { const id = el.dataset.id; await sb.from('body_logs').delete().eq('id', id); S.mj.body = S.mj.body.filter((b) => b.id !== id); render(); }
  else if (a === 'mjact') {
    const d = el.dataset.day; const cur = S.mj.activity.find((x) => x.day === d);
    if (cur && cur.done) { await sb.from('activity_logs').delete().eq('id', cur.id); S.mj.activity = S.mj.activity.filter((x) => x.id !== cur.id); }
    else { const { data, error } = await sb.from('activity_logs').upsert({ day: d, done: true }, { onConflict: 'user_id,day' }).select().single(); if (error) return toast('Не вдалося зберегти'); S.mj.activity = S.mj.activity.filter((x) => x.day !== d).concat(data); }
    render();
  }
  else if (a === 'mjsym') { const v = el.dataset.v; if (!v) S.ck.symptoms.clear(); else if (S.ck.symptoms.has(v)) S.ck.symptoms.delete(v); else S.ck.symptoms.add(v); render(); }
  else if (a === 'mjcf') { const f = el.dataset.f; const v = Number(el.dataset.v); S.ck[f] = S.ck[f] === v ? null : v; render(); }
  else if (a === 'mjcsave') {
    const c = S.ck; const cday = mjd();
    const row = { day: cday, slot: c.slot, symptoms: [...c.symptoms], severity: c.severity, appetite: c.appetite, energy: c.energy, protein: c.slot === 'evening' ? c.protein : null,
      sleep_start: c.slot === 'morning' ? c.sleep_start || null : null, sleep_end: c.slot === 'morning' ? c.sleep_end || null : null, sleep_quality: c.slot === 'morning' ? c.sleep_quality : null, note: c.note.trim() || null };
    const { data, error } = await sb.from('checkins').upsert(row, { onConflict: 'user_id,day,slot' }).select().single();
    if (error) return toast('Не вдалося зберегти: ' + error.message);
    S.mj.checkins = S.mj.checkins.filter((x) => !(x.day === cday && x.slot === c.slot)).concat(data);
    const back = S.mjFrom === 'today'; S.mjSub = null; S.ck = null; if (back) leaveMj(); render(); window.scrollTo(0, 0); toast('Самопочуття збережено');
  }
  else if (a === 'mjday') setMjDay(shiftDay(mjd(), Number(el.dataset.v)));
  else if (a === 'mjweek') { S.actWeek = Math.min(0, (S.actWeek || 0) + Number(el.dataset.v)); render(); }
  else if (a === 'mjckdel') { const id = el.dataset.id; const { error } = await sb.from('checkins').delete().eq('id', id); if (error) return toast('Не вдалося видалити'); S.mj.checkins = S.mj.checkins.filter((c) => c.id !== id); render(); }
  else if (a === 'mjrem') updateSettings({ checkin_reminders: !S.settings.checkin_reminders });
});
function setMjDay(d) {
  const t = todayStr(); if (!d || d > t) d = t;
  S.mjDay = d === t ? null : d; S.sleepDraft = null;
  if (S.mjSub === 'checkin' && S.ck) openCheckin(S.ck.slot); else render();
}
document.addEventListener('change', (e) => { if (e.target.dataset && 'mjdate' in e.target.dataset) setMjDay(e.target.value); });
// дата старту: перемалювати редактор лише після вибору (щоб не закривати календар iOS)
document.addEventListener('change', (e) => {
  if (e.target.dataset?.ein !== 'start_date' || !S.ed) return;
  S.ed.start_date = e.target.value;
  if (S.ed.start_date && S.ed.kind === 'weekly' && S.ed.weekdays.length <= 1) S.ed.weekdays = [parseYmd(S.ed.start_date).getDay()];
  renderEditor();
});
document.addEventListener('input', (e) => {
  const d = e.target.dataset || {};
  if (d.cin && S.ck) S.ck[d.cin] = e.target.value;
  if (d.sin && S.sleepDraft) S.sleepDraft[d.sin] = e.target.value;
});

// ---------- med editor ----------
const COLORS = ['#e6a700', '#3fa3e0', '#e66aa8', '#6c5ce7', '#2bb39a', '#f0784a', '#8a7f9e'];
function openEditor(id) {
  const m = id ? S.meds.find((x) => x.id === id) : null;
  S.ed = m ? {
    id: m.id, name: m.name, inj: !!m.track_sites, dose_label: m.dose_label, doses: (m.dose_options || []).join(', '),
    kind: m.kind, weekdays: [...wdays(m)], interval_days: m.interval_days || 2, start_date: m.start_date || '',
    plan_time: planHM(m), window_label: m.window_label || '', note: m.note || '', color: m.color,
    remind: m.remind_before_min, follow: m.followup_after_min, late: m.late_window_days || 0, active: m.active, confirmDel: false, err: '',
    stock: (() => { const st = stockOf(m); return st ? String(Math.round(st.left * 10) / 10) : ''; })(), stock0: (() => { const st = stockOf(m); return st ? String(Math.round(st.left * 10) / 10) : ''; })(),
    per: String(m.stock_per_dose ?? 1), unit: m.stock_unit || 'таб.'
  } : { late: 0, stock: '', stock0: '', per: '1', unit: 'таб.', id: null, name: '', inj: false, dose_label: '', doses: '', kind: 'daily', weekdays: [], interval_days: 2, start_date: todayStr(),
    plan_time: '09:00', window_label: '', note: '', color: COLORS[S.meds.length % COLORS.length], remind: 5, follow: 15, active: true, confirmDel: false, err: '' };
  renderEditor();
}
function renderEditor() {
  const e = S.ed; const root = $('#editor-root');
  if (!e) { root.innerHTML = ''; return; }
  const edMed = e.inj && e.id ? S.meds.find((x) => x.id === e.id && x.track_sites && stepsOf(x).length) : null;
  const seg = (field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${e[field] === v ? 'on' : ''}" data-a="edset" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const sel = (field, vals, fmt) => `<select data-ein="${field}">${vals.map((v) => `<option value="${v}" ${Number(e[field]) === v ? 'selected' : ''}>${fmt(v)}</option>`).join('')}</select>`;
  const sched = e.kind === 'weekly'
    ? `<div class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="opt ${e.weekdays.includes(d) ? 'on' : ''}" data-a="edday" data-v="${d}">${WD_SHORT[d]}</button>`).join('')}</div>`
    : e.kind === 'interval'
      ? `<div class="row">Кожні<input type="number" min="2" max="365" inputmode="numeric" data-ein="interval_days" value="${e.interval_days}" style="width:90px">днів</div>` : '';
  root.innerHTML = `<div class="ov" role="dialog" aria-modal="true" aria-label="Ліки"><button class="bg" data-a="edclose" aria-label="Закрити"></button>
    <div class="sh"><span class="grab"></span><div class="shh"><div class="ttl">${e.id ? 'Змінити ліки' : 'Нові ліки'}</div><button class="shx" data-a="edclose" aria-label="Закрити"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <label class="lbl">Назва<input type="text" data-ein="name" value="${esc(e.name)}" placeholder="Напр. Вітамін D"></label>
    <div class="lbl">Тип${seg('inj', [[false, 'Таблетки'], [true, 'Укол']])}</div>
    ${edMed ? `<div class="lbl">Доза${doseRowHtml(edMed)}</div>` : `<label class="lbl">Дозування<input type="text" data-ein="dose_label" value="${esc(e.dose_label)}" placeholder="Напр. 2 × 50 мг або 1 таблетка"></label>`}
    ${e.inj ? '' : `<label class="lbl">Варіанти кількості (необовʼязково)<input type="text" inputmode="numeric" data-ein="doses" value="${esc(e.doses)}" placeholder="Напр. 2, 3 — зʼявляться кнопки вибору"></label>`}
    <div class="lbl">Періодичність${seg('kind', [['daily', 'Щодня'], ['weekly', 'Дні тижня'], ['interval', 'Кожні N днів']])}${sched}</div>
    <label class="row">Дата старту<input type="date" data-ein="start_date" value="${esc(e.start_date)}"></label>
    <p style="font-size:12px;margin-top:-6px" id="ed-since">${e.start_date ? esc(sinceLabel(e.start_date)) + (e.kind === 'weekly' && e.weekdays.length === 1 ? ' · день тижня підлаштовується під дату старту' : '') : 'Необовʼязково. Якщо вказати — до цієї дати ліки не плануються, а тут видно, скільки вже приймаєш.'}</p>
    <label class="row">Час прийому<input type="time" data-ein="plan_time" value="${esc(e.plan_time)}"></label>
    <label class="lbl">Проміжок (необовʼязково)<input type="text" data-ein="window_label" value="${esc(e.window_label)}" placeholder="Напр. 9:00–10:00"></label>
    <label class="lbl">Примітка<input type="text" data-ein="note" value="${esc(e.note)}" placeholder="Напр. після їжі / за 2 год до їжі"></label>
    <div class="lbl">Колір<div class="colors">${COLORS.map((c) => `<button type="button" class="clr ${e.color === c ? 'on' : ''}" style="background:${c}" data-a="edcolor" data-v="${c}" aria-label="Колір"></button>`).join('')}</div></div>
    ${edMed ? '' : `<div class="lbl">Залишок (необовʼязково)
      <div class="opts three stock"><label>Є зараз<input type="number" step="0.5" inputmode="decimal" data-ein="stock" value="${esc(e.stock)}" placeholder="0"></label>
        <label>Одиниця<select data-ein="unit">${['таб.', 'капс.', 'доз', 'мл', 'шт.'].map((u) => `<option ${e.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        <label>За один раз<input type="number" step="0.5" inputmode="decimal" data-ein="per" value="${esc(e.per)}" placeholder="1"></label></div>
      <small style="font-weight:500;color:var(--muted)">Додаток порахує, на скільки днів вистачить, і нагадає купити за тиждень.</small></div>`}
    <label class="row">Нагадати за${sel('remind', [0, 5, 10, 15, 30, 60], (v) => v ? v + ' хв' : 'у час прийому')}</label>
    ${e.kind !== 'daily' ? `<label class="row">Пропущену дозу можна зробити${sel('late', [0, 1, 2, 3, 4, 5, 6], (v) => v ? 'до ' + v + ' дн. пізніше' : 'не можна')}</label>` : ''}
    <label class="row">Повтор, якщо не відмічено${sel('follow', [0, 10, 15, 30, 60], (v) => v ? 'через ' + v + ' хв' : 'не повторювати')}</label>
    ${e.id ? `<div class="nrow"><span>Активні<small>Вимкни, щоб поставити на паузу без втрати історії</small></span><button type="button" class="sw" role="switch" aria-checked="${e.active}" data-a="edactive" aria-label="Активні"></button></div>` : ''}
    ${e.err ? `<div class="err">${esc(e.err)}</div>` : ''}
    <button class="btn" data-a="edsave">Зберегти</button>
    ${e.id ? `<button class="btn link" data-a="eddel" style="color:#b42318">${e.confirmDel ? 'Точно видалити? Уся історія цих ліків теж зникне — натисни ще раз' : 'Видалити ліки'}</button>` : ''}
    </div></div>`;
}
async function saveEditor() {
  const e = S.ed;
  if (!e.name.trim()) { e.err = 'Вкажи назву'; return renderEditor(); }
  if (!e.dose_label.trim()) { e.err = 'Вкажи дозування'; return renderEditor(); }
  if (!/^\d{2}:\d{2}$/.test(e.plan_time)) { e.err = 'Вкажи час прийому'; return renderEditor(); }
  if (e.kind === 'weekly' && !e.weekdays.length) { e.err = 'Вибери хоча б один день тижня'; return renderEditor(); }
  const iv = Number(e.interval_days);
  if (e.kind === 'interval' && !(iv >= 2 && iv <= 365)) { e.err = 'Інтервал — від 2 до 365 днів'; return renderEditor(); }
  if (e.kind === 'interval' && !e.start_date) e.start_date = todayStr();
  const doses = e.inj ? [] : e.doses.split(/[,;\s]+/).map(Number).filter((n) => n > 0 && n < 100);
  const row = {
    name: e.name.trim(), dose_label: e.dose_label.trim(), dose_options: doses.length ? doses : null, track_sites: e.inj,
    kind: e.kind, weekdays: e.kind === 'weekly' ? e.weekdays : null, weekday: e.kind === 'weekly' ? e.weekdays[0] : null,
    interval_days: e.kind === 'interval' ? iv : null, start_date: e.start_date || null,
    plan_time: e.plan_time, window_label: e.window_label.trim() || null, note: e.note.trim() || null, color: e.color,
    remind_before_min: Number(e.remind), followup_after_min: Number(e.follow), late_window_days: e.kind === 'daily' ? 0 : Number(e.late || 0), active: e.active,
    stock_unit: e.unit || 'таб.', stock_per_dose: Number(String(e.per).replace(',', '.')) > 0 ? Number(String(e.per).replace(',', '.')) : 1,
    ...(String(e.stock) !== String(e.stock0) ? (String(e.stock).trim() === '' ? { stock_count: null, stock_set_at: null } : { stock_count: Number(String(e.stock).replace(',', '.')), stock_set_at: new Date().toISOString() }) : {})
  };
  let res;
  if (e.id) res = await sb.from('meds').update(row).eq('id', e.id).select().single();
  else res = await sb.from('meds').insert({ ...row, sort: Math.max(0, ...S.meds.map((m) => m.sort || 0)) + 1 }).select().single();
  if (res.error) { e.err = 'Не вдалося зберегти: ' + res.error.message; return renderEditor(); }
  const i = S.meds.findIndex((m) => m.id === res.data.id);
  if (i >= 0) S.meds[i] = res.data; else S.meds.push(res.data);
  S.ed = null; renderEditor(); render(); toast(`${row.name} — збережено`);
}
async function deleteMed() {
  const e = S.ed;
  if (!e.confirmDel) { e.confirmDel = true; return renderEditor(); }
  const { error } = await sb.from('meds').delete().eq('id', e.id);
  if (error) { e.err = 'Не вдалося видалити'; return renderEditor(); }
  S.meds = S.meds.filter((m) => m.id !== e.id);
  for (const key of [...S.intakes.keys()]) if (key.startsWith(e.id + '|')) S.intakes.delete(key);
  S.ed = null; renderEditor(); render(); toast('Видалено');
}

// ---------- доза: панель, рядок у формі, вікно «Нова доза» ----------
const CHEV = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
const dLong = (d) => fmtDay(d, { day: 'numeric', month: 'long' });
const dShort = (d) => fmtDay(d, { day: 'numeric', month: 'short' });
function groupDates(g) {
  const a = g.taken[0]?.day && g.taken[0].day < g.from ? g.taken[0].day : g.from; const z = g.taken[g.taken.length - 1]?.day;
  return z && z !== a ? `${dShort(a)} – ${dShort(z)}` : `з ${dShort(a)}`;
}
function penHtml(m) {
  const p = penOf(m); if (!p) return '';
  return `<div class="pen"><span class="pb">${Array.from({ length: p.all }, (_, i) => `<i class="${i < p.used ? 'u' : ''}"></i>`).join('')}</span><small>${p.left ? `у ручці ${p.left} з ${p.all} доз` : 'ручка закінчилась'}</small></div>`;
}
function dosePanel(m) {
  const today = todayStr(); const gs = doseGroups(m);
  if (!gs.length) return `<div class="panel dosep"><div class="dtop"><span class="dnow"><small>Доза</small><small>ще не вказана</small></span><button class="btn dnew" data-a="dsnew" data-id="${m.id}">Вказати дозу</button></div></div>`;
  let ci = 0; gs.forEach((g, i) => { if (g.from <= today) ci = i; }); const cur = gs[ci];
  const weeks = cur.from <= today ? Math.floor((parseYmd(today) - parseYmd(cur.from)) / 604800000) + 1 : 0;
  // сходинки: стовпчик = укол, висота = доза; пунктир = ще попереду
  const H = (v) => Math.round(16 + Number(v) * 4.6);
  const stairs = gs.map((g, i) => {
    const cols = g.taken.slice(-12).map((r) => `<i style="height:${H(r.dose_mg ?? g.mg)}px"></i>`).join('') || `<i class="pl" style="height:${H(g.mg)}px"></i>`;
    return `<div class="sg ${i === ci ? 'cur' : i > ci ? 'plan' : ''}" style="flex:${Math.max(1, Math.min(12, g.taken.length))} 1 0"><span class="cs">${cols}</span><small>${mgn(g.mg)}</small></div>`;
  }).join('');
  const rows = [...gs].map((g, i) => ({ g, i })).reverse().map(({ g, i }) => {
    const tag = i === ci ? '<span class="tagd on">зараз</span>' : i > ci ? '<span class="tagd">далі</span>' : '';
    const pens = g.steps.filter((x) => x.start_day <= today).length; const nxp = g.from <= today && g.steps.find((x) => x.start_day > today);
    const sub = i > ci ? `з ${fmtDay(g.from, { weekday: 'short', day: 'numeric', month: 'long' })}` : `${groupDates(g)} · ${nInj(g.taken.length)}${pens > 1 ? ` · ручок: ${pens}` : ''}${nxp ? ` · нова ручка з ${dShort(nxp.start_day)}` : ''}`;
    return `<button class="mrow mbtn drw" data-a="dsedit" data-id="${g.steps[g.steps.length - 1].id}"><span class="f"><b>${mgs(g.mg)} ${tag}</b><small>${esc(sub)}</small></span>${CHEV}</button>`;
  }).join('');
  return `<div class="panel dosep"><div class="dtop"><span class="dnow"><small>Доза зараз</small><b>${mgn(cur.mg)}<i>мг</i></b><small>${weeks ? `${weeks}-й тиждень · ${nInj(cur.taken.length)}` : 'перший укол ' + esc(dLong(cur.from))}</small></span>
      <button class="btn dnew" data-a="dsnew" data-id="${m.id}">Нова доза</button></div>
    ${penHtml(m)}
    <div class="stairs" role="img" aria-label="Дози по уколах: ${esc(gs.map((g) => `${mgs(g.mg)}, ${nInj(g.taken.length)}`).join('; '))}">${stairs}</div>
    <div class="dlist">${rows}</div></div>`;
}
function doseRowHtml(m) {
  const today = todayStr(); const c = stepOn(m, today); const nx = stepsOf(m).find((d) => d.start_day > today); const p = penOf(m);
  return `<button type="button" class="doserow" data-a="dsnew" data-id="${m.id}"><b>${mgs(c.dose_mg)}</b><span><small>з ${esc(dLong(c.start_day))}${p ? ` · у ручці ${p.left} з ${p.all}` : ''}</small>${nx ? `<small class="nx">далі ${mgs(nx.dose_mg)} з ${esc(dLong(nx.start_day))}</small>` : ''}</span><em>Змінити</em></button>`;
}
function openDose(medId, stepId) {
  const st = stepId ? (S.doses || []).find((d) => d.id === stepId) : null;
  const m = S.meds.find((x) => x.id === (st?.med_id || medId)); if (!m) return;
  const next = nextOpen(m);
  S.ds = st ? { m, id: st.id, mg: Number(st.dose_mg), next, when: st.start_day === next ? 'next' : 'date', day: st.start_day, pen: st.pen_doses ?? 0, fix: true, first: stepsOf(m)[0].id === st.id, err: '' }
    : { m, id: null, mg: null, next, when: 'next', day: next, pen: 4, fix: true, err: '' };
  renderDose();
}
const dsDay = (d) => d.when === 'next' ? d.next : d.day;
// уколи з цієї дати (до наступного кроку), записані з іншою дозою
function doseConflicts(d) {
  if (!d.mg || !dsDay(d)) return [];
  const from = dsDay(d); const end = stepsOf(d.m).find((x) => x.id !== d.id && x.start_day > from)?.start_day;
  return takenOf(d.m).filter((r) => r.day >= from && (!end || r.day < end) && Number(r.dose_mg) !== d.mg);
}
function renderDose() {
  const d = S.ds; const root = $('#dose-root'); if (!d) { root.innerHTML = ''; return; }
  const { m } = d; const day = dsDay(d); const today = todayStr(); const cur = mgOn(m, today);
  const keep = root.querySelector('.sh')?.scrollTop || 0;
  const cf = doseConflicts(d); const same = !d.id && d.mg === mgOn(m, day || today);
  const nl = fmtDay(d.next, { weekday: 'short', day: 'numeric', month: 'long' });
  root.innerHTML = `<div class="ov" role="dialog" aria-modal="true" aria-label="Доза"><button class="bg" data-a="dsclose" aria-label="Закрити"></button>
    <div class="sh"><span class="grab"></span><div class="shh"><div><div class="ttl">${d.id ? 'Змінити запис про дозу' : 'Нова доза або ручка'}</div><div class="sub">${esc(m.name)} · зараз ${mgs(cur)}</div></div><button class="shx" data-a="dsclose" aria-label="Закрити"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="lbl">Доза, яку призначив лікар<div class="opts three">${MG.map((v) => `<button type="button" class="opt big ${d.mg === v ? 'on' : ''}" data-a="dsmg" data-v="${v}">${mgs(v)}${v === cur ? '<small>зараз</small>' : ''}</button>`).join('')}</div></div>
    <div class="lbl">Починаю<div class="opts"><button type="button" class="opt ${d.when === 'next' ? 'on' : ''}" data-a="dswhen" data-v="next">З наступного уколу<small>${esc(nl)}</small></button><button type="button" class="opt ${d.when === 'date' ? 'on' : ''}" data-a="dswhen" data-v="date">Інша дата<small>${d.when === 'date' && d.day ? esc(fmtDay(d.day, { weekday: 'short', day: 'numeric', month: 'long' })) : 'раніше чи пізніше'}</small></button></div></div>
    ${d.when === 'date' ? `<label class="row">Перший укол на цій дозі<input type="date" data-dsday value="${esc(d.day)}"></label>` : ''}
    <div class="nrow"><span>Доз у новій ручці<small>${d.pen ? 'рахуватиму залишок' : 'не рахувати'}</small></span><span class="stp"><button type="button" data-a="dspen" data-v="-1" aria-label="Менше" ${d.pen ? '' : 'disabled'}>−</button><b>${d.pen || '—'}</b><button type="button" data-a="dspen" data-v="1" aria-label="Більше" ${d.pen >= 12 ? 'disabled' : ''}>+</button></span></div>
    ${cf.length ? `<div class="late inl"><b>З цієї дати вже є ${nInj(cf.length)} з іншою дозою</b><span>${esc(cf.map((r) => `${dShort(r.day)}: ${mgs(r.dose_mg ?? 0)}`).join(', '))}</span><div class="nrow"><span>Виправити на ${mgs(d.mg)}</span><button type="button" class="sw" role="switch" aria-checked="${d.fix}" data-a="dsfix" aria-label="Виправити ці уколи"></button></div></div>` : ''}
    ${d.err ? `<div class="err">${esc(d.err)}</div>` : ''}
    <button class="btn" data-a="dssave" ${d.mg && day ? '' : 'disabled'}>${!d.mg ? 'Вибери дозу' : !day ? 'Вибери дату' : `${same ? 'Нова ручка ' : ''}${mgs(d.mg)} з ${esc(dLong(day))}`}</button>
    ${d.id && !d.first ? `<button class="btn link" data-a="dsdel">${d.confirmDel ? 'Прибрати? Уколи лишаться зі своїми дозами. Натисни ще раз' : 'Прибрати цей запис'}</button>` : ''}
    </div></div>`;
  root.querySelector('.sh').scrollTop = keep;
}
async function saveStep(row, id) {
  const q = id ? sb.from('dose_steps').update(row).eq('id', id) : sb.from('dose_steps').upsert(row, { onConflict: 'med_id,start_day' });
  const { data, error } = await q.select().single();
  if (error) { toast('Не вдалося зберегти дозу: ' + error.message); return null; }
  S.doses = (S.doses || []).filter((d) => d.id !== data.id).concat(data);
  return data;
}
async function saveDose() {
  const d = S.ds; const day = dsDay(d); if (!d.mg || !day || d.busy) return;
  if (stepsOf(d.m).some((x) => x.id !== d.id && x.start_day === day) && d.id) { d.err = 'На цю дату вже є інший запис'; return renderDose(); }
  if (d.id && !d.first && day <= stepsOf(d.m)[0].start_day) { d.err = 'Дата має бути після першої дози'; return renderDose(); }
  d.busy = true; const cf = d.fix ? doseConflicts(d) : [];
  const ok = await saveStep({ med_id: d.m.id, dose_mg: d.mg, start_day: day, pen_doses: d.pen || null }, d.id);
  if (!ok) { d.busy = false; return; }
  for (const r of cf) await saveIntake(d.m, r.day, { status: r.status, taken_at: r.taken_at, dose: r.dose ?? null, site: r.site ?? null, note: r.note ?? null, source: r.source, dose_mg: d.mg });
  S.ds = null; renderDose(); if (S.ed) renderEditor(); render(); toast(`${mgs(d.mg)} з ${dLong(day)} — збережено`);
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]'); if (!el || !el.dataset.a.startsWith('ds')) return;
  const a = el.dataset.a, v = el.dataset.v, d = S.ds;
  if (a === 'dsnew') return openDose(el.dataset.id);
  if (a === 'dsedit') return openDose(null, el.dataset.id);
  if (!d) return;
  d.err = '';
  if (a === 'dsclose') { S.ds = null; renderDose(); return; }
  if (a === 'dssave') return saveDose();
  if (a === 'dsdel') {
    if (!d.confirmDel) { d.confirmDel = true; return renderDose(); }
    return sb.from('dose_steps').delete().eq('id', d.id).then(({ error }) => { if (error) { d.err = 'Не вдалося прибрати'; return renderDose(); } S.doses = S.doses.filter((x) => x.id !== d.id); S.ds = null; renderDose(); if (S.ed) renderEditor(); render(); toast('Запис про дозу прибрано'); });
  }
  if (a === 'dsmg') d.mg = Number(v);
  else if (a === 'dswhen') { if (v === 'date' && d.when !== 'date') d.day = d.day || d.next; d.when = v; }
  else if (a === 'dspen') d.pen = Math.max(0, Math.min(12, d.pen + Number(v)));
  else if (a === 'dsfix') d.fix = !d.fix;
  renderDose();
});
document.addEventListener('change', (e) => { if (e.target.dataset && 'dsday' in e.target.dataset && S.ds) { S.ds.day = e.target.value; renderDose(); } });

// ---------- swipe down to close sheets ----------
let drag = null;
document.addEventListener('touchstart', (e) => {
  const sh = e.target.closest('.sh'); if (!sh) return;
  if (e.target.closest('input,textarea,select')) return;
  if (sh.scrollTop > 0 && !e.target.closest('.grab,.shh')) return;
  drag = { sh, ov: sh.closest('.ov'), y: e.touches[0].clientY, dy: 0 };
  sh.style.transition = 'none'; if (drag.ov) drag.ov.style.transition = 'none';
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!drag) return;
  const dy = e.touches[0].clientY - drag.y;
  if (dy <= 0 && drag.dy === 0) { drag = null; return; } // це прокрутка вгору — не заважаємо
  drag.dy = Math.max(0, dy);
  drag.sh.style.transform = `translateY(${drag.dy}px)`;
  if (drag.ov) drag.ov.style.background = `rgba(20,18,30,${(0.45 * Math.max(0, 1 - drag.dy / drag.sh.offsetHeight)).toFixed(3)})`;
  if (e.cancelable) e.preventDefault();
}, { passive: false });
document.addEventListener('touchend', () => {
  if (!drag) return;
  const { sh, ov, dy } = drag; drag = null;
  sh.style.transition = 'transform .2s ease';
  if (ov) ov.style.transition = 'background .2s ease';
  if (dy > 110) {
    sh.style.transform = 'translateY(100%)';
    if (ov) ov.style.background = 'rgba(20,18,30,0)';
    setTimeout(() => ov?.querySelector('.bg')?.click(), 190);
  } else { sh.style.transform = ''; if (ov) ov.style.background = ''; }
});

// ---------- свайп картки вправо = «Прийняла» ----------
let cs = null;
document.addEventListener('touchstart', (e) => {
  const card = e.target.closest('.card[data-swipe]'); if (!card || S.sheet || S.ed || S.ds || S.quick) return;
  const t = e.touches[0]; cs = { card, id: card.dataset.swipe, x: t.clientX, y: t.clientY, dx: 0, on: false };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!cs) return; const t = e.touches[0]; const dx = t.clientX - cs.x, dy = t.clientY - cs.y;
  if (!cs.on) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { cs = null; return; } if (dx > 12 && dx > Math.abs(dy) * 1.5) cs.on = true; else return; }
  cs.dx = Math.max(0, Math.min(160, dx)); cs.card.style.transition = 'none'; cs.card.style.transform = `translateX(${cs.dx}px)`;
  cs.card.classList.toggle('armed', cs.dx > 90);
  if (e.cancelable) e.preventDefault(); e.stopPropagation();
}, { passive: false, capture: true });
document.addEventListener('touchend', () => {
  if (!cs) return; const { card, id, dx, on } = cs; cs = null; if (!on) return;
  card.style.transition = 'transform .2s ease'; card.style.transform = ''; card.classList.remove('armed');
  if (dx > 90) { const b = document.createElement('button'); b.dataset.a = 'quick'; b.dataset.id = id; b.style.display = 'none'; document.body.appendChild(b); b.click(); b.remove(); }
}, { capture: true });

// ---------- свайп «назад» (як в iPhone: від лівого краю вправо) ----------
function canGoBack() { return (S.view === 'care' && S.careSub) || S.view === 'history' || (S.view === 'mj' && S.mjSub) || (S.view === 'today' && S.daySel) || S.view === 'settings' || S.view === 'report'; }
function goBack() {
  if (S.view === 'settings' || S.view === 'report' || S.view === 'history') S.view = 'meds';
  else if (S.view === 'care' && S.careSub) S.careSub = null;
  else if (S.view === 'mj' && S.mjSub) leaveMj();
  else if (S.view === 'today' && S.daySel) S.daySel = null;
  render(); window.scrollTo(0, 0);
}
let sw = null;
document.addEventListener('touchstart', (e) => {
  if (S.sheet || S.ed || S.ds || S.quick || !canGoBack()) return;
  if (e.target.closest('input,textarea,select,.sh,.card[data-swipe]')) return;
  const t = e.touches[0]; sw = { x: t.clientX, y: t.clientY, dx: 0, on: false, edge: t.clientX < 40 };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!sw) return;
  const t = e.touches[0]; const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (!sw.on) {
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } // вертикальна прокрутка
    if (dx > 12 && dx > Math.abs(dy) * 1.5) sw.on = true; else return;
  }
  sw.dx = Math.max(0, dx);
  const main = document.querySelector('main.wrap');
  if (main) { main.style.transition = 'none'; main.style.transform = `translateX(${sw.dx}px)`; main.style.opacity = String(1 - Math.min(0.4, sw.dx / 800)); }
  if (e.cancelable) e.preventDefault();
}, { passive: false });
document.addEventListener('touchend', () => {
  if (!sw) return; const { dx, on, edge } = sw; sw = null; if (!on) return;
  const main = document.querySelector('main.wrap'); if (!main) return;
  main.style.transition = 'transform .2s ease, opacity .2s ease';
  if (dx > (edge ? 60 : 110)) { main.style.transform = 'translateX(100%)'; main.style.opacity = '0'; setTimeout(goBack, 180); }
  else { main.style.transform = ''; main.style.opacity = ''; }
});

// ---------- render ----------
function render() {
  if (!S.user) return;
  const v = S.view === 'history' ? historyView() : S.view === 'meds' ? medsView() : S.view === 'settings' ? settingsView() : S.view === 'report' ? reportView() : S.view === 'mj' ? mjView() : S.view === 'care' ? careView() : todayView();
  $('#app').innerHTML = `<main class="wrap">${v}</main>${navHtml()}`;
  if (S.sheet) renderSheet();
  if (S.quick) renderQuick();
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a; const sh = S.sheet;
  if (a === 'nav') { S.view = el.dataset.v; S.daySel = null; S.mjSub = null; S.ck = null; S.mjDay = null; S.mjFrom = null; S.actWeek = 0; S.iss = null; S.careSub = null; if (S.view === 'care') { S.careDay = null; S.carePart = null; } if (S.view === 'history') { S.sel = null; S.month = null; } render(); window.scrollTo(0, 0); }
  else if (a === 'open') openSheet(el.dataset.id, el.dataset.day, el.dataset.late === '1');
  else if (a === 'lateskip') { const m = S.meds.find((x) => x.id === el.dataset.id); await saveIntake(m, el.dataset.day, { status: 'skipped', taken_at: null, dose: null, site: null, note: 'дозу пропущено' }); toast(`${m.name} — пропуск записано`); }
  else if (a === 'quick') {
    const m = S.meds.find((x) => x.id === el.dataset.id); const day = todayStr(); const now = new Date();
    S.pop = m.id; setTimeout(() => { if (S.pop === m.id) { S.pop = null; } }, 800);
    await saveIntake(m, day, { status: 'taken', taken_at: now.toISOString(), dose: m.dose_options?.[0] ?? null, note: null, site: null });
    toast(`${m.name} — о ${hm(now)}${m.dose_options?.length ? ` · ${m.dose_options[0]} таб.` : ''}`, async () => { S.toast = null; renderToast(); await deleteIntake(m, day); });
  }
  else if (a === 'undo') { const u = S.toast?.undo; if (u) u(); }
  else if (a === 'pick') { S.sel = el.dataset.day; render(); }
  else if (a === 'mprev' || a === 'mnext') { const m = S.month || new Date(); S.month = new Date(m.getFullYear(), m.getMonth() + (a === 'mprev' ? -1 : 1), 1); S.sel = null; render(); }
  else if (a === 'logout') { await sb.auth.signOut(); location.reload(); }
  else if (a === 'qclose') { S.quick = null; renderQuick(); }
  else if (a === 'qmore') { const { m, day } = S.quick; S.quick = null; renderQuick(); openSheet(m.id, day); }
  else if (a === 'qsite') { S.quick.site = el.dataset.v; renderQuick(); }
  else if (a === 'qtake') {
    const { m, day } = S.quick; const now = new Date(); const dose = el.dataset.v ? Number(el.dataset.v) : null;
    await saveIntake(m, day, { status: 'taken', taken_at: now.toISOString(), dose, site: m.track_sites ? S.quick.site : null, dose_mg: m.track_sites ? mgOn(m, day) : null, note: null });
    let msg = `Відмічено о ${hm(now)}` + (dose ? ` · ${dose} таб.` : '') + (m.track_sites ? ` · ${S.quick.site}` : '');
    if (/до їжі/.test(m.note || '')) msg += `. Їсти можна з ${addMin(hm(now), 120)}`;
    quickDone(msg);
  }
  else if (a === 'qskip') { const { m, day } = S.quick; await saveIntake(m, day, { status: 'skipped', taken_at: null, dose: null, site: null, note: null }); quickDone('Записала як пропуск'); }
  else if (a === 'qsnooze') {
    const { m, day } = S.quick; const due = new Date(Date.now() + 15 * 60000);
    const { error } = await sb.from('snoozes').insert({ med_id: m.id, day, due_at: due.toISOString() });
    if (error) toast('Не вдалося: ' + error.message); else quickDone(`Нагадаю о ${hm(due)}`);
  }
  else if (a === 'theme') { try { localStorage.setItem(THEME_KEY, el.dataset.v); } catch (_) {} applyTheme(); render(); }
  else if (a === 'gowater' || a === 'gocheck') { const d = el.dataset.day || null; S.mjDay = d && d !== todayStr() ? d : null; S.mjFrom = S.view === 'today' ? 'today' : null; S.view = 'mj'; if (a === 'gocheck') openCheckin(el.dataset.v || 'morning'); else { S.mjSub = 'water'; S.sleepDraft = null; render(); } window.scrollTo(0, 0); }
  else if (a === 'gear') { S.view = 'settings'; render(); window.scrollTo(0, 0); }
  else if (a === 'route') updateSettings({ notify_route: el.dataset.v });
  else if (a === 'eattoggle') updateSettings({ eat_reminder: !S.settings.eat_reminder });
  else if (a === 'sumtoggle') updateSettings({ summary_enabled: !S.settings.summary_enabled });
  else if (a === 'caretoggle') updateSettings({ care_reminders: S.settings.care_reminders === false });
  else if (a === 'cktoggle') updateSettings({ checkin_reminders: !S.settings.checkin_reminders });
  else if (a === 'report') { S.view = 'report'; S.reportWeeks = S.reportWeeks || 4; render(); window.scrollTo(0, 0); }
  else if (a === 'rweeks') { S.reportWeeks = Number(el.dataset.v); render(); }
  else if (a === 'print') window.print();
  else if (a === 'wpick') { const d = el.dataset.day; S.daySel = d && d !== todayStr() ? d : null; render(); if (S.daySel) window.scrollTo(0, 0); }
  else if (a === 'wprev' || a === 'wnext') {
    // попередній тиждень відкривається на неділі; наступний — на неділі або на сьогодні, якщо це поточний тиждень
    const today = todayStr(); const mon = weekMon(S.daySel || today);
    const d = a === 'wprev' ? shiftDay(mon, -1) : shiftDay(mon, 13);
    S.daySel = a === 'wnext' && weekMon(d) === weekMon(today) ? null : d; render();
  }
  else if (a === 'missskip') {
    const day = el.dataset.day; const x = missedDays().find((v) => v.day === day); if (!x) return;
    for (const m of x.ms) await saveIntake(m, day, { status: 'skipped', taken_at: null, dose: null, site: null, note: null });
    toast(`Пропуск за ${ACC[parseYmd(day).getDay()]} записано`, async () => { S.toast = null; renderToast(); for (const m of x.ms) await deleteIntake(m, day); });
  }
  else if (a === 'edopen') openEditor(el.dataset.id);
  else if (a === 'ednew') openEditor(null);
  else if (a === 'edclose') { S.ed = null; renderEditor(); }
  else if (a === 'edset') { const f = el.dataset.f; let v = el.dataset.v; if (f === 'inj') v = v === 'true'; S.ed[f] = v; if (f === 'kind' && v === 'weekly' && !S.ed.weekdays.length) S.ed.weekdays = [new Date().getDay()]; S.ed.err = ''; renderEditor(); }
  else if (a === 'edday') { const d = Number(el.dataset.v); const w = S.ed.weekdays; S.ed.weekdays = w.includes(d) ? w.filter((x) => x !== d) : [...w, d]; renderEditor(); }
  else if (a === 'edcolor') { S.ed.color = el.dataset.v; renderEditor(); }
  else if (a === 'edactive') { S.ed.active = !S.ed.active; renderEditor(); }
  else if (a === 'edsave') saveEditor();
  else if (a === 'eddel') deleteMed();
  else if (a === 'pushon') enablePush();
  else if (a === 'pushoff') disablePush();
  else if (a === 'pushtoggle') updateSettings({ notify_push: !S.settings.notify_push });
  else if (a === 'tgtoggle') updateSettings({ notify_telegram: !S.settings.notify_telegram });
  else if (a === 'lmode') { loginMode = el.dataset.v; $('#app').innerHTML = loginView(); }
  else if (!sh) return;
  else if (a === 'sclose') { S.sheet = null; renderSheet(); }
  else if (a === 'sedit') { sh.edit = true; renderSheet(); }
  else if (a === 'sdel') { const { m, day } = sh; S.sheet = null; renderSheet(); await deleteIntake(m, day); toast(`${m.name}: відмітку скасовано`); }
  else if (a === 'sdose') { sh.dose = Number(el.dataset.v); renderSheet(); }
  else if (a === 'ssite') { sh.site = el.dataset.v; renderSheet(); }
  else if (a === 'ssitefix') { const r = S.intakes.get(k(sh.m.id, sh.day)); if (r && r.site !== el.dataset.v) await fixSite(sh.m, r, el.dataset.v); }
  else if (a === 'smg') { sh.mg = Number(el.dataset.v); sh.mgStep = !takenOf(sh.m).some((r) => r.day > sh.day); renderSheet(); }
  else if (a === 'smgopen') { sh.mgOpen = !sh.mgOpen; renderSheet(); }
  else if (a === 'smgstep') { sh.mgStep = el.dataset.v === '1'; renderSheet(); }
  else if (a === 'smode') { sh.mode = el.dataset.v; if (sh.mode === 'custom' && !sh.time) sh.time = hm(new Date()); renderSheet(); }
  else if (a === 'ssave') {
    const { m, day } = sh; const t = sh.mode === 'now' ? hm(new Date()) : (sh.time || planHM(m));
    const prev = S.intakes.get(k(m.id, day));
    const actual = prev?.taken_at ? ymd(new Date(prev.taken_at)) : sh.late ? (sh.mode === 'custom' && t > hm(new Date()) ? shiftDay(todayStr(), -1) : todayStr()) : day;
    S.sheet = null; renderSheet();
    await saveIntake(m, day, { status: 'taken', taken_at: sh.late && sh.mode === 'now' ? new Date().toISOString() : takenAtFor(actual, t), dose: m.dose_options?.length ? sh.dose : null, site: m.track_sites ? sh.site : null, dose_mg: m.track_sites ? sh.mg : null, note: sh.note.trim() || null });
    if (m.track_sites && sh.mgStep && Number(sh.mg) !== mgOn(m, day)) await saveStep({ med_id: m.id, dose_mg: Number(sh.mg), start_day: day, pen_doses: null });
    toast(`${m.name} — відмічено о ${t}`);
  }
  else if (a === 'sskip') {
    const { m, day } = sh; S.sheet = null; renderSheet();
    await saveIntake(m, day, { status: 'skipped', taken_at: null, dose: null, site: null, note: sh.note.trim() || null });
    toast(`${m.name} — пропуск записано`);
  }
});

document.addEventListener('input', (e) => {
  const ef = e.target.dataset?.ein; if (ef && S.ed) {
    S.ed[ef] = e.target.value;
    return;
  }
  const f = e.target.dataset?.in; if (!f || !S.sheet) return;
  S.sheet[f] = e.target.value;
  if (f === 'time') { const b = document.querySelector('[data-a="ssave"]'); if (b) b.textContent = `${S.sheet.m.track_sites ? 'Відмітити укол' : 'Прийняла'} · ${e.target.value}`; }
});

document.addEventListener('submit', async (e) => {
  if (e.target.dataset.form !== 'login') return;
  e.preventDefault();
  const f = e.target; const email = f.email.value.trim(); const password = f.password.value;
  const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Зачекай…';
  if (loginMode === 'up') {
    if (password !== f.password2.value) { $('#app').innerHTML = loginView('Паролі не збігаються'); return; }
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) { $('#app').innerHTML = loginView(/registered/i.test(error.message) ? 'Такий акаунт уже є — перейди на «Вхід».' : 'Не вдалося: ' + error.message); return; }
    if (!data.session) { loginMode = 'in'; $('#app').innerHTML = loginView('', 'Акаунт створено. Підтверди пошту за посиланням у листі (сторінка після нього може не відкритися — це нормально), потім увійди тут.'); }
    return;
  }
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) $('#app').innerHTML = loginView(/confirm/i.test(error.message) ? 'Пошту ще не підтверджено — відкрий лист від Supabase.' : 'Неправильний email або пароль.');
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (S.ds) { S.ds = null; renderDose(); } else if (S.ed) { S.ed = null; renderEditor(); } else if (S.sheet) { S.sheet = null; renderSheet(); } else if (S.quick) { S.quick = null; renderQuick(); }
});
async function takePending() {
  try {
    const c = await caches.open('moi-liky-pending'); const r = await c.match('pending-quick');
    if (!r) return null; const url = await r.text(); await c.delete('pending-quick'); return url;
  } catch (_) { return null; }
}
async function checkPendingQuick() {
  if (!S.user) return;
  const url = await takePending(); if (!url) return;
  lastLoad = 0; await refresh(); openQuickFromUrl(url);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
  if (e.data?.type === 'open-quick') checkPendingQuick();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { checkPendingQuick(); flushQueue(); } });

// refresh when returning to the app (e.g. after answering in Telegram)
let lastLoad = 0;
async function refresh() {
  if (!S.user || Date.now() - lastLoad < 3000) return;
  lastLoad = Date.now();
  try { await loadAll(); render(); } catch (_) { /* offline */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
setInterval(() => { if (document.visibilityState === 'visible' && !S.sheet) render(); }, 60000);

// ---------- boot ----------
async function boot(session) {
  S.user = session?.user || null;
  if (!S.user) { $('#app').innerHTML = loginView(); return; }
  try { await ensureSeed(); await Promise.all([loadAll(), checkPush()]); lastLoad = Date.now(); render(); flushQueue(); if (new URL(location.href).searchParams.get('q') || new URL(location.href).searchParams.get('c')) { await takePending(); openQuickFromUrl(); } else checkPendingQuick(); }
  catch (err) { $('#app').innerHTML = `<div class="login"><h1>Ой</h1><p>Не вдалося завантажити дані. Перевір інтернет і онови сторінку.</p><p class="err">${esc(err.message || err)}</p></div>`; }
}

let booted = false;
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'SIGNED_IN' && !S.user) boot(session);
  else if (ev === 'SIGNED_OUT') { S.user = null; $('#app').innerHTML = loginView(); }
  else if (ev === 'INITIAL_SESSION' && !booted) { booted = true; boot(session); }
});

const APP_VERSION = 33;
// ---- тема: light / dark / auto ----
const THEME_KEY = 'moi-liky-theme';
const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch (_) { return 'light'; } };
function applyTheme() {
  const t = getTheme(); const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#15141c' : '#f4f2fb');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
applyTheme();
// заборона зуму щипком і подвійним тапом (iOS ігнорує user-scalable=no у деяких режимах)
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // коли встановилась нова версія — один раз перезавантажити сторінку
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || S.sheet || S.ed || S.ds || S.quick) return; reloaded = true; location.reload();
  });
}

// ================= ДОГЛЯД (Medicube Booster Pro X2) =================
const CARE_PRODUCTS = {
  jelly: { name: 'PDRN Collagen Glow Jelly Serum', short: 'Jelly', brand: 'Medicube', img: 'img/jelly.png', how: 'Рясно, щоб апарат легко ковзав' },
  peptide: { name: 'PDRN Pink Peptide Serum', short: 'Peptide', brand: 'Medicube', img: 'img/peptide.png', how: '2–3 піпетки, рясно' },
  iunik: { name: 'Beta-Glucan Power Moisture Serum', short: 'Beta-Glucan', brand: 'iUNIK', img: 'img/iunik.png', how: 'Піпеткою, рясно — заспокоює і зволожує' },
  mask: { name: 'Centella Watergel Sheet Mask', short: 'маска', brand: 'SKIN1004', img: 'img/mask.png', how: 'Накласти маску. Немає маски — зробіть як у понеділок' },
  bubble: { name: 'PDRN Pink Collagen Bubble Serum', short: 'Bubble', brand: 'Medicube', img: 'img/bubble.png', how: 'Струсити, 2–3 натискання, тонко. Є ретинол — без апарата' },
  relief: { name: '345 Relief Cream', short: 'Relief Cream', brand: 'Dr.Althea', img: null, tint: '#e8ecef', how: 'Під MC: шар, щоб насадка ковзала' }
};
const CARE_MODES = {
  air: { name: 'Air Shot', short: 'Air', code: 'AIR', color: '#2d9cdb', led: 'синій', freq: '2–3 рази на тиждень', time: '5 хв', sub: 'Електропілінг: мікроканали, звуження пор', how: 'Чиста суха шкіра. Краєм насадки від центру до вуха.', move: 'від центру до вуха',
    blocks: [['Перед цим', 'Чиста суха шкіра, без жодних засобів.'], ['Як вести', 'Краєм насадки легко ковзайте від центру обличчя до вуха.'], ['Після', 'Заспокійлива ампула або сироватка, потім легкий зволожувальний або відновлювальний крем.']] },
  booster: { name: 'Booster', short: 'Booster', code: 'BOOST', color: '#eb5757', led: 'червоний', freq: '1–3 рази на день', time: '5–10 хв', sub: 'Сироватка проникає глибше', how: 'Щедро сироватки. Колові петлі від центру назовні.', move: 'петлі від центру назовні',
    blocks: [['Перед цим', 'Щедро нанесіть сироватку або ампулу на водній основі.'], ['Як вести', 'Колові петлі від центру назовні: лоб, щоки, щелепа.']] },
  mc: { name: 'Microcurrent', short: 'MC', code: 'MC', color: '#27ae60', led: 'зелений', freq: '1–3 рази на день', time: '5–10 хв', sub: 'Пружність і ліфтинг', how: 'Під гель або крем. Вгору й назовні до скронь.', move: 'вгору й назовні до скронь',
    blocks: [['Перед цим', 'Гель або крем з гелевою основою, щоб насадка ковзала.'], ['Як вести', 'Вгору й назовні, від центру обличчя до скронь: щоки й лоб.']] },
  derma: { name: 'Derma Shot', short: 'EMS', code: 'EMS', color: '#f2994a', led: 'помаранчевий', freq: '1–3 рази на день', time: '5–10 хв', sub: 'Електростимуляція м’язів', how: 'Під гель або крем. По пунктиру, у точках затримка 1–2 сек.', move: 'по пунктиру, затримка в точках',
    blocks: [['Перед цим', 'Гель або крем з гелевою основою, щоб насадка ковзала.'], ['Як вести', 'Ведіть по пунктиру. У точках, де відчувається розслаблення, затримайтеся на 1–2 секунди.']] },
  dual: { name: 'Dual', short: 'Dual', code: 'DUAL', color: '#f2c94c', led: 'жовтий', freq: '1–3 рази на день', time: '5–10 хв', sub: 'Два режими одночасно, пару вибирають у застосунку апарата', how: 'М’яко ковзайте віялом від центру обличчя до вуха.', move: 'віялом від центру до вуха',
    blocks: [['Перед цим', 'Сироватка або гель, зверху за бажання легкий крем з гелевою основою.'], ['Як вести', 'М’яко ковзайте по рельєфу шкіри віялом від центру обличчя до вуха: лоб, щоки, щелепа.']] },
  mask: { name: 'Mask', short: 'Mask', code: 'MASK', color: '#9b51e0', led: 'фіолетовий', freq: '1 раз на день', time: '5–20 хв', sub: 'Мікровібрації посилюють вбирання маски', how: 'Лише поверх тканинної маски. Від внутрішніх зон до зовнішніх.', move: 'від внутрішніх зон до зовнішніх',
    blocks: [['Перед цим', 'Лише поверх тканинної маски, на голу шкіру не використовувати.'], ['Як вести', 'Піднімайте насадку від внутрішніх зон до зовнішніх.'], ['Після', 'Зволожувальний або заспокійливий крем з легкою текстурою.']] }
};
const CARE_ORDER = ['air', 'booster', 'mc', 'derma', 'dual', 'mask'];
const CARE_ALWAYS = ['Першого разу почніть з рівня 1, підвищуйте поступово.', 'Шкіра має бути вологою від засобу: насадка ковзає і не тисне.', 'Не ведіть над кадиком і близько до очей.', 'Ретиноїди й спікули з апаратом не поєднуйте.', 'Біль, печіння або довге почервоніння: зупиніться.'];
const careInk = (key) => key === 'dual' ? '#c99a06' : CARE_MODES[key].color;
// Схеми рухів з пам'ятки режимів (намальовані заново, viewBox 120×140)
const CARE_FACE_INNER = {"air": "<path d=\"M55 32L23.0 32.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"55\" cy=\"32\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"20.0,32.0 25.0,35.5 25.0,28.5\" fill=\"#2d9cdb\"/><path d=\"M65 32L97.0 32.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"65\" cy=\"32\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"100.0,32.0 95.0,28.5 95.0,35.5\" fill=\"#2d9cdb\"/><path d=\"M55 40L23.0 40.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"55\" cy=\"40\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"20.0,40.0 25.0,43.5 25.0,36.5\" fill=\"#2d9cdb\"/><path d=\"M65 40L97.0 40.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"65\" cy=\"40\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"100.0,40.0 95.0,36.5 95.0,43.5\" fill=\"#2d9cdb\"/><path d=\"M52 68L20.0 66.2\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"52\" cy=\"68\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"17.0,66.0 21.8,69.8 22.2,62.8\" fill=\"#2d9cdb\"/><path d=\"M68 68L100.0 66.2\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"68\" cy=\"68\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"103.0,66.0 97.8,62.8 98.2,69.8\" fill=\"#2d9cdb\"/><path d=\"M52 76L20.0 76.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"52\" cy=\"76\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"17.0,76.0 22.0,79.5 22.0,72.5\" fill=\"#2d9cdb\"/><path d=\"M68 76L100.0 76.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"68\" cy=\"76\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"103.0,76.0 98.0,72.5 98.0,79.5\" fill=\"#2d9cdb\"/><path d=\"M52 84L20.0 85.8\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"52\" cy=\"84\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"17.0,86.0 22.2,89.2 21.8,82.2\" fill=\"#2d9cdb\"/><path d=\"M68 84L100.0 85.8\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"68\" cy=\"84\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"103.0,86.0 98.2,82.2 97.8,89.2\" fill=\"#2d9cdb\"/><path d=\"M54 104L28.8 95.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"54\" cy=\"104\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"26.0,94.0 29.5,99.0 31.9,92.4\" fill=\"#2d9cdb\"/><path d=\"M66 104L91.2 95.0\" stroke=\"#2d9cdb\" stroke-width=\"2.2\" stroke-dasharray=\"4 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"66\" cy=\"104\" r=\"2.6\" fill=\"#2d9cdb\"/><polygon points=\"94.0,94.0 88.1,92.4 90.5,99.0\" fill=\"#2d9cdb\"/>", "booster": "<path d=\"M55.0 38.0 L55.7 38.0 L56.4 37.7 L57.0 37.1 L57.4 36.3 L57.7 35.3 L57.6 34.2 L57.3 33.0 L56.7 31.9 L55.8 30.9 L54.7 30.0 L53.4 29.3 L52.0 28.9 L50.5 28.8 L49.1 29.0 L47.7 29.4 L46.5 30.1 L45.6 30.9 L44.8 31.9 L44.4 32.9 L44.3 33.9 L44.4 34.8 L44.8 35.6 L45.3 36.1 L46.0 36.4 L46.7 36.3 L47.4 36.0 L48.0 35.5 L48.4 34.7 L48.6 33.7 L48.6 32.6 L48.3 31.4 L47.7 30.3 L46.8 29.2 L45.7 28.3 L44.4 27.7 L43.0 27.3 L41.5 27.2 L40.0 27.3 L38.7 27.7 L37.5 28.4 L36.5 29.3 L35.8 30.2 L35.4 31.3 L35.2 32.3 L35.4 33.2 L35.7 33.9 L36.3 34.4 L36.9 34.7 L37.7 34.7 L38.3 34.4 L38.9 33.8 L39.4 33.0 L39.6 32.0 L39.6 30.9 L39.2 29.8 L38.6 28.6 L37.8 27.6 L36.6 26.7 L35.3 26.0 L33.9 25.6 L32.5 25.5 L31.0 25.7 L29.7 26.1 L28.5 26.8 L27.5 27.6 L26.8 28.6 L26.4 29.6 L26.2 30.6 L26.3 31.5 L26.7 32.3 L27.2 32.8 L27.9 33.1\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"55\" cy=\"38\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"22.0,32.0 26.3,36.3 27.5,29.5\" fill=\"#eb5757\"/><path d=\"M65.0 38.0 L64.3 38.0 L63.6 37.7 L63.0 37.1 L62.6 36.3 L62.3 35.3 L62.4 34.2 L62.7 33.0 L63.3 31.9 L64.2 30.9 L65.3 30.0 L66.6 29.3 L68.0 28.9 L69.5 28.8 L70.9 29.0 L72.3 29.4 L73.5 30.1 L74.4 30.9 L75.2 31.9 L75.6 32.9 L75.7 33.9 L75.6 34.8 L75.2 35.6 L74.7 36.1 L74.0 36.4 L73.3 36.3 L72.6 36.0 L72.0 35.5 L71.6 34.7 L71.4 33.7 L71.4 32.6 L71.7 31.4 L72.3 30.3 L73.2 29.2 L74.3 28.3 L75.6 27.7 L77.0 27.3 L78.5 27.2 L80.0 27.3 L81.3 27.7 L82.5 28.4 L83.5 29.3 L84.2 30.2 L84.6 31.3 L84.8 32.3 L84.6 33.2 L84.3 33.9 L83.7 34.4 L83.1 34.7 L82.3 34.7 L81.7 34.4 L81.1 33.8 L80.6 33.0 L80.4 32.0 L80.4 30.9 L80.8 29.8 L81.4 28.6 L82.2 27.6 L83.4 26.7 L84.7 26.0 L86.1 25.6 L87.5 25.5 L89.0 25.7 L90.3 26.1 L91.5 26.8 L92.5 27.6 L93.2 28.6 L93.6 29.6 L93.8 30.6 L93.7 31.5 L93.3 32.3 L92.8 32.8 L92.1 33.1\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"65\" cy=\"38\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"98.0,32.0 92.5,29.5 93.7,36.3\" fill=\"#eb5757\"/><path d=\"M52.0 78.0 L52.7 78.0 L53.4 77.7 L54.0 77.2 L54.5 76.4 L54.7 75.4 L54.7 74.3 L54.4 73.1 L53.9 72.0 L53.0 70.9 L51.9 69.9 L50.6 69.2 L49.2 68.7 L47.7 68.5 L46.3 68.6 L44.9 69.0 L43.6 69.6 L42.6 70.4 L41.8 71.3 L41.3 72.3 L41.1 73.3 L41.2 74.2 L41.5 74.9 L42.0 75.5 L42.6 75.8 L43.3 75.8 L44.0 75.5 L44.6 75.0 L45.1 74.2 L45.3 73.2 L45.3 72.1 L45.0 70.9 L44.5 69.8 L43.6 68.7 L42.5 67.7 L41.3 67.0 L39.8 66.5 L38.4 66.3 L36.9 66.4 L35.5 66.8 L34.3 67.4 L33.2 68.2 L32.4 69.1 L31.9 70.1 L31.7 71.1 L31.8 72.0 L32.1 72.7 L32.6 73.3 L33.2 73.6 L33.9 73.6 L34.6 73.3 L35.2 72.8 L35.7 72.0 L35.9 71.0 L35.9 69.9 L35.6 68.7 L35.1 67.5 L34.2 66.5 L33.2 65.5 L31.9 64.8 L30.5 64.3 L29.0 64.1 L27.5 64.2 L26.1 64.5 L24.9 65.1 L23.8 65.9 L23.1 66.9 L22.6 67.9 L22.3 68.9 L22.4 69.8 L22.7 70.5 L23.2 71.1 L23.8 71.4\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"52\" cy=\"78\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"18.0,70.0 22.1,74.6 23.7,67.7\" fill=\"#eb5757\"/><path d=\"M68.0 78.0 L67.3 78.0 L66.6 77.7 L66.0 77.2 L65.5 76.4 L65.3 75.4 L65.3 74.3 L65.6 73.1 L66.1 72.0 L67.0 70.9 L68.1 69.9 L69.4 69.2 L70.8 68.7 L72.3 68.5 L73.7 68.6 L75.1 69.0 L76.4 69.6 L77.4 70.4 L78.2 71.3 L78.7 72.3 L78.9 73.3 L78.8 74.2 L78.5 74.9 L78.0 75.5 L77.4 75.8 L76.7 75.8 L76.0 75.5 L75.4 75.0 L74.9 74.2 L74.7 73.2 L74.7 72.1 L75.0 70.9 L75.5 69.8 L76.4 68.7 L77.5 67.7 L78.7 67.0 L80.2 66.5 L81.6 66.3 L83.1 66.4 L84.5 66.8 L85.7 67.4 L86.8 68.2 L87.6 69.1 L88.1 70.1 L88.3 71.1 L88.2 72.0 L87.9 72.7 L87.4 73.3 L86.8 73.6 L86.1 73.6 L85.4 73.3 L84.8 72.8 L84.3 72.0 L84.1 71.0 L84.1 69.9 L84.4 68.7 L84.9 67.5 L85.8 66.5 L86.8 65.5 L88.1 64.8 L89.5 64.3 L91.0 64.1 L92.5 64.2 L93.9 64.5 L95.1 65.1 L96.2 65.9 L96.9 66.9 L97.4 67.9 L97.7 68.9 L97.6 69.8 L97.3 70.5 L96.8 71.1 L96.2 71.4\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"68\" cy=\"78\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"102.0,70.0 96.3,67.7 97.9,74.6\" fill=\"#eb5757\"/><path d=\"M54.0 108.0 L54.7 108.2 L55.5 108.0 L56.3 107.6 L56.9 107.0 L57.4 106.1 L57.6 105.0 L57.6 103.8 L57.3 102.6 L56.7 101.4 L55.9 100.3 L54.8 99.4 L53.6 98.7 L52.2 98.2 L50.8 98.1 L49.4 98.2 L48.1 98.6 L47.0 99.3 L46.2 100.1 L45.6 101.0 L45.2 102.0 L45.2 102.9 L45.4 103.7 L45.9 104.4 L46.5 104.8 L47.2 105.0 L48.0 104.8 L48.8 104.4 L49.4 103.8 L49.9 102.9 L50.1 101.8 L50.1 100.6 L49.8 99.4 L49.2 98.2 L48.4 97.1 L47.3 96.2 L46.1 95.5 L44.7 95.0 L43.3 94.9 L41.9 95.0 L40.6 95.4 L39.5 96.1 L38.7 96.9 L38.1 97.8 L37.7 98.7 L37.7 99.7 L37.9 100.5 L38.4 101.1 L39.0 101.6 L39.8 101.7 L40.5 101.6 L41.3 101.2 L41.9 100.5 L42.4 99.6 L42.7 98.6 L42.6 97.4 L42.3 96.1 L41.8 95.0 L40.9 93.9 L39.8 92.9 L38.6 92.2 L37.2 91.8 L35.8 91.7 L34.4 91.8 L33.2 92.2 L32.1 92.8 L31.2 93.7 L30.6 94.6 L30.2 95.5 L30.2 96.5 L30.4 97.3 L30.9 97.9 L31.5 98.4\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"54\" cy=\"108\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"26.0,96.0 29.2,101.2 32.0,94.8\" fill=\"#eb5757\"/><path d=\"M66.0 108.0 L65.3 108.2 L64.5 108.0 L63.7 107.6 L63.1 107.0 L62.6 106.1 L62.4 105.0 L62.4 103.8 L62.7 102.6 L63.3 101.4 L64.1 100.3 L65.2 99.4 L66.4 98.7 L67.8 98.2 L69.2 98.1 L70.6 98.2 L71.9 98.6 L73.0 99.3 L73.8 100.1 L74.4 101.0 L74.8 102.0 L74.8 102.9 L74.6 103.7 L74.1 104.4 L73.5 104.8 L72.8 105.0 L72.0 104.8 L71.2 104.4 L70.6 103.8 L70.1 102.9 L69.9 101.8 L69.9 100.6 L70.2 99.4 L70.8 98.2 L71.6 97.1 L72.7 96.2 L73.9 95.5 L75.3 95.0 L76.7 94.9 L78.1 95.0 L79.4 95.4 L80.5 96.1 L81.3 96.9 L81.9 97.8 L82.3 98.7 L82.3 99.7 L82.1 100.5 L81.6 101.1 L81.0 101.6 L80.2 101.7 L79.5 101.6 L78.7 101.2 L78.1 100.5 L77.6 99.6 L77.3 98.6 L77.4 97.4 L77.7 96.1 L78.2 95.0 L79.1 93.9 L80.2 92.9 L81.4 92.2 L82.8 91.8 L84.2 91.7 L85.6 91.8 L86.8 92.2 L87.9 92.8 L88.8 93.7 L89.4 94.6 L89.8 95.5 L89.8 96.5 L89.6 97.3 L89.1 97.9 L88.5 98.4\" stroke=\"#eb5757\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\"/><circle cx=\"66\" cy=\"108\" r=\"2.6\" fill=\"#eb5757\"/><polygon points=\"94.0,96.0 88.0,94.8 90.8,101.2\" fill=\"#eb5757\"/>", "mc": "<path d=\"M45 48L41.4 23.0\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"45\" cy=\"48\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"41.0,20.0 38.2,25.4 45.2,24.5\" fill=\"#27ae60\"/><path d=\"M54 48L53.1 23.0\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"54\" cy=\"48\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"53.0,20.0 49.7,25.1 56.7,24.9\" fill=\"#27ae60\"/><path d=\"M66 48L66.9 23.0\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"66\" cy=\"48\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"67.0,20.0 63.3,24.9 70.3,25.1\" fill=\"#27ae60\"/><path d=\"M75 48L78.6 23.0\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"75\" cy=\"48\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"79.0,20.0 74.8,24.5 81.8,25.4\" fill=\"#27ae60\"/><path d=\"M55 92L31.8 60.4\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"55\" cy=\"92\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"30.0,58.0 30.1,64.1 35.8,60.0\" fill=\"#27ae60\"/><path d=\"M65 92L88.2 60.4\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"65\" cy=\"92\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"90.0,58.0 84.2,60.0 89.9,64.1\" fill=\"#27ae60\"/><path d=\"M48 116L21.8 82.4\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"48\" cy=\"116\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"20.0,80.0 20.3,86.1 25.8,81.8\" fill=\"#27ae60\"/><path d=\"M72 116L98.2 82.4\" stroke=\"#27ae60\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"72\" cy=\"116\" r=\"2.6\" fill=\"#27ae60\"/><polygon points=\"100.0,80.0 94.2,81.8 99.7,86.1\" fill=\"#27ae60\"/>", "derma": "<path d=\"M26 50Q36 40 46 44M74 44Q84 40 94 50M26 50L22 74L24 100Q36 118 52 122L68 122Q84 118 96 100L98 74L94 50M22 74L44 76M98 74L76 76\" stroke=\"#f2994a\" stroke-width=\"1.8\" stroke-dasharray=\"3 3\" fill=\"none\"/><circle cx=\"46\" cy=\"44\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"46\" cy=\"44\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"74\" cy=\"44\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"74\" cy=\"44\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"26\" cy=\"50\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"26\" cy=\"50\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"94\" cy=\"50\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"94\" cy=\"50\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"22\" cy=\"74\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"22\" cy=\"74\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"98\" cy=\"74\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"98\" cy=\"74\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"44\" cy=\"76\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"44\" cy=\"76\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"76\" cy=\"76\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"76\" cy=\"76\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"24\" cy=\"100\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"24\" cy=\"100\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"96\" cy=\"100\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"96\" cy=\"100\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"52\" cy=\"122\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"52\" cy=\"122\" r=\"3.4\" fill=\"#f2994a\"/><circle cx=\"68\" cy=\"122\" r=\"6.5\" fill=\"#f2994a\" opacity=\".28\"/><circle cx=\"68\" cy=\"122\" r=\"3.4\" fill=\"#f2994a\"/>", "dual": "<path d=\"M54 30L29.0 28.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"26.0,28.0 29.3,30.7 29.7,25.8\" fill=\"#c99a06\"/><path d=\"M66 30L91.0 28.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"94.0,28.0 90.3,25.8 90.7,30.7\" fill=\"#c99a06\"/><path d=\"M54 37L29.0 35.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"26.0,35.0 29.3,37.7 29.7,32.8\" fill=\"#c99a06\"/><path d=\"M66 37L91.0 35.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"94.0,35.0 90.3,32.8 90.7,37.7\" fill=\"#c99a06\"/><path d=\"M54 44L29.0 42.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"26.0,42.0 29.3,44.7 29.7,39.8\" fill=\"#c99a06\"/><path d=\"M66 44L91.0 42.2\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"94.0,42.0 90.3,39.8 90.7,44.7\" fill=\"#c99a06\"/><path d=\"M53 68L27.8 59.0\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"25.0,58.0 27.5,61.5 29.1,56.9\" fill=\"#c99a06\"/><path d=\"M67 68L92.2 59.0\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"95.0,58.0 90.9,56.9 92.5,61.5\" fill=\"#c99a06\"/><path d=\"M53 74L26.0 69.5\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"23.0,69.0 26.0,72.0 26.9,67.2\" fill=\"#c99a06\"/><path d=\"M67 74L94.0 69.5\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"97.0,69.0 93.1,67.2 94.0,72.0\" fill=\"#c99a06\"/><path d=\"M53 80L24.0 80.0\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"21.0,80.0 24.5,82.5 24.5,77.5\" fill=\"#c99a06\"/><path d=\"M67 80L96.0 80.0\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"99.0,80.0 95.5,77.5 95.5,82.5\" fill=\"#c99a06\"/><path d=\"M53 86L24.0 90.5\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"21.0,91.0 24.8,92.9 24.1,88.0\" fill=\"#c99a06\"/><path d=\"M67 86L96.0 90.5\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"99.0,91.0 95.9,88.0 95.2,92.9\" fill=\"#c99a06\"/><path d=\"M53 92L25.8 101.1\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"23.0,102.0 27.1,103.2 25.5,98.6\" fill=\"#c99a06\"/><path d=\"M67 92L94.2 101.1\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"97.0,102.0 94.5,98.6 92.9,103.2\" fill=\"#c99a06\"/><path d=\"M53 98L27.6 111.6\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"25.0,113.0 29.2,113.5 26.9,109.2\" fill=\"#c99a06\"/><path d=\"M67 98L92.4 111.6\" stroke=\"#c99a06\" stroke-width=\"2\" stroke-dasharray=\"1.5 3\" stroke-linecap=\"round\" fill=\"none\"/><polygon points=\"95.0,113.0 93.1,109.2 90.8,113.5\" fill=\"#c99a06\"/>", "mask": "<path d=\"M56 42L32.7 31.3\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"56\" cy=\"42\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"30.0,30.0 33.7,36.3 37.2,28.7\" fill=\"#9b51e0\"/><path d=\"M64 42L87.3 31.3\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"64\" cy=\"42\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"90.0,30.0 82.8,28.7 86.3,36.3\" fill=\"#9b51e0\"/><path d=\"M52 76L21.0 72.4\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"52\" cy=\"76\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"18.0,72.0 23.5,76.9 24.4,68.5\" fill=\"#9b51e0\"/><path d=\"M68 76L99.0 72.4\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"68\" cy=\"76\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"102.0,72.0 95.6,68.5 96.5,76.9\" fill=\"#9b51e0\"/><path d=\"M55 110L28.8 99.1\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"55\" cy=\"110\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"26.0,98.0 29.9,104.2 33.1,96.4\" fill=\"#9b51e0\"/><path d=\"M65 110L91.2 99.1\" stroke=\"#9b51e0\" stroke-width=\"2.2\" stroke-dasharray=\"5 3\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"65\" cy=\"110\" r=\"2.6\" fill=\"#9b51e0\"/><polygon points=\"94.0,98.0 86.9,96.4 90.1,104.2\" fill=\"#9b51e0\"/>"};
function careFace(key, w = 120) {
  const h = Math.round(w * 140 / 120);
  return `<svg width="${w}" height="${h}" viewBox="0 0 120 140" role="img" aria-label="Схема рухів: ${esc(CARE_MODES[key].move)}">
    <ellipse cx="60" cy="72" rx="44" ry="58" fill="${key === 'mask' ? '#e6d8f6' : '#f7efe9'}" stroke="#c9bdb2" stroke-width="2"/>
    <path d="M16 64q-6 8 0 18M104 64q6 8 0 18" stroke="#c9bdb2" stroke-width="2" fill="none"/>
    <path d="M36 52q9-5 18 0M66 52q9-5 18 0" stroke="#b9ab9f" stroke-width="1.6" fill="none"/>
    <path d="M38 61q8 5 16 0M66 61q8 5 16 0" stroke="#9d8f84" stroke-width="1.6" fill="none"/>
    <path d="M60 62L57 84q3 3 7 1" stroke="#b9ab9f" stroke-width="1.6" fill="none"/>
    <path d="M49 100q11 6 22 0" stroke="#d9a6a6" stroke-width="2" fill="none"/>${CARE_FACE_INNER[key]}</svg>`;
}

const careTimes = () => S.settings?.care_times?.length === 2 ? S.settings.care_times : ['10:30', '22:30'];
document.addEventListener('change', (e) => { const i = e.target.dataset?.caretime; if (i == null || !e.target.value) return; const t = [...careTimes()]; t[Number(i)] = e.target.value.slice(0, 5); updateSettings({ care_times: t }); });
const careStart = () => S.settings?.care_start || '2026-12-12';
const careWeekN = (day) => Math.floor((parseYmd(day) - parseYmd(careStart())) / 604800000);
const WASH = { t: 'text', title: 'Вмивання', sub: 'Ваш засіб · тепла вода · промокнути рушником' };
const CREAM = { t: 'text', title: 'Крем', sub: 'Щільніше на Т-зону, де лусочки' };
function carePlan(day) {
  const dow = parseYmd(day).getDay(); const ph2 = careWeekN(day) >= 3;
  const morning = { min: 11, steps: [WASH, { t: 'prod', p: 'jelly' }, { t: 'dev', m: 'booster', min: 5 }, { t: 'prod', p: 'relief' }, { t: 'dev', m: 'mc', min: 5, sub: 'Вгору й назовні до скронь: щоки й лоб' }, CREAM, { t: 'text', title: 'SPF', sub: 'Останнім кроком, навіть узимку' }] };
  let evening;
  if (dow === 6) evening = { min: 12, steps: [WASH, { t: 'prod', p: 'mask' }, { t: 'dev', m: 'mask', min: 10 }, { t: 'text', title: 'Зняти маску', sub: 'Залишки есенції вбити пальцями' }, CREAM] };
  else if (ph2 && (dow === 2 || dow === 5)) evening = { min: 3, steps: [WASH, { t: 'prod', p: 'bubble' }, { t: 'text', title: 'Сьогодні без апарата', sub: 'Ретинол + апарат можуть подразнити шкіру' }, CREAM] };
  else if (dow === 2 || dow === 4 || dow === 0) {
    const s = [WASH];
    if (ph2 && dow === 0) s.push({ t: 'dev', m: 'air', min: 5, sub: 'Чиста СУХА шкіра, без засобів. Оминати лусочки' });
    s.push({ t: 'prod', p: ph2 && dow === 0 ? 'iunik' : 'peptide' }, { t: 'dev', m: 'dual', min: 5 }, CREAM);
    evening = { min: ph2 && dow === 0 ? 12 : 7, steps: s };
  } else evening = { min: 7, steps: [WASH, { t: 'prod', p: 'iunik' }, { t: 'dev', m: 'booster', min: 5 }, CREAM] };
  return { morning, evening, ph2 };
}
function careSummary(part) {
  const devs = part.steps.filter((s) => s.t === 'dev').map((s) => CARE_MODES[s.m].short);
  const prods = part.steps.filter((s) => s.t === 'prod').map((s) => CARE_PRODUCTS[s.p].short);
  return [devs.join(' + ') || 'без апарата', prods.join(', '), part.min + ' хв'].filter(Boolean).join(' · ');
}
const careLog = (day, part) => (S.care || []).find((c) => c.day === day && c.part === part);
const careDefaultPart = () => new Date().getHours() < 15 ? 'morning' : 'evening';

async function loadCare() {
  const since = new Date(); since.setDate(since.getDate() - 120);
  const { data } = await sb.from('care_logs').select('*').gte('day', ymd(since));
  S.care = data || [];
}
async function careSet(day, part, status) {
  const prev = careLog(day, part);
  const opt = { day, part, status, done_at: new Date().toISOString() };
  S.care = (S.care || []).filter((c) => !(c.day === day && c.part === part)).concat({ ...prev, ...opt, id: prev?.id || 'tmp' });
  render();
  const { data, error } = await sb.from('care_logs').upsert(opt, { onConflict: 'user_id,day,part' }).select().single();
  if (error) { S.care = S.care.filter((c) => !(c.day === day && c.part === part)).concat(prev ? [prev] : []); render(); return toast('Не вдалося зберегти'); }
  S.care = S.care.filter((c) => !(c.day === day && c.part === part)).concat(data); render();
  toast(status === 'done' ? 'Догляд відмічено' : 'Записала як пропуск');
}
async function careUnset(day, part) {
  const prev = careLog(day, part); if (!prev) return;
  S.care = S.care.filter((c) => c !== prev); render();
  const { error } = await sb.from('care_logs').delete().eq('day', day).eq('part', part);
  if (error) { S.care.push(prev); render(); toast('Не вдалося скасувати'); }
}

function careHead(title, sub, back) {
  return `<header class="head"><div style="display:flex;align-items:center;gap:10px">${back ? `<button class="shx" data-a="careback" aria-label="Назад">${ICON_BACK}</button>` : ''}<div><div class="date">${esc(sub)}</div><h1>${esc(title)}</h1></div></div></header>`;
}
function careDayBar(d) {
  const t = todayStr();
  const st = careStart();
  return `<div class="daybar"><button class="shx" data-a="careday" data-v="-1" aria-label="Попередній день" ${d <= st ? 'disabled' : ''}>‹</button>
    <label class="dbl"><b>${esc(dayLabel(d))}</b><small>${d === st ? 'перший день догляду' : d === t ? 'торкнись, щоб вибрати інший день' : d > t ? 'план на майбутнє' : 'відмітка за минулий день'}</small><input type="date" data-caredate min="${st}" value="${d}" aria-label="Вибрати день"></label>
    <button class="shx" data-a="careday" data-v="1" aria-label="Наступний день">›</button></div>`;
}
function careStepHtml(s, i, key, ticks) {
  const on = ticks.includes(i);
  const num = `<button class="cnum ${on ? 'on' : ''}" data-a="caretick" data-i="${i}" aria-label="Крок ${i + 1}${on ? ', виконано' : ''}">${on ? ICON_CHECK : i + 1}</button>`;
  if (s.t === 'text') return `<div class="cstep ${on ? 'done' : ''}">${num}<span class="f"><b>${esc(s.title)}</b><small>${esc(s.sub || '')}</small></span></div>`;
  if (s.t === 'prod') { const p = CARE_PRODUCTS[s.p]; return `<div class="cstep ${on ? 'done' : ''}">${num}${p.img ? `<img class="cimg" src="${p.img}" alt="${esc(p.brand + ' ' + p.name)}">` : `<span class="cimg" style="background:${p.tint}" aria-hidden="true"></span>`}<span class="f"><b>${esc(p.name)}</b><small>${esc(p.brand)} · ${esc(p.how)}</small></span></div>`; }
  const m = CARE_MODES[s.m]; const run = S.timer && S.timer.key === key && S.timer.i === i;
  const left = run ? Math.max(0, Math.round((S.timer.end - Date.now()) / 1000)) : s.min * 60;
  return `<div class="cdev ${on ? 'done' : ''}">
    <div class="cdh">${num.replace('class="cnum', 'class="cnum lime')}<span class="f"><b>${esc(m.name)}</b><small>${esc(s.sub || m.how)}</small></span><span class="led"><i style="background:${m.color};box-shadow:0 0 10px ${m.color}"></i>${esc(m.led)}</span></div>
    <div class="cdt"><div><small>Рівень</small><b>1</b></div><div><small>Час</small><b>${s.min} хв</b></div><div><small>Рухи</small><b style="font-size:12px">${esc(m.move)}</b></div></div>
    <div class="cdf">${careFace(s.m, 112)}<div class="cleg"><span><i class="ln" style="background:${careInk(s.m)}"></i>рух</span>${s.m === 'derma' ? '<span><i class="dt"></i>затримка 1–2 сек</span>' : ''}<small>Не біля очей і над кадиком</small><small>Біля носа й рота — легше, без натиску</small></div></div>
    <button class="ctimer ${run ? 'run' : ''}" data-a="ctimer" data-i="${i}"><span id="ct-${i}">${run ? fmtSec(left) : 'Почати · ' + fmtSec(left)}</span></button></div>`;
}
const fmtSec = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

function careView() {
  if (S.careSub === 'week') return careWeekView();
  if (S.careSub === 'modes') return careModesView();
  if (S.careSub === 'log') return careLogView();
  const today = todayStr(); const day = S.careDay || today; const partId = S.carePart || careDefaultPart();
  const plan = carePlan(day); const part = plan[partId]; const key = day + '|' + partId;
  const ticks = (S.careTicks || {})[key] || [];
  const wk = careWeekN(day);
  const sub = wk < 0 ? 'план' : `тиждень ${wk + 1} · ${plan.ph2 ? 'основний етап' : 'відновлення'}`;
  const tab = (id, l) => { const lg = careLog(day, id); return `<button type="button" class="${partId === id ? 'on' : ''}" data-a="carepart" data-v="${id}">${l}${lg ? (lg.status === 'done' ? ' ✓' : ' · пропуск') : ' · ' + plan[id].min + ' хв'}</button>`; };
  const lg = careLog(day, partId);
  const status = day > today ? '' : lg
    ? `<div class="panel cstat ${lg.status}"><b>${lg.status === 'done' ? '✓ Зроблено' + (lg.done_at && ymd(new Date(lg.done_at)) === day ? ' о ' + hm(new Date(lg.done_at)) : '') : 'Пропущено'}</b><button class="btn link" data-a="careunset">Скасувати</button></div>`
    : `<div class="two" style="margin:12px 22px 0"><button class="btn lime" data-a="careset" data-v="done">Зробила</button><button class="btn ghost" data-a="careset" data-v="skipped">Пропустила</button></div>`;
  return careHead('Догляд', sub, false) + careDayBar(day) +
    `<div style="margin:10px 22px 0"><div class="seg">${tab('morning', 'Ранок')}${tab('evening', 'Вечір')}</div></div>
    <div class="csteps">${part.steps.map((s, i) => careStepHtml(s, i, key, ticks)).join('')}</div>
    ${status}
    <div class="panel warnp"><b>Пече, червоніє довше години, більше лусочок?</b><span>3 дні без апарата: вмивання → Beta-Glucan → крем.</span></div>
    <div class="clinks"><button class="btn ghost" data-a="caresub" data-v="week">План тижня</button><button class="btn ghost" data-a="caresub" data-v="modes">Режими</button><button class="btn ghost" data-a="caresub" data-v="log">Історія</button></div>
    <p class="cfoot">Рухи, частота й час — з пам’ятки режимів Booster Pro X2. Який засіб під який режим — порада, не інструкція Medicube.</p>`;
}

function careWeekView() {
  const base = parseYmd(S.careDay || todayStr()); const dow = (base.getDay() + 6) % 7;
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => { const x = new Date(base); x.setDate(base.getDate() - dow + i); return ymd(x); });
  const today = todayStr(); const ph2 = carePlan(days[6]).ph2;
  const cell = (part, day, id) => { const lg = careLog(day, id); const dots = part.steps.filter((s) => s.t === 'dev').map((s) => `<i style="background:${CARE_MODES[s.m].color}"></i>`).join('');
    return `<span class="wc ${lg ? lg.status : ''}"><span class="wd">${dots || '<i style="background:var(--off)"></i>'}<b>${esc(careSummary(part).split(' · ')[0])}</b></span><small>${esc(careSummary(part).split(' · ').slice(1).join(' · '))}</small></span>`; };
  const rows = days.map((d, i) => { const p = carePlan(d); if (d < careStart()) return `<div class="wrow pre"><span class="wn">${WD[i]}<small>${parseYmd(d).getDate()}</small></span><span class="wc" style="grid-column:span 2"><small>до старту догляду</small></span></div>`; return `<button class="wrow ${d === today ? 'today' : ''}" data-a="careopen" data-day="${d}"><span class="wn">${WD[i]}<small>${parseYmd(d).getDate()}</small></span>${cell(p.morning, d, 'morning')}${cell(p.evening, d, 'evening')}</button>`; }).join('');
  const legend = ['booster', 'mc', 'dual', 'mask'].concat(ph2 ? ['air'] : []).map((k2) => `<span><i style="background:${CARE_MODES[k2].color}"></i>${esc(CARE_MODES[k2].name)}</span>`).join('');
  return careHead('План тижня', ph2 ? 'основний етап' : 'тижні 1–3 · відновлення', true) + `
    <div class="whead"><span></span><span>Ранок</span><span>Вечір</span></div>
    <div class="wlist">${rows}</div>
    <div class="legend cl">${legend}</div>
    <div class="panel"><b>Порядок завжди</b><span style="color:var(--muted2);font-size:14px">вмивання → Air (суха шкіра) → сироватка рясно → Booster → гель/крем → MC → крем (+ SPF зранку)</span></div>
    <div class="panel cphase"><b>З 4-го тижня, якщо лусочок немає</b>
      <span><i style="background:#2d9cdb"></i><span><b>Air Shot</b> раз на тиждень, у неділю перед Dual, лише на сухій шкірі. У пам’ятці 2–3 рази, але при сухості краще рідше.</span></span>
      <span><i style="background:#f6c9d6"></i><span><b>Bubble Serum</b> (ретинол + ефірні олії): вт і пт увечері, без апарата. Спершу 2 вечори тест за вухом.</span></span>
      <small>Лусочки ще є — продовжуйте план відновлення.</small></div>
    <div class="panel warnp"><b>Ніколи</b><span>повіки · кадик · місця після процедур. Біля очей, носа й рота — низький рівень.</span></div>`;
}

function careModesView() {
  const sel = CARE_MODES[S.careMode] ? S.careMode : 'air'; const m = CARE_MODES[sel];
  const chips = CARE_ORDER.map((k2) => { const x = CARE_MODES[k2]; return `<button type="button" class="cchip ${k2 === sel ? 'on' : ''}" data-a="caremode" data-v="${k2}" aria-pressed="${k2 === sel}"><i style="background:${x.color};box-shadow:0 0 8px ${x.color}"></i><span><b>${x.code}</b><small>${esc(x.name)}</small></span></button>`; }).join('');
  const steps = m.blocks.map(([t, x], i) => `<div class="cmb"><span class="n ${i === 1 ? 'lime' : ''}">${i + 1}</span><span><b>${esc(t)}</b><span>${esc(x)}</span></span></div>`).join('');
  const order = CARE_ORDER.map((k2) => `<span class="och"><i style="background:${CARE_MODES[k2].color}"></i>${CARE_MODES[k2].code}</span>`).join('<span class="oar" aria-hidden="true">→</span>');
  return careHead('Пам’ятка режимів', 'тапни режим · колір світла = режим', true) + `<div class="cchips">${chips}</div>
    <div class="cmcard"><div class="cmh"><span class="tag" style="background:${m.color}">${m.code}</span><b>${esc(m.name)}</b><span class="led"><i style="background:${m.color};box-shadow:0 0 10px ${m.color}"></i>${esc(m.led)}</span></div>
      <span class="sub">${esc(m.sub)}</span>
      <div class="cmc"><div><small>Як часто</small><b>${esc(m.freq)}</b></div><div><small>Скільки</small><b>${esc(m.time)}</b></div></div>
      <div class="cmface">${careFace(sel, 170)}</div></div>
    <div class="panel cmsteps">${steps}</div>
    <div class="panel"><b>Порядок за одну процедуру</b><div class="ord">${order}</div><span style="font-size:14px;color:var(--muted2);line-height:1.5">Якщо за одну процедуру кілька режимів, тримайтеся цього порядку. Air Shot завжди першим і на чисту суху шкіру. Потім Booster із сироваткою, далі решта режимів із кремом або гелем. Mask іде окремим кроком із тканинною маскою. Не обов’язково використовувати всі режими одразу: обирайте ті, що потрібні сьогодні.</span></div>
    <div class="panel warnp"><b>Завжди</b>${CARE_ALWAYS.map((x) => `<span class="alw"><i></i>${esc(x)}</span>`).join('')}</div>
    <div class="panel"><b>Кнопки</b><span style="font-size:14px;color:var(--muted2)">Утримати живлення 2 сек — увімкнути · коротко живлення — рівень · коротко MODE — режим</span></div>`;
}

function careLogView() {
  const today = todayStr(); const st = careStart();
  const t = parseYmd(today); const dow = (t.getDay() + 6) % 7; const start = new Date(t); start.setDate(t.getDate() - dow - 7);
  const days = Array.from({ length: 14 }, (_, i) => { const x = new Date(start); x.setDate(start.getDate() + i); return ymd(x); });
  let done = 0, all = 0;
  for (const c of S.care || []) if (c.day >= st && c.day <= today && c.status === 'done') done++;
  for (let d = st; d <= today; d = shiftDay(d, 1)) { all += d < today ? 2 : (careLog(d, 'morning') ? 1 : 0) + (careLog(d, 'evening') ? 1 : 0) + (new Date().getHours() >= 15 && !careLog(d, 'morning') ? 1 : 0); }
  const sq = (d, id) => { const lg = careLog(d, id); if (d < st || d > today) return '<i class="sq none"></i>'; return `<i class="sq ${lg ? lg.status + ' ' + id : d < today ? 'miss' : 'none'}"></i>`; };
  const cells = days.map((d, i) => `<button class="lc ${d === today ? 'today' : ''}" data-a="careopen" data-day="${d}" ${d > today ? 'disabled' : ''}><small>${WD[i % 7]}</small><b>${parseYmd(d).getDate()}</b>${sq(d, 'morning')}${sq(d, 'evening')}</button>`).join('');
  const recent = days.filter((d) => d >= st && d <= today).reverse().slice(0, 7).map((d) => {
    const p = carePlan(d); const line = (id, l) => { const lg = careLog(d, id); return `<span class="row"><span>${l} · ${esc(careSummary(p[id]).split(' · ').slice(0, 2).join(' · '))}</span><b class="${lg?.status || ''}">${lg ? (lg.status === 'done' ? '✓' + (lg.done_at ? ' ' + hm(new Date(lg.done_at)) : '') : 'пропуск') : '—'}</b></span>`; };
    return `<button class="lday" data-a="careopen" data-day="${d}"><small>${esc(fmtDay(d, { weekday: 'short', day: 'numeric', month: 'long' }))}</small>${line('morning', 'Ранок')}${line('evening', 'Вечір')}</button>`; }).join('');
  return careHead('Історія догляду', 'що й коли робила', true) + `
    <div class="lsum"><span>з ${esc(fmtDay(st, { day: 'numeric', month: 'long' }))}</span><b>${all ? `${done} з ${all} · ${Math.round(done / all * 100)}%` : 'ще немає відміток'}</b></div>
    <div class="lgrid">${cells}</div>
    <div class="legend cl"><span><i class="sq done morning"></i>ранок</span><span><i class="sq done evening"></i>вечір</span><span><i class="sq skipped"></i>пропуск</span><span><i class="sq miss"></i>не відмічено</span></div>
    <div class="panel" style="gap:4px">${recent || '<p>Відмітки з’являться після першого догляду.</p>'}</div>
    <div class="panel cplan"><b>План не зсувається</b><span>Пропуск — просто пропуск: наступного дня робіть те, що стоїть у плані.</span></div>`;
}

function careTodayHtml(day) {
  if (day < careStart()) return '';
  const p = carePlan(day); const today = todayStr();
  const card = (id, l) => { const lg = careLog(day, id); return `<button class="ccard ${lg ? lg.status : ''}" data-a="careopen" data-day="${day}" data-part="${id}"><span class="row"><b>${l}</b>${lg?.status === 'done' ? ICON_CHECK : lg ? '<small>пропуск</small>' : p[id].steps.filter((s) => s.t === 'dev').map((s) => `<i style="background:${CARE_MODES[s.m].color}"></i>`).join('')}</span><small>${esc(careSummary(p[id]))}</small></button>`; };
  return `<div class="sec"><h2>Догляд</h2></div><div class="ccards">${card('morning', 'Ранок')}${card('evening', 'Вечір')}</div>`;
}

let careTimerH = null;
function careTimerStart(key, i, min) {
  if (S.timer && S.timer.key === key && S.timer.i === i) { clearInterval(careTimerH); S.timer = null; render(); return; }
  clearInterval(careTimerH);
  S.timer = { key, i, end: Date.now() + min * 60000 }; render();
  careTimerH = setInterval(() => {
    if (!S.timer) return clearInterval(careTimerH);
    const left = Math.max(0, Math.round((S.timer.end - Date.now()) / 1000));
    const el = document.getElementById('ct-' + S.timer.i); if (el) el.textContent = fmtSec(left);
    if (left <= 0) {
      clearInterval(careTimerH); const tm = S.timer; S.timer = null;
      try { navigator.vibrate?.([200, 100, 200]); } catch (_) {}
      const [day, partId] = tm.key.split('|'); const steps = carePlan(day)[partId].steps;
      const t = (S.careTicks ||= {})[tm.key] ||= []; if (!t.includes(tm.i)) t.push(tm.i);
      const lastDev = steps.map((s, j) => s.t === 'dev' ? j : -1).filter((j) => j >= 0).pop();
      if (tm.i === lastDev && !careLog(day, partId) && day <= todayStr()) careSet(day, partId, 'done');
      else { render(); toast('Готово — переходь до наступного кроку'); }
    }
  }, 1000);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]'); if (!el || !el.dataset.a.startsWith('care') && el.dataset.a !== 'ctimer') return;
  const a = el.dataset.a; const today = todayStr();
  const day = S.careDay || today; const partId = S.carePart || careDefaultPart();
  if (a === 'careopen') { const od = el.dataset.day && el.dataset.day > careStart() ? el.dataset.day : careStart(); S.view = 'care'; S.careSub = null; S.careDay = od !== today ? od : null; if (el.dataset.part) S.carePart = el.dataset.part; render(); window.scrollTo(0, 0); }
  else if (a === 'carepart') { S.carePart = el.dataset.v; render(); }
  else if (a === 'careday') setCareDay(shiftDay(day, Number(el.dataset.v)));
  else if (a === 'caretick') { const key = day + '|' + partId; const t = (S.careTicks ||= {})[key] ||= []; const i = Number(el.dataset.i); const j = t.indexOf(i); if (j >= 0) t.splice(j, 1); else t.push(i); render(); }
  else if (a === 'ctimer') { const i = Number(el.dataset.i); careTimerStart(day + '|' + partId, i, carePlan(day)[partId].steps[i].min); }
  else if (a === 'careset') careSet(day, partId, el.dataset.v);
  else if (a === 'careunset') careUnset(day, partId);
  else if (a === 'caresub') { S.careSub = el.dataset.v; render(); window.scrollTo(0, 0); }
  else if (a === 'caremode') { S.careMode = el.dataset.v; render(); }
  else if (a === 'careback') { S.careSub = null; render(); window.scrollTo(0, 0); }
});
function setCareDay(d) { if (d < careStart()) d = careStart(); S.careDay = d === todayStr() ? null : d; render(); }
document.addEventListener('change', (e) => { if (e.target.dataset && 'caredate' in e.target.dataset && e.target.value) setCareDay(e.target.value); });

// ================= «Щось не так» =================
function openIssue(day) {
  const t = todayStr(); S.mjFrom = S.view === 'today' ? 'today' : null;
  S.view = 'mj'; S.mjSub = 'issue'; S.mjDay = day && day !== t ? day : null;
  S.iss = { symptoms: new Set(), sev: null, note: '' }; render(); window.scrollTo(0, 0);
}
function issueView() {
  const c = S.iss; const sevL = ['Легко', 'Помірно', 'Сильно'];
  const danger = c.sev === 3 || ((c.symptoms.has('Біль у животі') || c.symptoms.has('Блювання')) && c.sev >= 2);
  const ex = checkinOf(mjd(), 'day');
  return mjHead('Що не так?', 'день без запису = все добре') + dayBar() + `
    ${ex && (ex.symptoms?.length || ex.severity) ? `<div class="panel" style="gap:4px"><small style="color:var(--muted)">Уже записано за цей день</small><b>${esc((ex.symptoms || []).join(', ') || '—')}${ex.severity ? ' · ' + ['', 'легко', 'помірно', 'сильно'][ex.severity] : ''}</b></div>` : ''}
    <div class="panel"><div class="chips">${SYMPTOMS.map((s) => `<button type="button" class="opt ${c.symptoms.has(s) ? 'on' : ''}" data-a="isssym" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>
    <div class="panel"><h3>Наскільки сильно?</h3><div class="seg">${sevL.map((l, i) => `<button type="button" class="${c.sev === i + 1 ? 'on' : ''}" data-a="isssev" data-v="${i + 1}">${l}</button>`).join('')}</div></div>
    ${danger ? '<div class="panel warn"><b>Будь уважна</b><p>Сильний постійний біль у животі (особливо з віддачею в спину), багаторазове блювання, неможливість пити, сильне запаморочення або дуже мало сечі — звернись до лікаря терміново.</p></div>' : ''}
    <div class="panel"><label class="lbl">Коментар (не обовʼязково)<textarea rows="2" data-issnote placeholder="напр. після жирної їжі">${esc(c.note)}</textarea></label>
      <button class="btn" data-a="isssave">Записати</button></div>`;
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-a]'); if (!el || !el.dataset.a.startsWith('iss')) return;
  const a = el.dataset.a;
  if (a === 'issopen') return openIssue(el.dataset.day);
  const c = S.iss; if (!c) return;
  if (a === 'isssym') { const v = el.dataset.v; if (c.symptoms.has(v)) c.symptoms.delete(v); else c.symptoms.add(v); render(); }
  else if (a === 'isssev') { const v = Number(el.dataset.v); c.sev = c.sev === v ? null : v; render(); }
  else if (a === 'isssave') {
    if (!c.symptoms.size && !c.note.trim()) return toast('Вибери, що турбує');
    const day = mjd(); const ex = checkinOf(day, 'day') || {};
    const row = { day, slot: 'day', symptoms: [...new Set([...(ex.symptoms || []), ...c.symptoms])], severity: Math.max(ex.severity || 0, c.sev || 1),
      appetite: c.symptoms.has('Немає апетиту') ? 2 : ex.appetite ?? null, energy: ex.energy ?? null, protein: ex.protein ?? null,
      note: [ex.note, c.note.trim()].filter(Boolean).join(' · ') || null };
    const { data, error } = await sb.from('checkins').upsert(row, { onConflict: 'user_id,day,slot' }).select().single();
    if (error) return toast('Не вдалося зберегти: ' + error.message);
    S.mj.checkins = S.mj.checkins.filter((x) => !(x.day === day && x.slot === 'day')).concat(data);
    S.iss = null; leaveMj(); render(); window.scrollTo(0, 0); toast('Записала');
  }
});
document.addEventListener('input', (e) => { if (e.target.dataset && 'issnote' in e.target.dataset && S.iss) S.iss.note = e.target.value; });
function issuesHtml() {
  const t = todayStr(); const from = shiftDay(t, -13);
  const byDay = {};
  for (const c of S.mj.checkins) { if (c.day < from || c.day > t) continue; if (!(c.symptoms?.length) && !(c.severity > 0)) continue; (byDay[c.day] ||= []).push(c); }
  const ds = Object.keys(byDay).sort().reverse();
  const inj = injMed();
  const rows = ds.map((d) => { const cs = byDay[d]; const sy = [...new Set(cs.flatMap((c) => c.symptoms || []))]; const sev = Math.max(...cs.map((c) => c.severity || 0));
    let after = ''; if (inj) { for (let i = 0; i <= 6; i++) { const r = S.intakes.get(k(inj.id, shiftDay(d, -i))); if (r?.status === 'taken') { after = i === 0 ? ' · день уколу' : ` · ${i} дн. після уколу`; break; } } }
    const note = cs.map((c) => c.note).filter(Boolean).join(' · ');
    return `<div class="mrow"><span class="f"><b>${esc(sy.join(', ') || 'Самопочуття')}${sev ? ' · ' + ['', 'легко', 'помірно', 'сильно'][sev] : ''}</b><small>${esc(fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' }))}${esc(after)}${note ? ' · ' + esc(note) : ''}</small></span><i class="sev s${sev}"></i>${cs.length === 1 ? `<button class="shx" data-a="mjckdel" data-id="${cs[0].id}" aria-label="Видалити">✕</button>` : ''}</div>`; }).join('');
  return `<div class="sec"><h2>Самопочуття</h2><span class="tip">не відмічено = все добре</span></div>
    <div class="panel" style="gap:4px">${rows || '<p style="margin:0">За 2 тижні скарг немає.</p>'}
      ${ds.length && ds.length < 14 ? `<div class="okline">Інші ${14 - ds.length} дн. — без скарг</div>` : ''}
      <button class="btn warnbtn" data-a="issopen">+ Щось не так</button></div>`;
}
