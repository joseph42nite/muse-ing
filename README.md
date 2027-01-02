# Muse-ing

Live gigs where the room shapes the setlist: audiences upvote songs, send requests and paid
dedications, and tip the artist over UPI; artists run the set, the karaoke screen and synced lyrics
from one console; promoters sell tickets through Cashfree; venues check guests in at the door.

Originally scaffolded on [v0.app](https://v0.app/chat/projects/ShjQgMgtfrt).

## Getting started

Requires Node.js 22.13+ (the app uses the built-in `node:sqlite`).

```sh
npm install
cp .env.example .env.local   # fill in Cashfree / YouTube keys as needed
npm run dev
```

The SQLite database is created automatically at `data/muse.db` (override with `DATABASE_PATH`).

In development the database is seeded with demo artists, gigs and requests (demo artist:
`artist@museing.com` / `artist123`). A production build doesn't seed unless you set `SEED_DEMO_DATA=true`.

Create an admin account once the app has started at least once:

```sh
node scripts/create-admin.mjs "Your Name" you@example.com 'a-strong-password'
```

## Scripts

| Command             | What it does                    |
| ------------------- | ------------------------------- |
| `npm run dev`       | Dev server                      |
| `npm run build`     | Production build (type-checked) |
| `npm start`         | Serve the production build      |
| `npm run lint`      | ESLint                          |
| `npm run typecheck` | `tsc --noEmit`                  |
| `npm test`          | Jest                            |

## Payments

**Tickets (Cashfree).** Each booking is a Cashfree order, paid on Cashfree's hosted checkout: the buyer
goes to `/pay/<order id>`, which opens it. (Payment Links needs Cashfree to switch it on for the account,
so the app uses orders.) In the Cashfree dashboard (Payment Gateway → Developers → Webhooks), send payment
webhooks to `<SITE_URL>/api/cashfree/webhook`. The post-payment page also checks the order directly, so
bookings settle even if a webhook is late.

**Tips and dedications (Cashfree).** Tips and ₹50 dedications also go through Cashfree orders,
on the same webhook. Each payment is a row in `gateway_payments` until Cashfree reports it
paid; it then becomes a paid `artist_transactions` row, and a dedication jumps the queue straight
away. The live page also asks Cashfree directly when the audience returns from checkout, so a late
webhook doesn't hold anything up.

Muse-ing collects the money and pays each artist their share. The platform fee is set in
**Admin → Settings** (10% to start) and applies to ticket sales, tips and dedications alike: the
buyer pays the listed price and the fee comes out of the promoter's or artist's share. Each booking
and payment keeps the rate it started with. The artist sees what they keep in the console's Money
tab, and the admin Artists page shows what's still to be paid out, with a **Mark paid** action once
you've transferred it. Without Cashfree keys, a development server replaces the tip and dedication
checkout with a local link that marks the payment paid, so the flow can be tried end to end.

**Booking jobs.** A converted enquiry becomes a job (Admin → Enquiries → **Make invoices**): a job number, two
50% invoices from the artist to the client, a private gig, and the artist's travel days on the calendar. Each
invoice downloads as a PDF with the terms and cancellation policy from Admin → Settings. The client pays us; a full
admin marks each half received (until then it's on Admin → Today from 3 days before it's due), and then pays the artist less our commission (20% unless set in Settings, on the
artist, or on the job). Enquiries-only logins make and download invoices but never get the commission or the
artist's share from the server; they can also email an invoice to the client with its PDF (**Send**, `lib/server/job-mail.ts`), with a link to pay it through Cashfree (`lib/server/job-payments.ts`); the artist sees all of it under Money. Cancelling a job voids what's unpaid and
leaves money received to be refunded or paid out. The code is in `lib/server/jobs.ts` and `lib/server/job-pdf.ts`.

**Artist calendars.** Admin → Events → Artist calendars (Calendar for an Enquiries-only login) shows gigs, travel and
days off for one artist or all of them. Travel is set with the job, artists block their own days in Shows, and the
team can block days for anyone. Booking over them asks for confirmation (`lib/server/artist-calendar.ts`).

**Coupons.** Admin → Coupons makes discount codes for an artist (their gigs) or a promoter (any
gig; sales count for them), with code ideas built from the name. Each code takes a percentage off
and covers a set number of tickets; a booking needing more than are left gets no discount. Seats
count when paid and are held for 30 minutes during checkout. A 100% code confirms the booking free.

**Refunds and deleting a gig.** Admin → Refunds sends a refund through Cashfree and puts the ticket back
on sale; if Cashfree refuses, it stays approved to try again. Money taken by hand has to be given back
by hand, then marked refunded. Admin → Events → Delete removes a gig: one with paid tickets refunds
everyone in full, including the payment fee, emails them, and keeps the bookings and refunds on record.
A gig that sold tickets can't be deleted once it has started. The code is in `lib/server/refunds.ts`.

**Door list.** The venue portal (Guests tab on each gig) and Admin → Events → Guests list every
booking with name and phone, with **Paid** (for anyone who pays at the door) and **Arrived**
switches. **Add guest** puts a walk-in on the list at the gig's own prices. **Show QR** opens a
Cashfree checkout on the guest's phone and marks them paid by itself; **Paid** records money taken
by cash, UPI or bank transfer, with who received it (the venue or Hyphening) and a reference.

Older direct-UPI payments still waiting for an artist to confirm can be marked **Received** or
**Not received** in the console as before.

## Deployment

Data lives in a local SQLite file, so deploy to a server with a persistent disk (not serverless).
