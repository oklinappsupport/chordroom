# Cloudflare deploy

**First deployed 2026-12-06** with `npx wrangler deploy` (Worker name `chordroom`; the address is `chordroom.<your-subdomain>.workers.dev`). Checked live: security headers, room creation, leader login by message, wrong-origin refusal, size limits, close, and the piano samples under the Content-Security-Policy. Redeploy with `npm run deploy`.

Still open below: `git init`, an iPad/phone check on the live address, a custom domain, usage notifications.

Prepared in the repo (done): input validation and a size budget in `src/shared/room.ts`; origin, content-type and size checks, socket cap, message limits and the leader-key `auth` message in `src/worker/index.ts`; security headers in `public/_headers`; `.gitignore`; tests (`npm test`).

## You do these yourself
1. `git init` and commit (the folder is not a git repository yet). Make sure `.wrangler/` and `node_modules/` stay ignored.
2. `npx wrangler login` with the Cloudflare account you want to use.
3. Pick the Worker name (`name` in `wrangler.jsonc`, now `chordroom`). The address will be `chordroom.<your-subdomain>.workers.dev`.
4. `npm run deploy`. The first deploy applies migration `v1` (SQLite-backed `Room`). **Never rename or edit tag `v1` afterwards**; add a new tag for later class changes.
5. Open the live URL on an iPad and a phone: create a session, open the musician link on a second device, check live sync, play, print.
6. Check the Content-Security-Policy in the browser console on Safari/iPad. If WebSockets are blocked, change `connect-src 'self'` in `public/_headers` to also list `wss://<your-host>`.
7. Optional: custom domain (Workers → your Worker → Settings → Domains & Routes), then add HSTS in `public/_headers` once it works.
8. Optional: connect GitHub (Workers Builds): build `npm run build`, deploy `npx wrangler deploy`.
9. In the dashboard, set usage notifications and review the Workers Logs retention.

## Free plan limits to know
- About 100,000 Worker requests and 100,000 Durable Object requests per day for the whole account (incoming WebSocket messages count 1 in 20). A busy week of services is far below that, but one abusive person could still use it up. Cloudflare's Rate Limiting binding or a WAF rule on `POST /api/rooms` is the next step if that ever happens.
- 10 ms CPU per request; the room is capped at about 700,000 characters so one save stays well within that and under the 2 MB value limit.

## Known follow-ups (not blockers)
- Leader ops replace a whole song (`updateSong`): two leaders editing the same song can overwrite each other. Add a per-song revision if co-leading is common.
- Add a Workers Rate Limiting binding (`ratelimits`) once you have a Cloudflare account to name the namespace.

## Admin overview (optional)

See how many sessions are live and when each will be deleted:

```bash
npx wrangler secret put ADMIN_TOKEN   # choose a long random token
```

Then open `/#/admin` on your site and paste the token. Without the secret the endpoint (`GET /api/admin/rooms`) answers 404, so a default deployment has no admin surface. It lists short ids, names, song counts, last activity and deletion time; never full room ids, keys or passcodes. Each row has a **Delete** button that closes that session for everyone (needs the token).
Sessions are recorded when they are created and then at most every 10 minutes while active, so sessions that existed before the registry was deployed appear after their next activity.
