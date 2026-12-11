// Cloudflare Worker: forwards barcode lookups to UPCitemdb and adds the CORS header browsers need.
// Only allows requests coming from your MovieBox site. Edit ALLOWED_ORIGIN if you host elsewhere.
const ALLOWED_ORIGIN = 'https://bluerain5599.github.io';

export default {
  async fetch(req) {
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const origin = req.headers.get('Origin');
    if (origin && origin !== ALLOWED_ORIGIN) return new Response('Forbidden', { status: 403 });
    const upc = new URL(req.url).searchParams.get('upc') || '';
    if (!/^\d{6,14}$/.test(upc)) {
      return new Response(JSON.stringify({ error: 'bad upc' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const r = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${upc}`, { headers: { Accept: 'application/json' } });
    return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  },
};
