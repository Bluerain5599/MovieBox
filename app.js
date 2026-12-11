import * as S from './store.js';
import * as L from './lookup.js';
import * as Covers from './covers.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FORMATS = ['DVD', 'Blu-ray', '4K UHD', 'Other'];

let tab = 'collection';
let query = '';
let fmtFilter = 'all';
let statusFilter = 'all'; // all | lent | review
let scanner = null;
let bulk = true;
let lastCode = '';
let lastAt = 0;
let scanLog = [];

// ---------- helpers ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2400);
}
const ago = (ms) => {
  const d = Math.floor((Date.now() - ms) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`;
};
const coverOf = (m) => (m.hasCover && Covers.url(m.id)) || m.poster || '';
const posterStyle = (m) => (coverOf(m) ? `style="background-image:url('${esc(coverOf(m))}')"` : '');
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- shell ----------
function chrome() {
  const st = S.get();
  $('#count').textContent = st.movies.length ? `(${st.movies.length})` : '';
  const unread = S.unreadCount();
  $('#badge').hidden = !unread;
  $('#badge').textContent = unread;
  const lent = st.movies.filter((m) => m.loan).length;
  $('#lentBadge').hidden = !lent;
  $('#lentBadge').textContent = lent;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

function render() {
  chrome();
  if (tab !== 'scan') stopScanner();
  const v = $('#view');
  if (tab === 'collection') v.innerHTML = collectionView();
  else if (tab === 'scan') {
    if (!$('#reader')) v.innerHTML = scanView();
    else renderScanLog();
  } else if (tab === 'lent') v.innerHTML = lentView();
  else v.innerHTML = settingsView();
}

// ---------- collection ----------
function filtered() {
  const q = query.trim().toLowerCase();
  return S.get().movies.filter((m) => {
    if (fmtFilter !== 'all' && m.format !== fmtFilter) return false;
    if (statusFilter === 'lent' && !m.loan) return false;
    if (statusFilter === 'review' && !m.pending) return false;
    if (!q) return true;
    return [m.title, m.year, m.barcode, m.director, (m.genres || []).join(' ')].join(' ').toLowerCase().includes(q);
  });
}
function collectionView() {
  const all = S.get().movies;
  const review = all.filter((m) => m.pending).length;
  const items = filtered();
  return `
  <div class="row">
    <input id="q" type="search" placeholder="Search title, year, barcode…" value="${esc(query)}">
    <button class="btn" data-act="add">+ Add</button>
  </div>
  <div class="row">
    <select id="fmt"><option value="all">All formats</option>${FORMATS.map((f) => `<option ${f === fmtFilter ? 'selected' : ''}>${f}</option>`).join('')}</select>
    <select id="status">
      <option value="all">Everything</option>
      <option value="lent" ${statusFilter === 'lent' ? 'selected' : ''}>Lent out</option>
      <option value="review" ${statusFilter === 'review' ? 'selected' : ''}>Needs review (${review})</option>
    </select>
  </div>
  ${items.length ? `<div class="grid">${items.map(card).join('')}</div>` : `<div class="empty">${all.length ? 'No matches.' : 'Your collection is empty.<br>Tap Scan to add discs, or load demo data in Settings.'}</div>`}`;
}
function card(m) {
  return `<div class="card" data-act="open" data-id="${m.id}">
    <div class="poster" ${posterStyle(m)}>${coverOf(m) ? '' : esc(m.title)}</div>
    <span class="tag ${m.pending ? 'review' : ''}">${m.pending ? 'Review' : esc(m.format)}</span>
    ${m.loan ? `<span class="tag lent">Lent</span>` : ''}
    <div class="meta"><div class="t">${esc(m.title)}</div><div class="s">${esc(m.year || '')} ${m.pending ? '· unmatched' : ''}</div></div>
  </div>`;
}

// ---------- detail ----------
function openDetail(id) {
  const m = S.getMovie(id);
  if (!m) return;
  const dlg = $('#dlg');
  const meta = [m.year, m.runtime ? `${m.runtime} min` : '', m.rated].filter(Boolean).join(' · ');
  const ratings = [m.rating ? `TMDB ${m.rating}` : '', m.imdbRating ? `IMDb ${m.imdbRating}` : '', m.rottenTomatoes ? `RT ${m.rottenTomatoes}` : ''].filter(Boolean);
  dlg.innerHTML = `<div class="dlg">
    <div class="hero"><div class="p" ${posterStyle(m)}></div>
      <div><h2>${esc(m.title)}</h2><div class="muted">${esc(meta)}</div>
        <div class="pills">${(m.genres || []).map((g) => `<span>${esc(g)}</span>`).join('')}${ratings.map((r) => `<span>${esc(r)}</span>`).join('')}</div>
        ${m.director ? `<div class="muted">Directed by ${esc(m.director)}</div>` : ''}
        ${m.barcode ? `<div class="muted">Barcode ${esc(m.barcode)}</div>` : ''}
      </div></div>
    ${m.overview ? `<p>${esc(m.overview)}</p>` : ''}
    <div id="trailerBox"></div>
    <div class="row">
      ${m.trailerKey ? `<button class="btn ghost" data-act="trailer" data-id="${m.id}">▶ Play trailer</button>` : `<a class="btn ghost" style="text-decoration:none" target="_blank" rel="noopener" href="${L.trailerSearchUrl(m)}">▶ Find trailer on YouTube</a>`}
      <select data-act="setFormat" data-id="${m.id}">${FORMATS.map((f) => `<option ${f === m.format ? 'selected' : ''}>${f}</option>`).join('')}</select>
    </div>
    ${m.loan ? `<div class="row"><div>Lent to <b>${esc(m.loan.borrower)}</b> · ${ago(m.loan.date)}${S.daysOut(m.loan) >= m.loan.remindAfterDays ? ' <span class="over">overdue</span>' : ''}</div><button class="btn" data-act="return" data-id="${m.id}">Mark returned</button></div>`
      : `<div class="row"><input id="borrower" placeholder="Lend to… (name)"><input id="remind" type="number" min="1" style="max-width:110px" value="${S.get().settings.remindAfterDays}" title="Remind after N days"><button class="btn" data-act="lend" data-id="${m.id}">Lend</button></div><div class="muted">Reminder after the number of days shown.</div>`}
    ${m.loanHistory?.length ? `<details><summary class="muted">Loan history (${m.loanHistory.length})</summary>${m.loanHistory.map((h) => `<div class="muted">${esc(h.borrower)}: ${new Date(h.from).toLocaleDateString()} → ${new Date(h.to).toLocaleDateString()}</div>`).join('')}</details>` : ''}
    <div class="row"><label class="btn ghost" style="text-align:center">📷 ${m.hasCover ? 'Replace my cover' : 'Add my cover photo'}<input id="coverIn" data-id="${m.id}" type="file" accept="image/*" hidden></label>${m.hasCover ? `<button class="btn ghost" data-act="rmCover" data-id="${m.id}">Remove my cover</button>` : ''}</div>
    <div class="row" style="margin-top:16px">
      <button class="btn ghost" data-act="match" data-id="${m.id}">${m.pending ? 'Find match' : 'Re-match'}</button>
      <button class="btn bad" data-act="delete" data-id="${m.id}">Remove</button>
      <button class="btn ghost" data-act="close">Close</button>
    </div></div>`;
  dlg.showModal();
}

// ---------- search / match dialog (also used for manual add) ----------
function openMatch(id) {
  const m = id ? S.getMovie(id) : null;
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="dlg">
    <h2>${m ? 'Find the right movie' : 'Add a movie'}</h2>
    <div class="row"><input id="mq" placeholder="Title" value="${esc(m?.title || '')}"><input id="my" placeholder="Year" style="max-width:90px" value="${esc(m?.year || '')}"><button class="btn" data-act="msearch">Search</button></div>
    <div id="mres" class="list muted">${S.get().settings.tmdbKey ? '' : 'No TMDB key set (Settings), so you can only save the title as typed.'}</div>
    <div class="row"><select id="mfmt">${FORMATS.map((f) => `<option ${f === (m?.format || 'Blu-ray') ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <button class="btn ghost" data-act="msave" data-id="${id || ''}">Save as typed</button><button class="btn ghost" data-act="close">Cancel</button></div></div>`;
  if (!dlg.open) dlg.showModal();
  if (S.get().settings.tmdbKey && m?.title) doMatchSearch();
}
async function doMatchSearch() {
  const res = $('#mres');
  res.textContent = 'Searching…';
  const hits = await L.tmdbSearch($('#mq').value, $('#my').value, S.get().settings.tmdbKey);
  res.innerHTML = hits.length
    ? hits.map((h) => `<div class="item" data-act="mpick" data-tmdb="${h.tmdbId}"><div class="thumb" style="background-image:url('${esc(h.poster)}')"></div><div class="grow"><b>${esc(h.title)}</b> <span class="muted">${esc(h.year)}</span><div class="muted">${esc((h.overview || '').slice(0, 90))}…</div></div></div>`).join('')
    : 'No results.';
}
async function pickMatch(tmdbId, id) {
  toast('Fetching details…');
  try {
    const d = await L.fullDetails(tmdbId, S.get().settings);
    const fmt = $('#mfmt')?.value;
    if (id) S.updateMovie(id, { ...d, format: fmt, pending: false });
    else S.addMovie({ ...d, format: fmt });
    $('#dlg').close();
    toast(`Saved ${d.title}`);
  } catch (e) {
    toast('Lookup failed: ' + e.message);
  }
}

// ---------- scan ----------
function scanView() {
  return `
  <div class="row"><label class="chk"><input type="checkbox" id="bulk" ${bulk ? 'checked' : ''}> Bulk mode (keep scanning)</label></div>
  <div id="reader"></div>
  <div class="row" style="justify-content:center"><button class="btn" data-act="scanStart">Start camera</button><button class="btn ghost" data-act="scanStop">Stop</button></div>
  <div class="row"><input id="manual" inputmode="numeric" placeholder="Type or USB-scan a barcode, press Enter"><button class="btn ghost" data-act="manualGo">Add</button></div>
  <div class="log" id="log"></div>`;
}
function renderScanLog() {
  const el = $('#log');
  if (el) el.innerHTML = scanLog.slice(0, 15).map((l) => `<div class="${l.cls}">${esc(l.text)}</div>`).join('');
}
function log(text, cls = '') {
  scanLog.unshift({ text, cls });
  renderScanLog();
  toast(text);
}
function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Html5Qrcode) return res();
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('Could not load scanner'));
    document.head.appendChild(s);
  });
}
async function startScanner() {
  if (scanner) return;
  try {
    await loadScript('vendor/html5-qrcode.min.js');
    const F = window.Html5QrcodeSupportedFormats;
    scanner = new window.Html5Qrcode('reader', { formatsToSupport: [F.EAN_13, F.UPC_A, F.UPC_E, F.EAN_8], verbose: false, useBarCodeDetectorIfSupported: true });
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 280, height: 140 } }, onCode, () => {});
  } catch (e) {
    scanner = null;
    log('Camera unavailable: ' + (e.message || e) + '. Needs HTTPS and camera permission. You can still type barcodes below.', 'bad');
  }
}
async function stopScanner() {
  if (!scanner) return;
  const s = scanner;
  scanner = null;
  try { await s.stop(); s.clear(); } catch {}
}
async function onCode(raw) {
  const code = String(raw).replace(/\D/g, '');
  if (!code) return;
  const now = Date.now();
  if (code === lastCode && now - lastAt < 4000) return;
  lastCode = code;
  lastAt = now;
  navigator.vibrate?.(60);
  const dupe = S.findByBarcode(code);
  if (dupe && !dupe.pending) return log(`Already in collection: ${dupe.title}`, 'warn');
  log(`Looking up ${code}…`);
  const r = await L.resolveBarcode(code, S.get().settings);
  if (r.status === 'blocked' || r.status === 'rate') {
    // Service problem, not a missing disc: don't clutter the review list; let the user retry later.
    lastCode = '';
    return log(r.status === 'rate' ? 'Barcode service is rate-limited right now. Try again later.' : "Can't reach the barcode service from the browser (blocked). Check the Lookup proxy URL in Settings (see README).", 'bad');
  }
  let m;
  if (r.status === 'ok') {
    // A previously unmatched record for this barcode gets completed in place instead of duplicated.
    m = dupe ? S.updateMovie(dupe.id, { ...r.movie, barcode: code, pending: false }) : S.addMovie({ ...r.movie, barcode: code });
    log(`${dupe ? 'Matched' : 'Added'}: ${m.title} (${m.year}) · ${m.format}`, 'ok');
  } else if (dupe) {
    m = dupe;
    log(`Still no match for ${code}. Use Find match on its card.`, 'warn');
  } else {
    m = S.addMovie({ title: r.movie.title || `Unidentified ${code}`, year: r.movie.year || '', format: r.movie.format || 'Blu-ray', barcode: code, pending: true });
    log(r.status === 'partial' ? `Found "${m.title}" but no movie match in TMDB${S.get().settings.tmdbKey ? '' : ' (no TMDB key set)'}: saved for review` : `Barcode ${code} not found: ${r.detail || 'no details'}. Saved for review`, 'warn');
  }
  if (!bulk) {
    await stopScanner();
    openDetail(m.id);
  }
}

// ---------- lent ----------
function lentView() {
  const lent = S.get().movies.filter((m) => m.loan).sort((a, b) => a.loan.date - b.loan.date);
  if (!lent.length) return `<div class="empty">Nothing is lent out right now.</div>`;
  return `<div class="list">${lent.map((m) => {
    const d = S.daysOut(m.loan);
    const over = d >= m.loan.remindAfterDays;
    return `<div class="item" data-act="open" data-id="${m.id}"><div class="thumb" ${posterStyle(m)}></div>
      <div class="grow"><b>${esc(m.title)}</b><div class="muted">${esc(m.loan.borrower)} · ${d} day${d === 1 ? '' : 's'} out</div>
      ${over ? '<div class="over">Overdue: ask for it back</div>' : `<div class="muted">Reminder in ${m.loan.remindAfterDays - d} days</div>`}</div>
      <button class="btn sm" data-act="return" data-id="${m.id}">Returned</button></div>`;
  }).join('')}</div>`;
}

// ---------- settings ----------
function settingsView() {
  const s = S.get().settings;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  return `
  <label class="f">Remind me after (days lent)</label><input id="s_days" type="number" min="1" value="${s.remindAfterDays}">
  <label class="f">Then repeat every (days)</label><input id="s_repeat" type="number" min="1" value="${s.repeatEveryDays}">
  <div class="row"><button class="btn ghost" data-act="enablePush">Enable push notifications (${perm})</button></div>
  <div class="muted">On iPhone, push works after you use Share → Add to Home Screen. Reminders are checked when the app opens; true background push comes with the server step.</div>
  <label class="f">TMDB API key (v3) · free at themoviedb.org</label><input id="s_tmdb" value="${esc(s.tmdbKey)}" autocomplete="off">
  <label class="f">OMDb API key (optional, adds IMDb / Rotten Tomatoes)</label><input id="s_omdb" value="${esc(s.omdbKey)}" autocomplete="off">
  <label class="f">Lookup proxy URL (needed for barcode lookup, see README)</label><input id="s_proxy" value="${esc(s.proxyUrl)}" placeholder="https://moviebox-upc.yourname.workers.dev" autocomplete="off">
  <div class="row"><button class="btn" data-act="saveSettings">Save settings</button></div>
  <hr style="border-color:var(--line);margin:20px 0">
  <div class="row"><button class="btn ghost" data-act="exportJSON">Export backup (JSON)</button><button class="btn ghost" data-act="exportCSV">Export CSV</button></div>
  <div class="row"><label class="btn ghost" style="text-align:center">Import backup / CSV<input id="imp" type="file" accept=".json,.csv" hidden></label><button class="btn ghost" data-act="demo">Load demo data</button></div>
  <div class="muted">TMDB attribution: this product uses the TMDB API but is not endorsed or certified by TMDB.</div>`;
}

// ---------- bell ----------
function openBell() {
  const st = S.get();
  const dlg = $('#bellDlg');
  dlg.innerHTML = `<div class="dlg"><h2>Notifications</h2>${st.notifs.length ? st.notifs.map((n) => `<div class="notif ${n.read ? '' : 'unread'}" data-act="notif" data-id="${n.movieId || ''}">${esc(n.text)}<small>${ago(n.at)}</small></div>`).join('') : '<div class="empty">No notifications yet.</div>'}
  <div class="row"><button class="btn ghost" data-act="closeBell">Close</button></div></div>`;
  dlg.showModal();
  S.markAllRead();
}

// ---------- reminders ----------
async function checkReminders() {
  const fresh = S.runReminders();
  if (!fresh.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const f of fresh) {
    try {
      if (reg) reg.showNotification('MovieBox', { body: f.text, icon: 'icons/icon-192.png', tag: f.movieId });
      else new Notification('MovieBox', { body: f.text });
    } catch {}
  }
}

// ---------- demo ----------
function loadDemo() {
  const d = [['The Matrix', 1999, 'DVD'], ['Blade Runner 2049', 2017, '4K UHD'], ['Spirited Away', 2001, 'Blu-ray'], ['Alien', 1979, 'Blu-ray'], ['Heat', 1995, 'DVD'], ['Parasite', 2019, 'Blu-ray'], ['Arrival', 2016, 'Blu-ray'], ['Back to the Future', 1985, 'DVD']];
  d.forEach(([title, year, format], i) => S.addMovie({ title, year: String(year), format, barcode: `99900000${i}` }));
  S.lend(S.get().movies[0].id, 'Marc', 14);
  S.get().movies[0].loan.date -= 20 * 86400000; // 20 days ago, so a reminder fires
  toast('Demo data loaded');
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (el && el.tagName === 'SELECT') return;
  const tabBtn = e.target.closest('.tabs button');
  if (tabBtn) { tab = tabBtn.dataset.tab; return render(); }
  if (e.target.closest('#bell')) return openBell();
  if (!el) return;
  const id = el.dataset.id;
  switch (el.dataset.act) {
    case 'open': return openDetail(id);
    case 'close': return $('#dlg').close();
    case 'closeBell': return $('#bellDlg').close();
    case 'add': return openMatch(null);
    case 'match': return openMatch(id);
    case 'msearch': return doMatchSearch();
    case 'mpick': return pickMatch(el.dataset.tmdb, $('#dlg [data-act=msave]')?.dataset.id || '');
    case 'msave': {
      const title = $('#mq').value.trim();
      if (!title) return toast('Enter a title');
      const patch = { title, year: $('#my').value.trim(), format: $('#mfmt').value, pending: false };
      if (id) S.updateMovie(id, patch); else S.addMovie(patch);
      $('#dlg').close();
      return toast('Saved');
    }
    case 'trailer': {
      const m = S.getMovie(id);
      $('#trailerBox').innerHTML = `<div class="trailer"><iframe src="https://www.youtube-nocookie.com/embed/${esc(m.trailerKey)}?autoplay=1&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
      return;
    }
    case 'lend': {
      const name = $('#borrower').value.trim();
      if (!name) return toast('Who is borrowing it?');
      S.lend(id, name, $('#remind').value);
      openDetail(id);
      return toast(`Lent to ${name}`);
    }
    case 'return': S.returnMovie(id); if ($('#dlg').open) openDetail(id); return toast('Marked returned');
    case 'delete': if (confirm('Remove this movie from your collection?')) { S.removeMovie(id); Covers.del(id); $('#dlg').close(); } return;
    case 'rmCover': await Covers.del(id); S.updateMovie(id, { hasCover: false }); return openDetail(id);
    case 'scanStart': return startScanner();
    case 'scanStop': return stopScanner();
    case 'manualGo': { const i = $('#manual'); const v = i.value; i.value = ''; return onCode(v); }
    case 'saveSettings':
      S.setSettings({ remindAfterDays: Number($('#s_days').value) || 14, repeatEveryDays: Number($('#s_repeat').value) || 7, tmdbKey: $('#s_tmdb').value.trim(), omdbKey: $('#s_omdb').value.trim(), proxyUrl: $('#s_proxy').value.trim() });
      return toast('Settings saved');
    case 'enablePush': {
      if (!('Notification' in window)) return toast('Not supported in this browser');
      await Notification.requestPermission();
      return render();
    }
    case 'exportJSON': return download('moviebox-backup.json', S.exportJSON(), 'application/json');
    case 'exportCSV': return download('moviebox.csv', S.exportCSV(), 'text/csv');
    case 'demo': loadDemo(); await checkReminders(); return render();
    case 'notif': $('#bellDlg').close(); if (id) openDetail(id); return;
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    query = e.target.value;
    const pos = e.target.selectionStart;
    $('#view').innerHTML = collectionView();
    const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos);
  }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'fmt') { fmtFilter = t.value; render(); }
  else if (t.id === 'status') { statusFilter = t.value; render(); }
  else if (t.id === 'bulk') bulk = t.checked;
  else if (t.id === 'coverIn' && t.files[0]) {
    try {
      const id = t.dataset.id;
      await Covers.set(id, await Covers.shrink(t.files[0]));
      S.updateMovie(id, { hasCover: true });
      openDetail(id);
      toast('Cover saved');
    } catch (err) { toast(err.message); }
  }
  else if (t.dataset.act === 'setFormat') S.updateMovie(t.dataset.id, { format: t.value });
  else if (t.id === 'imp' && t.files[0]) {
    const f = t.files[0];
    const text = await f.text();
    try {
      if (f.name.endsWith('.json')) { S.importJSON(text); toast('Backup restored'); }
      else toast(`Imported ${S.importCSV(text)} rows`);
    } catch (err) { toast('Import failed: ' + err.message); }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'manual') { e.preventDefault(); const v = e.target.value; e.target.value = ''; onCode(v); }
  if (e.key === 'Enter' && (e.target.id === 'mq' || e.target.id === 'my')) doMatchSearch();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkReminders(); render(); } });
S.onChange(() => { chrome(); if (tab === 'collection' && !$('#dlg').open && !document.activeElement?.matches?.('#q')) $('#view').innerHTML = collectionView(); else if (tab === 'lent') $('#view').innerHTML = lentView(); });

// ---------- boot ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
Covers.preload().then(checkReminders).then(render);
setInterval(checkReminders, 3600000);
