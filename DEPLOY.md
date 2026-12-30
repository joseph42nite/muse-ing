# Deploying Muse-ing

Live site: **https://www.muse-ing.in** (`muse-ing.in` redirects there, see [One public host](#one-public-host-wwwmuse-ingin)). Admin panel: **https://admin.muse-ing.in**.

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

## One public host (www.muse-ing.in)

Search engines are told about one address, `https://www.muse-ing.in` (`lib/site.ts`): canonicals, share images, JSON-LD, `sitemap.xml` and `robots.txt` always use it, whatever `NEXT_PUBLIC_SITE_URL` says. `proxy.ts` answers page views on `muse-ing.in` with a 301 to the same page on www. It leaves alone:

- every POST, and `/api/…` (Cashfree and Meta webhooks can keep pointing at `muse-ing.in`), except Google sign-in, whose start and callback have to be on the same host;
- `/pay/…`, because Cashfree's checkout only opens on domains approved in its dashboard.

Sessions and the live room's votes are kept per host, so deploy this for the first time outside gig hours: venues and promoters signed in on `muse-ing.in` sign in once more.

`NEXT_PUBLIC_SITE_URL` can stay `https://muse-ing.in`; links in emails and QR codes then take one redirect. To change it to `https://www.muse-ing.in`, first approve `www.muse-ing.in` in Cashfree and add `https://www.muse-ing.in/api/auth/google/callback` to the Google OAuth client, then edit `muse.env` and rebuild.

`http://muse-ing.in` takes two hops (Nginx to https, then the app to www). For one, change the port 80 redirect for `muse-ing.in` in `/etc/nginx/sites-available/muse` to:

```nginx
return 301 https://www.muse-ing.in$request_uri;
```

Leave the port 443 server for `muse-ing.in` proxying to the app: a blanket redirect there would break the webhooks and payments above.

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

**Artists who already have an account.** Nothing is migrated: Google is a second way into the same account. If their account email is their Google email, the first "Continue with Google" links it. If it isn't (for example an imported `name@artists.muse-ing.in` login), they sign in once with their email and password and press **Connect Google** (a prompt at the top of the portal, and in Profile); from then on Google opens that account. If they pressed "Continue with Google" first and landed in a new empty account, connecting from their real account removes the empty one. A Google account that belongs to a login someone has used is refused, so two real accounts are never merged by accident.

## Venue portal (venue.muse-ing.in)

Works like the admin host: on a host in `VENUE_HOSTS` (default `venue.muse-ing.in,venue.localhost`), `/` is the venue portal and `/login` is a venue-only sign-in (other accounts are turned away); other public pages redirect to `/`. Venues can still sign in at `muse-ing.in/login?as=venue`. Locally, open http://venue.localhost:3000 (demo login `venue@museing.com`, the demo password).

- DNS: an `A` record `venue` → `150.241.246.95` at GoDaddy.
- Nginx: copy `/etc/nginx/sites-available/muse-admin` to `muse-venue` with `server_name venue.muse-ing.in`, link it in `sites-enabled`, `nginx -t && systemctl reload nginx`.
- SSL, once DNS resolves: `ssh root@150.241.246.95 certbot --nginx -d venue.muse-ing.in --redirect`
- Optional: set `VENUE_ORIGIN=https://venue.muse-ing.in` in `muse.env` and restart, so `muse-ing.in/venue` redirects there.

Sessions are per host, so a venue signed in on muse-ing.in signs in again on venue.muse-ing.in.

## Artist portal (artist.muse-ing.in)

Works like the venue host: on a host in `ARTIST_HOSTS` (default `artist.muse-ing.in,artist.localhost`), `/` is the artist portal, `/login` is an artist-only sign-in (other accounts are turned away) and `/auth/sign-up` is the artist sign-up. The host serves nothing else: the audience view (`/live/…`), artist pages (`/artists/…`) and the policy pages open on the main site. Locally, open http://artist.localhost:3000 (demo login `artist@museing.com`, the demo password).

Set it up in this order, so artists are never sent to a host that isn't ready:

1. DNS: an `A` record `artist` → `150.241.246.95` at GoDaddy.
2. Nginx: copy `/etc/nginx/sites-available/muse-venue` to `muse-artist` with `server_name artist.muse-ing.in`, link it in `sites-enabled`, `nginx -t && systemctl reload nginx`.
3. SSL, once DNS resolves: `ssh root@150.241.246.95 certbot --nginx -d artist.muse-ing.in --redirect`
4. Google sign-in: in the Google Cloud console, add `https://artist.muse-ing.in/api/auth/google/callback` to the OAuth client's authorised redirect URIs (keep the muse-ing.in one). A Google sign-in started on the artist host comes back to the artist host. Without this entry, "Continue with Google" fails there with a redirect_uri error.
5. Check https://artist.muse-ing.in/login signs an artist in.
6. Then set `ARTIST_ORIGIN=https://artist.muse-ing.in` in `muse.env` and restart. From then on `muse-ing.in/login`, `muse-ing.in/artist` and `muse-ing.in/auth/sign-up` redirect to the artist host. `muse-ing.in/login?as=venue` stays on the main site (promoters use `/login?as=promoter`).

Sessions are per host, so artists signed in on muse-ing.in sign in once more on artist.muse-ing.in. Links and QR codes for the audience keep pointing at muse-ing.in.

## Gig invoices and settlement

Each gig is one of two kinds (Admin → event → How the artist is paid):

- **Paid in full by the venue** (fixed fee, the default):
  1. After the gig, the artist raises an invoice to the venue from Money (amount = the gig's fee, `events.artist_fee`, plus 18% GST if the artist gave a GSTIN). The artist only ever sees what they'll receive.
  2. The venue sees it under Artist invoices with the account to pay (Admin → Settings → Account venues pay into), pays, and enters the UTR.
  3. Admin → Invoices → Received confirms the money arrived and raises our commission invoice (`HYP/<FY>/0001`) to the artist. If the venue deducted TDS, tick "The venue deducted TDS" and enter the amount and section. TDS is credited to the artist's PAN, so it comes off their payout, and the artist sees it on that invoice.
  4. Admin pays the artist and records the UTR under Pay artist. The gig's fee is marked Paid.
  - Or the venue presses **Pay online** and pays through Cashfree (UPI, netbanking or card). When Cashfree reports it paid, the invoice is marked received with no UTR to type, and our commission invoice is raised. Admin → Venues → edit → "Online payment fee (%)" adds our fee on top for that venue (GST included; empty = none). Bank transfer never carries the fee. Admin → Invoices shows "Paid online" with the fee.
- **Ticketed:** the artist gets the gig's paid ticket sales, less commission. After the gig they press "Ask for payout". There's no venue invoice: it goes straight to step 4.

Commission is taken from the gig's own setting first, then the artist's (Admin → Artists → edit → Commission), then the default in Settings (20%). GST on the commission works the same way. "Auto" adds 18% only once our GSTIN is set. The rate is fixed when the invoice is raised.

Tips carry their own fee (5% by default, GST included). Dedications and tickets keep the platform fee. Follow taps on the live page are counted for the artist; these are taps, not confirmed Instagram follows. Venues see upvotes, requests, dedication counts and follows per gig, never tips.

## Artist verification (KYC) and Cashfree

After their payout details, artists see "Get verified": legal name, paid as (individual, band or company), PAN, mobile, address, GSTIN if registered, tax residency, and the agreement that lets us invoice and collect for them. They can skip it for now, but they can't raise invoices until it's approved. PAN is encrypted like the bank details.

Admin → Artists → the Verified column (To review / Verified / Sent back) opens the details in full. Approve, or Send back with a note the artist sees. Changing bank or KYC details after approval sends the artist back to To review.

With Cashfree keys set, approval also registers the artist as a Cashfree Easy Split vendor (`muse_<artist id>`, with their bank account and PAN). Nobody has to open Cashfree's dashboard: the verification panel has a **Cashfree registration** section that shows where it has got to and why it is stuck.

- Registration is not instant. Cashfree checks the bank account (seconds), then finishes the setup (about 10 minutes in sandbox, longer live). The panel updates by itself while it is open; **Check status** asks Cashfree on the spot.
- If the name on the bank account doesn't match, or the PAN is wrong, the panel shows Cashfree's own reason (for example "name at bank is - JOHN DOE") and the Verified badge in the artists list turns red. Send it back, the artist corrects it, and approving again sends the corrected details to Cashfree.
- **Register again** resends after a refusal. Cashfree won't take changes while it is still setting a vendor up; the panel says to try again in a few minutes.
- Cashfree takes a bank account or a UPI ID, not both: we send the bank account, and the UPI ID only when there is no bank account. Every artist is filed under Cashfree's "Social Media and Entertainment" category.
- Easy Split must be enabled on the Cashfree account first (sandbox and live are separate). Payments don't use the vendors yet: splitting tips and tickets at checkout is the next step.

## Ticket emails and the door scanner

Buyers must give an email when they book. Once Cashfree says a booking is paid (webhook, or the thanks page's
check), they get an email with their tickets, a QR code and its 10-letter code. The QR opens
`https://muse-ing.in/t/<code>`, a page showing the same ticket. The thanks page shows the QR too.

At the door, Venue → Gigs → the gig's guest list → **Scan tickets** opens the phone's back camera. A scan checks the
guest in (green: let in, with what they bought), or says why not (amber: already checked in, and when; red: another
gig, not paid, another venue). "Type a code instead" works when the camera can't read it. Admin → Events' guest list
has the same button. The camera needs HTTPS, so use it on venue.muse-ing.in or muse-ing.in, not the bare IP.

Email goes over SMTP. Add to `/srv/muse/muse.env`, then `systemctl restart muse` (no rebuild):

```
SMTP_HOST=smtp.gmail.com          # or smtp.zoho.in, smtpout.secureserver.net, smtp.resend.com
SMTP_PORT=587                     # 465 for TLS from the start
SMTP_USER=tickets@muse-ing.in
SMTP_PASS=<app password>
MAIL_FROM="Muse-ing <tickets@muse-ing.in>"
```

For Gmail or Google Workspace, SMTP_PASS is an app password (Google Account → Security → App passwords), not the
account password. Without these settings bookings still work but no email goes: the booking records why
(`audience_bookings.confirmation_error`).

Every 5 minutes the live server (`lib/server/ticket-sweep.ts`) sends again what failed, up to 6 tries over about 10
hours, and asks Cashfree about unpaid bookings in case its webhook never arrived. Whatever still doesn't work is listed on
Admin → Overview under **Bookings that need you**, with a Try again button. The panel is hidden when there is nothing in it.

Changing a gig's date, time, place or artist in the admin panel asks first whether to email the guests who have paid.
Dates changed by `scripts/import-hyphening.mjs` don't: tell those guests yourself.

## Thank-you email for enquiries

Someone who sends the booking form (`/booking` or an artist's page) and gives an email gets a thank-you, over the same
SMTP settings. A failed one is tried again for a day; the reason is in `booking_enquiries.thanks_error`. One address gets
at most 3 a day. Leads from Meta's ad forms, and ones added by hand, don't get it.

## Meta tracking for ticket sales

Paid gigs' pages (`/events/<id>`, `/book/<id>`) ask the buyer whether Meta may be told about their visit. After
**Allow**, the browser sends PageView, ViewContent, AddToCart and InitiateCheckout to the "Muse-ing Tickets" Pixel.
Purchase is sent by the server only, once Cashfree confirms the payment, with everything the buyer paid (the
payment fee included). New paid gigs are covered automatically; free gigs, free-coupon orders and tickets paid for at the door send nothing.

The server needs a token. In Meta Events Manager open **Muse-ing Tickets → Settings → Conversions API → Set up
manually → Generate access token**, add it to `/srv/muse/muse.env` as `META_TICKETS_CAPI_TOKEN=<token>`, then
`systemctl restart muse` (no rebuild). Never put it in the code or in chat. Until it's there, sales wait up to 24
hours and are then dropped.

A sale Meta didn't take is tried again for 24 hours. To see any stuck ones (codes only, no buyer details):

```bash
ssh root@150.241.246.95 'journalctl -u muse --since "-1 day" --no-pager | grep "Meta purchase"'
```

## End-to-end tests

`npm run test:e2e` clicks through the whole flow above (audience → artist verification and admin approval → invoice → venue on venue.localhost → admin on admin.localhost, with a TDS deduction) in Chromium. It starts its own dev server on port 3100 with a fresh demo database in `e2e/.tmp` and builds into `.next-e2e`, so it can run beside your dev server. Add `--headed` to watch or `--ui` to step through. The first run after `npm i` needs `npx playwright install chromium`.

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
- Cashfree payment webhooks (Payment Gateway → Developers → Webhooks) should point at `https://muse-ing.in/api/cashfree/webhook`. Payments are Cashfree orders, opened at `/pay/<order id>`; the live account doesn't have Payment Links.
