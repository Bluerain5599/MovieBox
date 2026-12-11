// Cloudflare Worker: forwards barcode lookups to UPCitemdb and adds the CORS header browsers need.
// Only allows requests coming from your MovieBox site(s). Edit ALLOWED_ORIGINS if you host elsewhere.
const ALLOWED_ORIGINS = ['https://bluerain5599.github.io', 'https://moviebox.jgagne55.workers.dev'];

export default {
  async fetch(req) {
    const origin = req.headers.get('Origin');
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    const upc = new URL(req.url).searchParams.get('upc') || '';
    if (!/^\d{6,14}$/.test(upc)) {
      return new Response(JSON.stringify({ error: 'bad upc' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const r = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${upc}`, { headers: { Accept: 'application/json' } });
    return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  },
};
