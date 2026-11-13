# Deploying Muse-ing

Live site: **https://muse-ing.in** (also `www.muse-ing.in`). Admin panel: **https://admin.muse-ing.in**.

## Push an update

From the project folder on a machine whose SSH key is on the server:

```bash
scripts/deploy.sh
```

This runs typecheck and lint, copies the working copy to the server, installs dependencies, builds, restarts the app and checks that `/`, `/login` and the admin guard respond. Pass `--skip-checks` to skip typecheck/lint. It deploys **what is in your folder**, committed or not, so run `npm test` first for anything risky.

Never copied: `node_modules`, `.next`, `data/`, `*.db`, `.env*`, `.git`. The live database and secrets stay on the server.

## Server

| | |
|---|---|
| Host | Utho Cloud VPS, Bangalore, `root@150.241.246.95` (SSH key only) |
| OS | Ubuntu 24.04, Node 24 (NodeSource apt repo) |
| App code | `/srv/muse/app`, owned by the `muse` system user |
| Database | `/srv/muse/data/muse.db` (SQLite, WAL) |
| Secrets / env | `/srv/muse/muse.env` (root:muse, 640) |
| Server-side build script | `/srv/muse/deploy.sh` (`npm ci --include=dev`, `npm run build`, restart) |
| Last build log | `/srv/muse/last-deploy.log` |
| Service | systemd `muse`, `next start` on `127.0.0.1:3000` |
| Proxy / SSL | Nginx site `/etc/nginx/sites-available/muse`; Let's Encrypt via Certbot, auto-renews (`certbot.timer`) |
| Firewall | ufw: SSH, HTTP, HTTPS only |
| Backups | `/etc/cron.d/muse-backup`: nightly 03:30 to `/srv/muse/backups/muse-YYYY-MM-DD.db`, kept 14 days |

## Environment

`/srv/muse/muse.env` holds `NODE_ENV=production`, `DATABASE_PATH`, `NEXT_PUBLIC_SITE_URL=https://muse-ing.in`, and the Cashfree (`CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV`) and `YOUTUBE_API_KEY` secrets. Edit it on the server, never commit it. `NEXT_PUBLIC_*` values are baked in at build time, so after changing env run:

```bash
ssh root@150.241.246.95 /srv/muse/deploy.sh
```

Demo data is off in production (`SEED_DEMO_DATA` unset), so there are no demo logins.

## Common tasks

Create an admin (prompts; password not saved in shell history):

```bash
ssh -t root@150.241.246.95 'read -p "Name: " n; read -p "Email: " e; read -s -p "Password: " p; echo; cd /srv/muse/app && sudo -u muse DATABASE_PATH=/srv/muse/data/muse.db node scripts/create-admin.mjs "$n" "$e" "$p"'
```

Logs, status, restart:

```bash
ssh root@150.241.246.95 journalctl -u muse -n 100 --no-pager
```
```bash
ssh root@150.241.246.95 systemctl restart muse
```

Download a database backup:

```bash
scp root@150.241.246.95:/srv/muse/backups/muse-$(date +%F).db .
```

Roll back: there is no release history on the server. Check out (or restore) the previous code locally and run `scripts/deploy.sh` again. The database is not touched by a deploy; schema changes in `lib/server/db.ts` only add tables/columns.

## Admin panel (admin.muse-ing.in)

The same app serves the admin panel on its own host. `proxy.ts` maps `/` to `/admin` and `/login` to the admin sign-in (`/admin-login`) when the host is in `ADMIN_HOSTS` (default `admin.muse-ing.in,admin.localhost`); other public pages redirect to `/`. Locally, open http://admin.localhost:3000.

- DNS: an `A` record `admin` → `150.241.246.95` at GoDaddy (the domain's nameservers are `domaincontrol.com`).
- Nginx: `/etc/nginx/sites-available/muse-admin` (linked in `sites-enabled`), proxying to the same app.
- SSL, once DNS resolves: `ssh root@150.241.246.95 certbot --nginx -d admin.muse-ing.in --redirect`
- Optional: set `ADMIN_ORIGIN=https://admin.muse-ing.in` in `muse.env` and restart, so `muse-ing.in/admin` redirects there.

Sessions are per host, so admins sign in on the admin host separately. Create admin logins with the command under Common tasks.

## Google sign-in (artists)

The artist Login and Sign up pages show "Continue with Google" once `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are in `muse.env` (no rebuild needed, just `systemctl restart muse`).

1. Google Cloud console → APIs & Services → OAuth consent screen: app name Muse-ing, support email, authorised domain `muse-ing.in`, scopes `openid`, `email`, `profile`. Publish it (In production) so anyone can sign in.
2. Credentials → Create credentials → OAuth client ID → Web application. Authorised redirect URI: `https://muse-ing.in/api/auth/google/callback` (add `http://localhost:3000/api/auth/google/callback` for local testing, with `GOOGLE_REDIRECT_URI` set to it in `.env.local`).
3. Put the client ID and secret in `muse.env` and restart.

Google only signs in artists: a new email becomes an artist account, an artist with the same email gets Google linked to it, and admin, venue and promoter emails are refused (they use their password).

## Venue portal (venue.muse-ing.in)

Works like the admin host: on a host in `VENUE_HOSTS` (default `venue.muse-ing.in,venue.localhost`), `/` is the venue portal and `/login` is a venue-only sign-in (other accounts are turned away); other public pages redirect to `/`. Venues can still sign in at `muse-ing.in/login?as=venue`. Locally, open http://venue.localhost:3000 (demo login `venue@museing.com`, the demo password).

- DNS: an `A` record `venue` → `150.241.246.95` at GoDaddy.
- Nginx: copy `/etc/nginx/sites-available/muse-admin` to `muse-venue` with `server_name venue.muse-ing.in`, link it in `sites-enabled`, `nginx -t && systemctl reload nginx`.
- SSL, once DNS resolves: `ssh root@150.241.246.95 certbot --nginx -d venue.muse-ing.in --redirect`
- Optional: set `VENUE_ORIGIN=https://venue.muse-ing.in` in `muse.env` and restart, so `muse-ing.in/venue` redirects there.

Sessions are per host, so a venue signed in on muse-ing.in signs in again on venue.muse-ing.in.

## Gig invoices and settlement

1. After the gig, the artist raises an invoice to the venue from Money (amount = the gig's fee, `events.artist_fee`). The artist only ever sees what they'll receive.
2. The venue sees it under Artist invoices with the account to pay (Admin → Settings → Account venues pay into), pays, and enters the UTR.
3. Admin → Invoices → Received: confirms the money arrived and raises our commission invoice (`HYP/<FY>/0001`) to the artist.
4. Admin pays the artist the fee less commission (20% by default, GST on top once a GSTIN is set) and records the UTR → Pay artist. The gig's fee is marked Paid.

Tips carry their own fee (5% by default, GST included); dedications and tickets keep the platform fee. Follow taps on the live page are counted for the artist (taps, not confirmed Instagram follows). Venues see upvotes, requests, dedication counts and follows per gig, never tips.

## End-to-end tests

`npm run test:e2e` clicks through the whole flow above (audience → artist → venue on venue.localhost → admin on admin.localhost) in Chromium. It starts its own dev server on port 3100 with a fresh demo database in `e2e/.tmp` and builds into `.next-e2e`, so it can run beside your dev server. Add `--headed` to watch or `--ui` to step through. The first run after `npm i` needs `npx playwright install chromium`.

Subscriptions: Admin → Venues sets each venue's price per month, quarter or year (before GST; 0 = free) and the paid-until day. Venues pay in advance from Billing through Cashfree. After the paid time runs out there are 7 days of warnings, then the portal locks to Billing and tonight's door list. GST (18%) is added only once Muse-ing's GSTIN is set in Admin → Settings.

## Artist payout details

After signing in, every artist has to add their UPI ID and bank account (name on the account, account number, IFSC) before the portal opens. Admin → Artists shows each artist's as On file, Incomplete or Missing.

The UPI ID and account number are encrypted in the database with `PAYOUT_ENCRYPTION_KEY`, and artists only ever see them masked. **Set the key before deploying this:**

1. On the server, generate a key: `openssl rand -base64 32`.
2. Add `PAYOUT_ENCRYPTION_KEY=<key>` to `/srv/muse/muse.env`, then `systemctl restart muse`. On start the app encrypts any details still stored in plain text (older rows and the Hyphening import).
3. Save the key in your password manager too, not next to the database. Losing or changing it means the stored details can't be read and artists would have to enter them again.

Until the key is set, the payout step stays off (artists aren't locked out) and saving payout details is refused rather than stored in plain text. Adding the key switches the step on.

## Gotchas

- `npm ci` must use `--include=dev`: with `NODE_ENV=production` it otherwise skips TypeScript and PostCSS, and the build fails with "Can't resolve '@/components/…'".
- The bare IP returns 404; Nginx only answers for the domain names.
- Cashfree webhooks should point at `https://muse-ing.in/api/cashfree/webhook`.
