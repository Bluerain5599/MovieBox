// Data layer. Everything the UI needs goes through this file, so swapping
// localStorage for Supabase (sync across phone + desktop) later only touches here.
const KEY = 'moviebox.v1';
const DEFAULTS = { remindAfterDays: 14, repeatEveryDays: 7, tmdbKey: '', omdbKey: '', proxyUrl: '' };

let state = load();
const listeners = new Set();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s) return { movies: [], notifs: [], ...s, settings: { ...DEFAULTS, ...(s.settings || {}) } };
  } catch {}
  return { movies: [], notifs: [], settings: { ...DEFAULTS } };
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn());
}
export const onChange = (fn) => listeners.add(fn);
export const get = () => state;
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function addMovie(m) {
  const movie = { id: uid(), format: 'Blu-ray', addedAt: Date.now(), loan: null, loanHistory: [], ...m };
  state.movies.unshift(movie);
  save();
  return movie;
}
export function updateMovie(id, patch) {
  const m = state.movies.find((x) => x.id === id);
  if (m) Object.assign(m, patch);
  save();
  return m;
}
export function removeMovie(id) {
  state.movies = state.movies.filter((x) => x.id !== id);
  save();
}
export const findByBarcode = (code) => state.movies.find((m) => m.barcode === code);
export const getMovie = (id) => state.movies.find((m) => m.id === id);

export function lend(id, borrower, remindAfterDays) {
  const m = getMovie(id);
  if (!m) return;
  m.loan = { borrower: borrower.trim(), date: Date.now(), remindAfterDays: Number(remindAfterDays) || state.settings.remindAfterDays, lastRemindedAt: null };
  save();
}
export function returnMovie(id) {
  const m = getMovie(id);
  if (!m || !m.loan) return;
  m.loanHistory.unshift({ borrower: m.loan.borrower, from: m.loan.date, to: Date.now() });
  m.loan = null;
  save();
}
export const daysOut = (loan) => Math.floor((Date.now() - loan.date) / 86400000);

export function setSettings(patch) {
  Object.assign(state.settings, patch);
  save();
}

// ---- Notifications (the in-app bell) ----
export function addNotif(text, movieId) {
  state.notifs.unshift({ id: uid(), text, movieId, at: Date.now(), read: false });
  state.notifs = state.notifs.slice(0, 100);
  save();
}
export function markAllRead() {
  state.notifs.forEach((n) => (n.read = true));
  save();
}
export const unreadCount = () => state.notifs.filter((n) => !n.read).length;

// Creates a reminder when a loan passes its threshold, then repeats weekly.
// Returns the new notifications so the caller can also show a system push.
export function runReminders() {
  const fresh = [];
  const repeatMs = state.settings.repeatEveryDays * 86400000;
  for (const m of state.movies) {
    const l = m.loan;
    if (!l) continue;
    const d = daysOut(l);
    const due = d >= l.remindAfterDays;
    const again = !l.lastRemindedAt || Date.now() - l.lastRemindedAt >= repeatMs;
    if (due && again) {
      l.lastRemindedAt = Date.now();
      const text = `${l.borrower} has had "${m.title}" for ${d} days. Time to ask for it back?`;
      state.notifs.unshift({ id: uid(), text, movieId: m.id, at: Date.now(), read: false });
      fresh.push({ text, movieId: m.id });
    }
  }
  if (fresh.length) {
    state.notifs = state.notifs.slice(0, 100);
    save();
  }
  return fresh;
}

// ---- Import / export ----
export const exportJSON = () => JSON.stringify(state, null, 2);
export function importJSON(text) {
  const s = JSON.parse(text);
  if (!Array.isArray(s.movies)) throw new Error('Not a MovieBox backup');
  state = { movies: s.movies, notifs: s.notifs || [], settings: { ...DEFAULTS, ...state.settings } };
  save();
}
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export function exportCSV() {
  const head = ['title', 'year', 'format', 'barcode', 'imdbId', 'tmdbId', 'rating', 'lentTo', 'lentOn'];
  const rows = state.movies.map((m) => [m.title, m.year, m.format, m.barcode, m.imdbId, m.tmdbId, m.rating, m.loan?.borrower, m.loan ? new Date(m.loan.date).toISOString().slice(0, 10) : '']);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}
export function importCSV(text) {
  // Minimal CSV: first column title, optional year,format,barcode in the same order as the export.
  const rows = text.split(/\r?\n/).filter(Boolean).map((l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
  let n = 0;
  for (const r of rows.slice(/title/i.test(rows[0]?.[0] || '') ? 1 : 0)) {
    if (!r[0]) continue;
    addMovie({ title: r[0], year: r[1] || '', format: r[2] || 'DVD', barcode: r[3] || '' });
    n++;
  }
  return n;
}
