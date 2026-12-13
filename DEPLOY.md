# Deploying ChordRoom to Cloudflare

ChordRoom is one Cloudflare Worker with static assets and SQLite-backed Durable Objects. The free plan works.

> Use **Workers**, not Pages: Pages can't define Durable Objects.

## First deploy

1. Install dependencies and check the tests: `npm install`, then `npm test`.
2. Sign in with the Cloudflare account you want to use: `npx wrangler login`.
3. Pick the Worker name (`name` in `wrangler.jsonc`). The address will be `<name>.<your-subdomain>.workers.dev`.
4. Deploy: `npm run deploy`.
5. Open the address on a second device too: create a session, join it, and check that edits sync, Play makes sound and Save as PDF looks right.

Redeploy any time with `npm run deploy`. For automatic deploys from GitHub: Cloudflare dashboard → Workers & Pages → Create → Import a repository, build command `npm run build`, deploy command `npx wrangler deploy`.

**After an update:** people with the page open should reload it. A second reload lets the device save the new version for use with no signal.

**Migrations:** never rename or edit an existing migration tag in `wrangler.jsonc`; add a new tag for later class changes.

## Settings

- **How long sessions last:** `ROOM_TTL_HOURS` in `wrangler.jsonc` (default 168, that is 7 days without activity). Redeploy after changing it. A session that is already idle keeps its old deletion time until someone uses it again.

## Optional

- **Custom domain:** Workers → your Worker → Settings → Domains & Routes. Once it works, you can add HSTS in `public/_headers`.
- **Content-Security-Policy:** if a browser blocks the live connection, add `wss://<your-host>` to `connect-src` in `public/_headers`.
- **Usage notifications:** set them in the dashboard, and review log retention.

## Admin page

See how many sessions are live and when each will be deleted:

```bash
npx wrangler secret put ADMIN_TOKEN   # choose a long random token
```

Then open `/#/admin` on your site and paste the token. Without the secret the endpoint answers 404, so a default deployment has no admin page. It lists short ids, names, song counts, last activity and deletion time, never full session ids, keys or passcodes. Each row has a **Delete** button. Never commit the token to the repository.

## Free plan limits

- About 100,000 Worker requests and 100,000 Durable Object requests per day for the whole account (incoming WebSocket messages count 1 in 20). A team is far below that, but one abusive visitor could use it up. A Rate Limiting binding or WAF rule on `POST /api/rooms` is the fix if that happens.
- 10 ms CPU per request. A session is capped at about 700,000 characters to stay within it.

## Known limitation

An edit replaces the whole song, so two people editing the same song at the same moment can overwrite each other.
