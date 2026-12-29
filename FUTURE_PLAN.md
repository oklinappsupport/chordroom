# Future Plan — Optional Private / Self-Hosted Storage & Deployment

## Goal
Keep the public ChordRoom app lightweight, free, and zero-account (ephemeral sessions that auto-expire after inactivity), while giving any church, worship team, or organization a clear blueprint to run their own **separate private / self-hosted deployment** with persistent database storage.

## Design Principles for a Private Deployment
1. **Separate deployment & credentials:** Use a dedicated Cloudflare account/Worker (or self-hosted server), separate DB bindings/keys, and never mix private long-term libraries into the public ephemeral app.
2. **Access control:** Gate the private site behind authentication or a site-level passcode so private song libraries are not exposed publicly.
3. **Portable backups:** Keep `.pro` (ChordPro) / JSON export support so you are never locked into any single database vendor.
4. **Copyright compliance:** If storing copyrighted worship charts long-term, restrict access strictly to authorized team members and follow your organization's licensing (e.g. CCLI / SongSelect).

## Possible Storage Options (when ready)
- **Cloudflare D1 (SQLite):** Easiest fit alongside the existing Worker + Durable Objects architecture. Individual `.pro` charts are small (typically 1–10 KB each), so D1 can comfortably hold an entire private song library, setlist history, and synced notes/annotations while still supporting full `.pro` archive exports.
- **Self-hosted SQLite / Postgres:** For running ChordRoom locally on a home server, NAS, or church computer.
- **Keep live sync ephemeral:** Continue using Durable Objects WebSockets for real-time collaboration and live presence, and persist canonical songs/setlists/history to the DB on save or close.

## Access Gating Options
- **Cloudflare Access (Zero Trust):** Email allowlist or one-time PIN in front of the Worker before the app even loads (Cloudflare's free tier covers small teams cleanly).
- **Site-level passcode:** A shared team passcode checked at the Worker before serving private API routes or the `.pro` library.

## Using a Custom Subdomain (e.g. `chords.yourchurch.org`)
Any organization with an existing website (Wix, Squarespace, WordPress, etc.) can host a private ChordRoom instance on a subdomain without touching their main website:
- **Option A — Move DNS to Cloudflare (simplest):** Point the domain's nameservers to Cloudflare (free), keep the existing `www` / root records pointing to the current website host, and attach `chords.yourchurch.org` directly to the ChordRoom Worker with automatic HTTPS, D1, and Cloudflare Access.
- **Option B — Keep existing DNS provider:** Delegate only the subdomain (`NS` records for `chords.yourchurch.org` pointing to Cloudflare) or route via a CNAME/proxy setup so the main website's DNS stays untouched.

## Candidate Private-Mode Features
- Persistent song library with tags, default keys, BPM, and capo notes
- Saved setlist archive (Sunday / event history, clone previous setlist)
- Cross-device sync for personal notes (`My note`) and freehand ink annotations (`Draw`)
- One-click export / backup of the entire library as `.pro` files
- Optional team sign-in or site-level passcode scoped strictly to the private deployment

## Non-Goals (Public App)
- No mandatory accounts on the public ChordRoom site
- Keep the public app simple, free, and auto-expiring (7-day inactivity TTL)
