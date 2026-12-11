# MovieBox

A personal DVD / Blu-ray / 4K collection tracker, built as a PWA so it runs on iPhone (Add to Home Screen) and any desktop browser.

## Features
- Bulk barcode scanning (camera, typed, or USB scanner) with automatic lookup
- Lookup chain: UPCitemdb (barcode to title), TMDB (details, trailer), OMDb (optional IMDb / Rotten Tomatoes)
- Trailers played in-app from TMDB's YouTube links
- Lending tracker with overdue reminders (in-app bell, plus push once enabled)
- JSON / CSV backup and import

## Run it
Serve this folder over HTTPS (the camera requires it), for example with GitHub Pages, Cloudflare Pages or Netlify. For local testing: `python3 -m http.server 8000` and open http://localhost:8000.

Then open Settings and paste a free TMDB API key (https://www.themoviedb.org/settings/api).
On iPhone: open in Safari, Share, Add to Home Screen (needed for push notifications).

## Status / next steps
- Data is stored on-device (localStorage). `store.js` is the only data layer, so sync can be added there.
- Planned: Supabase backend for phone + desktop sync, server-side lookups (avoids CORS, hides API keys), and real background push reminders.

This product uses the TMDB API but is not endorsed or certified by TMDB.
