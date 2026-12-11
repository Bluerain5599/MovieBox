// Lookup pipeline: barcode -> product title (UPC service) -> movie details (TMDB) -> extra ratings (OMDb).
// NOTE: in the browser, some of these calls can be blocked by CORS. When we add the backend,
// move this whole file into a server function (this also keeps API keys off the device).
const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/w342';

export function guessFormat(text = '') {
  const t = text.toLowerCase();
  if (/4k|ultra hd|uhd/.test(t)) return '4K UHD';
  if (/blu-?ray|bluray|\bbd\b/.test(t)) return 'Blu-ray';
  if (/dvd/.test(t)) return 'DVD';
  return 'Blu-ray';
}
const STUDIOS = /^(sony pictures( home entertainment)?|warner (bros\.?( home (video|entertainment))?|home (video|entertainment))|universal( studios)?( home (video|entertainment))?|paramount( pictures| home entertainment)?|20th century fox( home entertainment)?|walt disney( studios)?( home entertainment)?|disney|mgm( home entertainment)?|lionsgate( films)?|columbia( pictures)?|new line( cinema)?|miramax|dreamworks|criterion collection)\s*[-:\u2013|]\s*/i;
export function cleanTitle(raw = '') {
  return raw
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(STUDIOS, '')
    .replace(/\bdigital video disc\b/gi, ' ')
    .replace(/\b(4k|ultra hd|uhd|blu-?ray|dvd|digital( copy| hd)?|combo pack|special edition|collector'?s edition|widescreen|steelbook|\d+-disc|criterion collection)\b/gi, ' ')
    .replace(/[-:–]\s*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const yearFrom = (s = '') => (s.match(/\b(19[2-9]\d|20[0-3]\d)\b/) || [])[1] || '';

// Returns { product } on success, or { error: 'blocked' | 'rate' | 'notfound' }.
// 'blocked' means the browser could not reach the service at all (usually CORS), see worker/upc-proxy.js.
export async function upcLookup(code, settings = {}) {
  const base = settings.proxyUrl ? settings.proxyUrl.replace(/\/+$/, '') + '/' : 'https://api.upcitemdb.com/prod/trial/lookup';
  try {
    const r = await fetch(`${base}?upc=${encodeURIComponent(code)}`);
    if (r.status === 429) return { error: 'rate' };
    if (!r.ok) return { error: 'notfound', detail: `service replied HTTP ${r.status}` };
    const j = await r.json();
    const it = j.items?.[0];
    if (!it) return { error: 'notfound', detail: `service has no record (code ${j.code || '?'}, total ${j.total ?? '?'})` };
    return { product: { raw: it.title, title: cleanTitle(it.title), year: yearFrom(it.title), format: guessFormat(`${it.title} ${it.category || ''}`), images: (it.images || []).filter((u) => u.startsWith('https://')) } };
  } catch {
    return { error: 'blocked' };
  }
}

export async function tmdbSearch(query, year, key) {
  if (!key || !query) return [];
  try {
    const u = `${TMDB}/search/movie?api_key=${key}&query=${encodeURIComponent(query)}${year ? `&year=${year}` : ''}`;
    const r = await fetch(u);
    if (!r.ok) return [];
    return (await r.json()).results.slice(0, 8).map((m) => ({
      tmdbId: m.id,
      title: m.title,
      year: (m.release_date || '').slice(0, 4),
      poster: m.poster_path ? IMG + m.poster_path : '',
      overview: m.overview,
    }));
  } catch {
    return [];
  }
}

export async function tmdbDetails(id, key) {
  const r = await fetch(`${TMDB}/movie/${id}?api_key=${key}&append_to_response=videos,external_ids`);
  if (!r.ok) throw new Error('TMDB ' + r.status);
  const m = await r.json();
  const vids = (m.videos?.results || []).filter((v) => v.site === 'YouTube');
  const trailer = vids.find((v) => v.type === 'Trailer' && v.official) || vids.find((v) => v.type === 'Trailer') || vids[0];
  return {
    tmdbId: m.id,
    imdbId: m.external_ids?.imdb_id || m.imdb_id || '',
    title: m.title,
    year: (m.release_date || '').slice(0, 4),
    poster: m.poster_path ? IMG + m.poster_path : '',
    overview: m.overview || '',
    runtime: m.runtime || '',
    genres: (m.genres || []).map((g) => g.name),
    rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : '',
    trailerKey: trailer?.key || '',
  };
}

export async function omdbExtras(imdbId, key) {
  if (!key || !imdbId) return {};
  try {
    const j = await (await fetch(`https://www.omdbapi.com/?apikey=${key}&i=${imdbId}`)).json();
    if (j.Response === 'False') return {};
    const rt = (j.Ratings || []).find((x) => x.Source === 'Rotten Tomatoes');
    return { imdbRating: j.imdbRating !== 'N/A' ? j.imdbRating : '', rottenTomatoes: rt?.Value || '', director: j.Director !== 'N/A' ? j.Director : '', rated: j.Rated !== 'N/A' ? j.Rated : '' };
  } catch {
    return {};
  }
}

// Full details for a chosen TMDB id, merged with OMDb extras.
export async function fullDetails(tmdbId, settings) {
  const d = await tmdbDetails(tmdbId, settings.tmdbKey);
  return { ...d, ...(await omdbExtras(d.imdbId, settings.omdbKey)) };
}

// status: 'ok' (identified), 'partial' (found a title, couldn't match a movie), 'unknown', or 'blocked' / 'rate' (service problem)
export async function resolveBarcode(code, settings) {
  const res = await upcLookup(code, settings);
  if (res.error === 'blocked' || res.error === 'rate') return { status: res.error, movie: {} };
  if (res.error) return { status: 'unknown', detail: res.detail, movie: {} };
  const product = res.product;
  // Retailer titles are messy ("Sony Pictures - Bad Boys"), so try the whole title, then each part around a dash.
  const candidates = [...new Set([product.title, ...product.raw.split(/\s[-\u2013:|]\s/).map(cleanTitle)])].filter((t) => t.length > 1);
  const cover = product.images[0] || '';
  if (settings.tmdbKey) {
    for (const t of candidates) {
      let hits = await tmdbSearch(t, product.year, settings.tmdbKey);
      if (!hits.length && product.year) hits = await tmdbSearch(t, '', settings.tmdbKey);
      if (!hits.length) continue;
      try {
        const d = await fullDetails(hits[0].tmdbId, settings);
        return { status: 'ok', movie: { ...d, poster: d.poster || cover, format: product.format } };
      } catch {}
    }
  }
  return { status: 'partial', movie: { title: product.title, year: product.year, format: product.format, poster: cover } };
}

export const trailerSearchUrl = (m) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${m.title} ${m.year || ''} official trailer`)}`;
