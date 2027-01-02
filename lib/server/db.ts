import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import fs from "node:fs"
import path from "node:path"
import { hashPassword } from "./password"
import { SEALED_COLUMNS, isSealed, seal, vaultReady } from "./vault"

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('promoter','venue','admin','artist')),
  promoter_code TEXT UNIQUE,
  instagram_handle TEXT,
  avatar_url TEXT,
  bio TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  date TEXT NOT NULL,
  event_date_only TEXT,
  location_name TEXT,
  location_slug TEXT,
  artist_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  venue_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES users(id) ON DELETE CASCADE,
  ticket_price REAL NOT NULL DEFAULT 0,
  active_karaoke_Floor_video_id TEXT,
  active_song_request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS events_loc_date_idx ON events (location_slug, event_date_only);

CREATE TABLE IF NOT EXISTS song_batches (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  requester_name TEXT NOT NULL,
  requester_phone TEXT,
  voter_token TEXT,
  wants_dedication INTEGER NOT NULL DEFAULT 0,
  dedicated_to TEXT,
  dedication_message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS song_batches_event_idx ON song_batches (event_id);

CREATE TABLE IF NOT EXISTS song_requests (
  id TEXT PRIMARY KEY,
  batch_id TEXT REFERENCES song_batches(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL DEFAULT 'audience_request'
    CHECK (source_type IN ('artist_playlist', 'audience_request')),
  choice_index INTEGER NOT NULL DEFAULT 1,
  song_title TEXT NOT NULL,
  original_artist TEXT,
  youtube_url TEXT,
  youtube_video_id TEXT,
  youtube_title TEXT,
  karaoke_candidates_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending_artist'
    CHECK (status IN ('pending_artist', 'confirmed', 'playing', 'played', 'declined')),
  upvotes INTEGER NOT NULL DEFAULT 0,
  wants_dedication INTEGER NOT NULL DEFAULT 0,
  dedicated_to TEXT,
  dedication_message TEXT,
  dedication_payment_status TEXT NOT NULL DEFAULT 'none'
    CHECK (dedication_payment_status IN ('none', 'awaiting_payment', 'pending_gateway', 'paid')),
  dedication_amount REAL NOT NULL DEFAULT 50,
  payment_link_id TEXT,
  payment_link_url TEXT,
  requester_name TEXT NOT NULL DEFAULT 'Artist Playlist',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS song_requests_event_idx ON song_requests (event_id, status);
CREATE INDEX IF NOT EXISTS song_requests_batch_idx ON song_requests (batch_id);
CREATE INDEX IF NOT EXISTS song_requests_link_idx ON song_requests (payment_link_id);

-- An artist's own song lists ("Retro Hindi", "English pop"), each song with its karaoke video.
-- Loading one into a show copies its songs onto that show's setlist (lib/server/playlists.ts).
CREATE TABLE IF NOT EXISTS artist_playlists (
  id TEXT PRIMARY KEY,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS artist_playlists_artist_idx ON artist_playlists (artist_id);
CREATE TABLE IF NOT EXISTS artist_playlist_songs (
  id TEXT PRIMARY KEY,
  playlist_id TEXT NOT NULL REFERENCES artist_playlists(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  song_title TEXT NOT NULL,
  original_artist TEXT,
  youtube_video_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS artist_playlist_songs_list_idx ON artist_playlist_songs (playlist_id, position);

-- Site traffic, as counts only: views of each public page per day (IST), and under path '*' the
-- number of browsers that opened the site that day. No visitor is identified (lib/server/traffic.ts).
CREATE TABLE IF NOT EXISTS page_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);

-- Ticket checkouts and the furthest step each reached: 1 opened, 2 filling in, 3 pressed Pay, 4 at Cashfree
-- (lib/server/checkout-funnel.ts). Which fields were used, never what was typed.
CREATE TABLE IF NOT EXISTS checkout_attempts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  step INTEGER NOT NULL,
  fields TEXT NOT NULL DEFAULT '',
  error TEXT,
  device TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checkout_attempts_created_idx ON checkout_attempts (created_at);
CREATE INDEX IF NOT EXISTS checkout_attempts_event_idx ON checkout_attempts (event_id, created_at);

CREATE TABLE IF NOT EXISTS song_upvotes (
  request_id TEXT NOT NULL REFERENCES song_requests(id) ON DELETE CASCADE,
  voter_token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (request_id, voter_token)
);

CREATE TABLE IF NOT EXISTS audience_bookings (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  promoter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  num_people INTEGER NOT NULL CHECK (num_people > 0),
  total_amount REAL NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','paid','failed','cancelled','refunded')),
  payment_link_id TEXT,
  payment_link_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS bookings_event_idx ON audience_bookings (event_id, payment_status);
CREATE INDEX IF NOT EXISTS bookings_link_idx ON audience_bookings (payment_link_id);

-- Online ticket sales to report to Meta, for buyers who allowed it (lib/server/ticket-ads.ts). The browser
-- details (ip to fbc) are cleared once sent; a row never sent is deleted after three days.
CREATE TABLE IF NOT EXISTS meta_purchases (
  booking_id TEXT PRIMARY KEY REFERENCES audience_bookings(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL UNIQUE,
  gig_id TEXT NOT NULL,
  gig_name TEXT NOT NULL,
  value REAL NOT NULL,
  num_items INTEGER NOT NULL,
  ip TEXT,
  user_agent TEXT,
  fbp TEXT,
  fbc TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  sent_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at TEXT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS venue_checkins (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  audience_phone TEXT NOT NULL,
  checkin_time TEXT NOT NULL,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS checkins_event_idx ON venue_checkins (event_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT REFERENCES audience_bookings(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS karaoke_cache (
  normalized_key TEXT PRIMARY KEY,
  song_title TEXT NOT NULL,
  original_artist TEXT,
  primary_video_id TEXT NOT NULL,
  primary_title TEXT,
  candidates_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS refund_requests (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES audience_bookings(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','refunded')),
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS artist_transactions (
  id TEXT PRIMARY KEY,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  request_id TEXT REFERENCES song_requests(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'dedication' CHECK (type IN ('dedication', 'tip')),
  payer_name TEXT NOT NULL,
  payer_phone TEXT,
  amount REAL NOT NULL,
  song_title TEXT,
  note TEXT,
  upi_order_id TEXT,
  upi_utr TEXT,
  provider TEXT NOT NULL DEFAULT 'upipay',
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS artist_tx_artist_idx ON artist_transactions (artist_id, created_at DESC);

-- Tips and dedications collected through Cashfree. A row is created with the payment link and
-- becomes an artist_transactions row once Cashfree reports it paid. The platform fee is fixed
-- when the link is made, so a later rate change never alters a payment already in flight.
CREATE TABLE IF NOT EXISTS gateway_payments (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('tip', 'dedication')),
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  request_id TEXT REFERENCES song_requests(id) ON DELETE SET NULL,
  payer_name TEXT NOT NULL,
  payer_phone TEXT NOT NULL,
  amount REAL NOT NULL,
  platform_fee REAL NOT NULL DEFAULT 0,
  song_title TEXT,
  note TEXT,
  link_url TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS gateway_payments_request_idx ON gateway_payments (request_id, status);

-- Discount codes that belong to an artist or a promoter. A code covers a set number of seats
-- (tickets); once they're taken the discount no longer applies.
CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('artist', 'promoter')),
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
  discount_percent REAL NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
  seat_limit INTEGER NOT NULL CHECK (seat_limit > 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Settings the admin can change from the panel (e.g. platform_fee_percent).
-- One row per tap on an event page's Directions button, counted before redirecting to the map.
CREATE TABLE IF NOT EXISTS directions_clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS directions_clicks_event_idx ON directions_clicks (event_id);

-- Venue portal subscriptions, paid in advance through Cashfree. Each paid row covers
-- [period_start, period_end) in India calendar days; users.subscription_paid_until is the latest end.
CREATE TABLE IF NOT EXISTS venue_subscription_payments (
  id TEXT PRIMARY KEY,
  venue_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period IN ('monthly', 'quarterly', 'yearly')),
  amount REAL NOT NULL,
  gst_amount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  gstin TEXT,
  period_start TEXT,
  period_end TEXT,
  link_url TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS venue_sub_payments_venue_idx ON venue_subscription_payments (venue_id, status);

-- An artist's invoice to the venue for one gig's fee. The venue pays it into our account; we keep
-- our commission (raised as our own invoice to the artist) and pay the artist the rest.
-- raised -> venue_paid (we've received the money) -> settled (artist paid). raised -> void cancels it.
-- The commission and payout are fixed when the invoice is raised.
CREATE TABLE IF NOT EXISTS gig_invoices (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  venue_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gross_amount REAL NOT NULL,
  commission_percent REAL NOT NULL,
  commission REAL NOT NULL,
  commission_gst REAL NOT NULL DEFAULT 0,
  net_payout REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'raised' CHECK (status IN ('raised', 'venue_paid', 'settled', 'void')),
  raised_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  venue_reported_at TEXT,
  venue_payment_ref TEXT,
  venue_paid_at TEXT,
  commission_invoice_number TEXT UNIQUE,
  settled_at TEXT,
  payout_ref TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS gig_invoices_number_idx ON gig_invoices (artist_id, number);
CREATE INDEX IF NOT EXISTS gig_invoices_venue_idx ON gig_invoices (venue_id, status);

-- A venue paying an artist's invoice online through Cashfree. The fee is ours (set per venue in
-- Admin → Venues, GST included) and is added on top of the invoice. Paid → the invoice is received.
CREATE TABLE IF NOT EXISTS invoice_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES gig_invoices(id) ON DELETE CASCADE,
  venue_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  fee_percent REAL NOT NULL DEFAULT 0,
  fee REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  link_url TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS invoice_payments_invoice_idx ON invoice_payments (invoice_id, status);
-- The invoices one online payment covers (a venue can pay several at once, e.g. last month's gigs).
-- invoice_payments.invoice_id is the first of them.
CREATE TABLE IF NOT EXISTS invoice_payment_items (
  payment_id TEXT NOT NULL REFERENCES invoice_payments(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES gig_invoices(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  PRIMARY KEY (payment_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS invoice_payment_items_invoice_idx ON invoice_payment_items (invoice_id);

-- One row per tap on the live page's Follow button (it then opens the artist's Instagram).
-- Counts taps, not confirmed Instagram follows.
CREATE TABLE IF NOT EXISTS artist_follows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS artist_follows_artist_idx ON artist_follows (artist_id, created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Booking-form enquiries (/booking and /artists/<slug>). Also forwarded to the Hyphening ops portal;
-- kept here so an artist can see the enquiries made for them.
CREATE TABLE IF NOT EXISTS booking_enquiries (
  id TEXT PRIMARY KEY,
  artist_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  booking_type TEXT,
  city TEXT,
  event_date TEXT,
  guests TEXT,
  budget TEXT,
  venue TEXT,
  message TEXT,
  page_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS booking_enquiries_artist_idx ON booking_enquiries (artist_id, created_at);

-- What our team did on each enquiry, and who did it (lib/server/enquiries.ts). kind is 'added' or 'update'.
CREATE TABLE IF NOT EXISTS enquiry_log (
  id INTEGER PRIMARY KEY,
  enquiry_id TEXT NOT NULL REFERENCES booking_enquiries(id) ON DELETE CASCADE,
  by_name TEXT,
  kind TEXT NOT NULL DEFAULT 'update',
  what TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS enquiry_log_enquiry_idx ON enquiry_log (enquiry_id, created_at);

-- A confirmed enquiry turned into a booking we invoice for the artist (lib/server/jobs.ts). The client's fee is
-- billed in two halves (job_invoices), paid to us, and passed on to the artist less our commission. The artist's
-- billing details (seller_*), terms and cancellation policy are kept as they were when it was made; seller_* is
-- NULL if the artist wasn't verified yet.
CREATE TABLE IF NOT EXISTS booking_jobs (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  enquiry_id TEXT REFERENCES booking_enquiries(id) ON DELETE SET NULL,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  -- 1 when converting made the event, so cancelling the job cancels it too.
  event_created INTEGER NOT NULL DEFAULT 0,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_date TEXT NOT NULL,
  event_type TEXT,
  venue TEXT,
  city TEXT,
  bill_name TEXT NOT NULL,
  bill_address TEXT,
  bill_gstin TEXT,
  -- Where invoices are emailed: the enquiry's address, then whatever was last used.
  bill_email TEXT,
  fee REAL NOT NULL,
  commission_percent REAL NOT NULL,
  commission_gst INTEGER NOT NULL DEFAULT 0,
  seller_name TEXT,
  seller_address TEXT,
  seller_gstin TEXT,
  terms TEXT NOT NULL,
  cancellation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  cancelled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS booking_jobs_live_enquiry_idx ON booking_jobs (enquiry_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS booking_jobs_live_event_idx ON booking_jobs (event_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS booking_jobs_artist_idx ON booking_jobs (artist_id, event_date);

-- The two halves of a job's fee. unpaid -> held (the client paid us) -> paid_out (we paid the artist). A cancelled
-- job's unpaid halves are void, and money held can be refunded.
CREATE TABLE IF NOT EXISTS job_invoices (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES booking_jobs(id) ON DELETE CASCADE,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK (part IN (1, 2)),
  number TEXT NOT NULL,
  amount REAL NOT NULL,
  artist_gst REAL NOT NULL DEFAULT 0,
  due_on TEXT NOT NULL,
  issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  commission REAL NOT NULL,
  commission_gst REAL NOT NULL DEFAULT 0,
  tds_amount REAL NOT NULL DEFAULT 0,
  net_payout REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'held', 'paid_out', 'refunded', 'void')),
  received_at TEXT,
  received_ref TEXT,
  amount_received REAL,
  commission_invoice_number TEXT UNIQUE,
  paid_out_at TEXT,
  payout_ref TEXT,
  -- What went back to the client: less than they paid when non-refundable travel or stay was kept.
  refunded_at TEXT,
  refund_ref TEXT,
  refund_amount REAL,
  -- The last time it was emailed to the client, to whom and by whom.
  sent_at TEXT,
  sent_to TEXT,
  sent_by TEXT,
  UNIQUE (job_id, part),
  UNIQUE (artist_id, number)
);

-- A client paying one half online through Cashfree (lib/server/job-payments.ts). id is the Cashfree order.
CREATE TABLE IF NOT EXISTS job_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES job_invoices(id) ON DELETE CASCADE,
  -- What the client is charged: the invoice with our fee on top.
  amount REAL NOT NULL,
  platform_fee REAL NOT NULL DEFAULT 0,
  platform_fee_gst REAL NOT NULL DEFAULT 0,
  link_url TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS job_payments_invoice_idx ON job_payments (invoice_id, status);

-- Days an artist can't be booked (lib/server/artist-calendar.ts), as India days, both ends included. Travel for a
-- job carries its job_id and is changed from the job.
CREATE TABLE IF NOT EXISTS artist_blocks (
  id TEXT PRIMARY KEY,
  artist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('travel', 'unavailable')),
  note TEXT,
  job_id TEXT REFERENCES booking_jobs(id) ON DELETE CASCADE,
  added_by TEXT NOT NULL CHECK (added_by IN ('artist', 'team')),
  by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS artist_blocks_artist_idx ON artist_blocks (artist_id, starts_on);
CREATE UNIQUE INDEX IF NOT EXISTS artist_blocks_job_idx ON artist_blocks (job_id);

-- Meta leads an admin deleted, so Hyphening sending one again doesn't bring it back.
CREATE TABLE IF NOT EXISTS deleted_meta_leads (
  meta_lead_id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  inquiry_type TEXT NOT NULL DEFAULT 'general',
  event_id TEXT,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Complaints and suggestions sent from the bottom of a portal's menu (artist, venue, promoter).
-- Read and closed by the admin under Enquiries.
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  role TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('complaint', 'suggestion')),
  message TEXT NOT NULL,
  page TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS feedback_status_idx ON feedback (status, created_at);

-- A company that runs several venues. It signs in with its own phone number and PIN and switches
-- between its venues in the venue portal (users.company_id, sessions.company_id).
CREATE TABLE IF NOT EXISTS venue_companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  poc_name TEXT,
  notes TEXT,
  pin_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Wrong PINs per phone number (last 10 digits), so a 4-digit PIN can't be guessed (lib/server/venue-login.ts).
CREATE TABLE IF NOT EXISTS pin_attempts (
  phone TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

-- Photos artists upload (lib/server/photos.ts), served at /photos/<id>.jpg. Kept in the database, not on
-- disk: deploys replace the app folder, and the nightly backup then covers the photos too.
CREATE TABLE IF NOT EXISTS uploaded_photos (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  data BLOB NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS uploaded_photos_user_idx ON uploaded_photos (user_id);

-- People who book tickets (lib/server/audience.ts). Made the first time a booking is paid, or when someone
-- signs in at /my-tickets. No password: they sign in with a code emailed to them. Their tickets are the
-- bookings made with this email.
CREATE TABLE IF NOT EXISTS audience_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  phone TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT
);

-- Emails telling paid guests that their gig's time, place or artist changed (lib/server/gig-changes.ts). old_* is what
-- the guest was last told. One waits per booking; done_at is set once it has gone or is no longer needed.
CREATE TABLE IF NOT EXISTS gig_change_notices (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES audience_bookings(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  old_date TEXT NOT NULL,
  old_place TEXT,
  old_artist TEXT,
  created_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at TEXT,
  last_error TEXT,
  done_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS gig_change_waiting_idx ON gig_change_notices (booking_id) WHERE done_at IS NULL;

-- Kept apart from staff sessions, so a guest's sign-in never opens a portal.
CREATE TABLE IF NOT EXISTS audience_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES audience_accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

-- The latest sign-in code emailed to each address (hashed), how often it was tried, and how many were sent
-- this hour, so codes can't be guessed or used to flood someone's inbox.
CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL,
  window_start TEXT NOT NULL,
  sends_in_window INTEGER NOT NULL DEFAULT 1
);
`

// Columns added after the first release. ALTER TABLE ADD COLUMN fails if the column exists,
// which is how already-migrated databases skip them.
const ADDED_COLUMNS = [
  "ALTER TABLE song_requests ADD COLUMN karaoke_candidates_json TEXT",
  "ALTER TABLE users ADD COLUMN upi_id TEXT",
  "ALTER TABLE users ADD COLUMN payee_name TEXT",
  "ALTER TABLE users ADD COLUMN bank_name TEXT",
  "ALTER TABLE users ADD COLUMN account_number TEXT",
  "ALTER TABLE users ADD COLUMN ifsc_code TEXT",
  "ALTER TABLE users ADD COLUMN upipay_provider TEXT DEFAULT 'upi_direct'",
  "ALTER TABLE users ADD COLUMN upipay_merchant_id TEXT",
  "ALTER TABLE events ADD COLUMN playback_position REAL",
  "ALTER TABLE events ADD COLUMN playback_playing INTEGER DEFAULT 0",
  "ALTER TABLE events ADD COLUMN playback_updated_at INTEGER",
  // Artist roster and venue details (imported from Hyphening, editable in the admin panel).
  "ALTER TABLE users ADD COLUMN category TEXT",
  "ALTER TABLE users ADD COLUMN city TEXT",
  "ALTER TABLE users ADD COLUMN instruments TEXT",
  "ALTER TABLE users ADD COLUMN rating INTEGER",
  "ALTER TABLE users ADD COLUMN notes TEXT",
  "ALTER TABLE users ADD COLUMN reliability_score REAL",
  "ALTER TABLE users ADD COLUMN average_fee REAL",
  "ALTER TABLE users ADD COLUMN total_performances INTEGER",
  "ALTER TABLE users ADD COLUMN perf_with_m INTEGER",
  "ALTER TABLE users ADD COLUMN last_perf_date TEXT",
  "ALTER TABLE users ADD COLUMN payment_status TEXT",
  "ALTER TABLE users ADD COLUMN amount_paid REAL",
  "ALTER TABLE users ADD COLUMN amount_pending REAL",
  "ALTER TABLE users ADD COLUMN bank_details TEXT",
  "ALTER TABLE users ADD COLUMN address TEXT",
  "ALTER TABLE users ADD COLUMN map_link TEXT",
  "ALTER TABLE users ADD COLUMN poc_name TEXT",
  "ALTER TABLE users ADD COLUMN poc_phone TEXT",
  "ALTER TABLE users ADD COLUMN social_links TEXT",
  "ALTER TABLE users ADD COLUMN external_ref TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS users_external_ref_idx ON users (external_ref)",
  // Gig bookkeeping. is_listed = 0 keeps an event off the public gig list and search.
  "ALTER TABLE events ADD COLUMN is_listed INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE events ADD COLUMN artist_fee REAL",
  "ALTER TABLE events ADD COLUMN advance_paid REAL",
  "ALTER TABLE events ADD COLUMN fee_status TEXT",
  "ALTER TABLE events ADD COLUMN external_ref TEXT",
  "ALTER TABLE events ADD COLUMN external_snapshot TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS events_external_ref_idx ON events (external_ref)",
  // Cashfree-collected tips and dedications: our cut, and whether the artist's share has been paid out.
  "ALTER TABLE artist_transactions ADD COLUMN platform_fee REAL NOT NULL DEFAULT 0",
  "ALTER TABLE artist_transactions ADD COLUMN payout_status TEXT",
  // Our cut of a ticket sale, fixed when the booking's payment link is made.
  "ALTER TABLE audience_bookings ADD COLUMN platform_fee REAL NOT NULL DEFAULT 0",
  // Coupons: which code was used, the price before it, and what it took off.
  "ALTER TABLE audience_bookings ADD COLUMN coupon_id TEXT REFERENCES coupons(id) ON DELETE SET NULL",
  "ALTER TABLE audience_bookings ADD COLUMN list_amount REAL",
  "ALTER TABLE audience_bookings ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0",
  "CREATE INDEX IF NOT EXISTS bookings_coupon_idx ON audience_bookings (coupon_id, payment_status)",
  // Door list: when the guest arrived, and when an unpaid booking was paid at the door.
  "ALTER TABLE audience_bookings ADD COLUMN arrived_at TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN door_paid_at TEXT",
  // How a payment marked by hand was made (cash, upi, bank), whose hands or account it went to (venue or company),
  // its reference and who marked it; and who added the booking, when it was typed in at the door (lib/server/door.ts).
  "ALTER TABLE audience_bookings ADD COLUMN door_method TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN door_paid_to TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN door_ref TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN door_marked_by TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN added_by TEXT",
  // Venue portal subscription: the price per period before GST (0 or NULL = free, set in Admin → Venues),
  // the period, and the India day the paid time runs out (exclusive).
  "ALTER TABLE users ADD COLUMN subscription_amount REAL",
  "ALTER TABLE users ADD COLUMN subscription_period TEXT",
  "ALTER TABLE users ADD COLUMN subscription_paid_until TEXT",
  // Google sign-in for artists: the Google account id ("sub") a login is linked to.
  "ALTER TABLE users ADD COLUMN google_sub TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users (google_sub)",
  // Artist verification (KYC), reviewed in Admin → Artists (lib/server/kyc.ts). PAN is encrypted at rest.
  "ALTER TABLE users ADD COLUMN kyc_status TEXT",
  "ALTER TABLE users ADD COLUMN kyc_submitted_at TEXT",
  "ALTER TABLE users ADD COLUMN kyc_reviewed_at TEXT",
  "ALTER TABLE users ADD COLUMN kyc_note TEXT",
  "ALTER TABLE users ADD COLUMN legal_name TEXT",
  "ALTER TABLE users ADD COLUMN entity_type TEXT",
  "ALTER TABLE users ADD COLUMN pan TEXT",
  "ALTER TABLE users ADD COLUMN billing_address TEXT",
  "ALTER TABLE users ADD COLUMN artist_gstin TEXT",
  "ALTER TABLE users ADD COLUMN tax_resident INTEGER",
  "ALTER TABLE users ADD COLUMN agreement_accepted_at TEXT",
  // The artist's Cashfree Easy Split vendor, created once when their verification is approved.
  "ALTER TABLE users ADD COLUMN cashfree_vendor_id TEXT",
  "ALTER TABLE users ADD COLUMN cashfree_vendor_status TEXT",
  // What Cashfree said is wrong with the registration (bank name mismatch, bad PAN), and when we last asked.
  "ALTER TABLE users ADD COLUMN cashfree_vendor_note TEXT",
  "ALTER TABLE users ADD COLUMN cashfree_vendor_checked_at TEXT",
  // Our commission for this artist: percent (NULL = the default in Settings) and whether GST is added
  // on it (NULL = only once our GSTIN is set). A gig can override both.
  "ALTER TABLE users ADD COLUMN commission_percent REAL",
  "ALTER TABLE users ADD COLUMN commission_gst INTEGER",
  // How the artist is paid for a gig: 'fee' (the venue pays a fixed fee, invoiced) or 'ticketed'
  // (the artist's share of ticket sales). Plus per-gig commission overrides.
  "ALTER TABLE events ADD COLUMN gig_type TEXT",
  "ALTER TABLE events ADD COLUMN commission_percent REAL",
  "ALTER TABLE events ADD COLUMN commission_gst INTEGER",
  // Gig settlements: what kind, the artist's own GST on a fee (when they're registered), and TDS the
  // venue deducted (credited to the artist's PAN, so it comes off what we pay them).
  "ALTER TABLE gig_invoices ADD COLUMN kind TEXT NOT NULL DEFAULT 'fee'",
  "ALTER TABLE gig_invoices ADD COLUMN artist_gst REAL NOT NULL DEFAULT 0",
  "ALTER TABLE gig_invoices ADD COLUMN tickets_sold INTEGER",
  "ALTER TABLE gig_invoices ADD COLUMN tds_amount REAL NOT NULL DEFAULT 0",
  "ALTER TABLE gig_invoices ADD COLUMN tds_section TEXT",
  "ALTER TABLE gig_invoices ADD COLUMN tds_note TEXT",
  "ALTER TABLE gig_invoices ADD COLUMN amount_received REAL",
  // Our fee when this venue pays an artist's invoice online (percent, GST included; empty or 0 = none).
  "ALTER TABLE users ADD COLUMN online_fee_percent REAL",
  // Artist landing pages (/artists/<slug>): the page address, and portfolio videos and photos
  // (one URL per line). Slugs are filled in from the name by lib/server/artists.ts.
  "ALTER TABLE users ADD COLUMN slug TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS users_slug_idx ON users (slug)",
  "ALTER TABLE users ADD COLUMN portfolio_videos TEXT",
  "ALTER TABLE users ADD COLUMN portfolio_photos TEXT",
  // Whether the artist appears on /artists and has a public page: NULL or 1 shown, 0 hidden.
  "ALTER TABLE users ADD COLUMN site_listed INTEGER",
  // The playlist last loaded into this show, to show its name beside the show.
  "ALTER TABLE events ADD COLUMN playlist_id TEXT",
  // The venue's Swiggy / Zomato pages for this gig (carried over from Hyphening; edited in Admin → Events).
  "ALTER TABLE events ADD COLUMN swiggy_link TEXT",
  "ALTER TABLE events ADD COLUMN zomato_link TEXT",
  // What scripts/import-hyphening.mjs last wrote to this account, so a re-run keeps edits made here.
  "ALTER TABLE users ADD COLUMN external_snapshot TEXT",
  // Venues sign in with their phone number and a 4-digit PIN (lib/server/venue-login.ts).
  "ALTER TABLE users ADD COLUMN pin_hash TEXT",
  // The company a venue belongs to (venue_companies), if any.
  "ALTER TABLE users ADD COLUMN company_id TEXT REFERENCES venue_companies(id) ON DELETE SET NULL",
  // Set when a company signed in: the session can switch between that company's venues.
  "ALTER TABLE sessions ADD COLUMN company_id TEXT",
  // The artist's own fee options, one per line ("Solo, 2 hours: ₹25,000"), set in their portal. They are
  // the budget choices on the artist's booking form (none set: no budget question there).
  "ALTER TABLE users ADD COLUMN booking_fees TEXT",
  // The artist's Meta Pixel ID, for Meta ads to their page. Their page sends to
  // it as well as to ours (lib/meta-pixel-id.ts). NULL: ours only.
  "ALTER TABLE users ADD COLUMN meta_pixel_id TEXT",
  // What we'll pay the artist for this gig, set by an admin in the artist's Payments, and whether 18% GST
  // is added on top (1 yes). Shown to the artist on their gig. NULL amount: nothing set.
  "ALTER TABLE events ADD COLUMN amount_due REAL",
  "ALTER TABLE events ADD COLUMN amount_due_gst INTEGER",
  // Tickets for a ticketed gig sold on other platforms (BookMyShow, Insider…), entered by an admin: the money
  // and how many. Added to our own paid bookings for the artist's payout (invoices.ts ticketSales).
  "ALTER TABLE events ADD COLUMN outside_ticket_amount REAL",
  "ALTER TABLE events ADD COLUMN outside_tickets_sold INTEGER",
  // Following up a booking enquiry in Admin → Enquiries: where it stands (NULL = pending), the amount we
  // quoted the client, our notes, when it last changed, and the event it became once confirmed.
  "ALTER TABLE booking_enquiries ADD COLUMN status TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN quoted_amount REAL",
  "ALTER TABLE booking_enquiries ADD COLUMN admin_notes TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN updated_at TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN event_id TEXT REFERENCES events(id) ON DELETE SET NULL",
  // The day we said we'd get back to the client (YYYY-MM-DD), set in Admin → Enquiries.
  "ALTER TABLE booking_enquiries ADD COLUMN follow_up_on TEXT",
  // 'artist' when the artist added the enquiry in their portal (a client who contacted them directly).
  // 'meta' when it came from a Meta ad's own form (lib/server/meta-leads.ts). 'team' when we typed it in on
  // Admin → Enquiries, with where the client came from in source. NULL: it came from a booking form.
  "ALTER TABLE booking_enquiries ADD COLUMN added_by TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN source TEXT",
  // Meta's ID for that lead, so it's only filed once, and the ad campaign it came from.
  "ALTER TABLE booking_enquiries ADD COLUMN meta_lead_id TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS booking_enquiries_meta_lead_idx ON booking_enquiries (meta_lead_id)",
  "ALTER TABLE booking_enquiries ADD COLUMN ad_campaign TEXT",
  // The thank-you email for a booking-form enquiry (lib/server/enquiry-thanks.ts): when it went, or why it
  // didn't, how often it was tried and when it's tried next.
  "ALTER TABLE booking_enquiries ADD COLUMN thanks_sent_at TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN thanks_error TEXT",
  "ALTER TABLE booking_enquiries ADD COLUMN thanks_attempts INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE booking_enquiries ADD COLUMN thanks_next_try_at TEXT",
  // 'enquiries' on an admin login limits it to Admin → Enquiries (auth.ts reports its role as "enquiries").
  // NULL: a full admin.
  "ALTER TABLE users ADD COLUMN admin_access TEXT",
  // When the artist finished or skipped the portal's guided tour. NULL: it's offered when they open the portal.
  "ALTER TABLE users ADD COLUMN tour_seen_at TEXT",
  // Ticket types for a gig, as JSON [{ id, name, price, seats }] (lib/server/tickets.ts). NULL: one "Entry"
  // ticket at ticket_price, which always holds the lowest price.
  "ALTER TABLE events ADD COLUMN ticket_types TEXT",
  // The gig's poster (an upload, /photos/<id>.jpg, or a link), on its page and booking page.
  "ALTER TABLE events ADD COLUMN poster_url TEXT",
  // What a booking bought, as JSON [{ type_id, name, price, qty, amount }], and Cashfree's processing fee the
  // buyer paid on top. total_amount stays the ticket money (after any coupon), so payouts never include the fee:
  // the payment link is for total_amount + gateway_fee.
  "ALTER TABLE audience_bookings ADD COLUMN items_json TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN gateway_fee REAL NOT NULL DEFAULT 0",
  // The buyer's invoice number (TKT/2026-27/00001), given the first time a paid booking's invoice is opened.
  "ALTER TABLE audience_bookings ADD COLUMN receipt_number TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS bookings_receipt_idx ON audience_bookings (receipt_number)",
  // The code in the booking's QR (muse-ing.in/t/<code>), which the venue scans at the door (lib/server/tickets-mail.ts),
  // and the confirmation email with it: when it went, or why it didn't.
  "ALTER TABLE audience_bookings ADD COLUMN ticket_code TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS bookings_ticket_code_idx ON audience_bookings (ticket_code)",
  // The cancellation rules the ticket was bought under, as JSON (lib/cancel-policy.ts). NULL: today's rules.
  "ALTER TABLE audience_bookings ADD COLUMN cancel_policy TEXT",
  // What a guest's cancellation refunds (ticket price minus any late cancellation fee) and the fee kept.
  // Set when a gig with bookings is deleted: it leaves the lists, its bookings and refunds stay (lib/server/refunds.ts).
  "ALTER TABLE events ADD COLUMN deleted_at TEXT",
  // The refund at Cashfree, once sent: our id for it and its status there.
  "ALTER TABLE refund_requests ADD COLUMN gateway_refund_id TEXT",
  "ALTER TABLE refund_requests ADD COLUMN gateway_status TEXT",
  "ALTER TABLE refund_requests ADD COLUMN refund_amount REAL",
  "ALTER TABLE refund_requests ADD COLUMN cancel_fee REAL NOT NULL DEFAULT 0",
  "ALTER TABLE audience_bookings ADD COLUMN confirmation_sent_at TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN confirmation_error TEXT",
  // How many times the guest corrected their email on the thanks page (booking-ticket.ts changeBookingEmail).
  "ALTER TABLE audience_bookings ADD COLUMN email_changes INTEGER NOT NULL DEFAULT 0",
  // The checkout attempt that made the booking (checkout_attempts.id), to see where buyers leave.
  "ALTER TABLE audience_bookings ADD COLUMN checkout_id TEXT",
  "CREATE INDEX IF NOT EXISTS bookings_checkout_idx ON audience_bookings (checkout_id)",
  // Retries of a ticket email that failed, and the last time Cashfree was asked about an unpaid booking and why
  // it couldn't say (lib/server/ticket-sweep.ts).
  "ALTER TABLE audience_bookings ADD COLUMN confirmation_attempts INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE audience_bookings ADD COLUMN confirmation_next_try_at TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN payment_checked_at TEXT",
  "ALTER TABLE audience_bookings ADD COLUMN payment_check_error TEXT",
  // The artist's Google Drive links to their portfolio and tech rider, on their public page (lib/drive-link.ts).
  "ALTER TABLE users ADD COLUMN portfolio_link TEXT",
  "ALTER TABLE users ADD COLUMN tech_rider_link TEXT",
  // The secret in the address of an invoice's payment page (job-payments.ts).
  "ALTER TABLE job_invoices ADD COLUMN pay_token TEXT",
  // What the client paid on top of the invoice for paying online. Ours, not the artist's.
  "ALTER TABLE job_invoices ADD COLUMN fee_received REAL NOT NULL DEFAULT 0",
  // GST on that fee, and the number of our invoice for it (our-invoices.ts).
  "ALTER TABLE job_payments ADD COLUMN platform_fee_gst REAL NOT NULL DEFAULT 0",
  "ALTER TABLE job_invoices ADD COLUMN fee_gst REAL NOT NULL DEFAULT 0",
  "ALTER TABLE job_invoices ADD COLUMN fee_invoice_number TEXT",
  // What Hyphening's accounts last took of this half, and why it was refused if it was (hyphening-accounts.ts).
  "ALTER TABLE job_invoices ADD COLUMN accounts_hash TEXT",
  "ALTER TABLE job_invoices ADD COLUMN accounts_error TEXT",
]

// Bump when SCHEMA or ADDED_COLUMNS change so a dev server's cached connection re-migrates.
const SCHEMA_VERSION = 56

// One-time data fixes, each applied once per database and recorded in app_migrations.
const DATA_MIGRATIONS: { id: string; sql: string }[] = [
  {
    // A reel link pasted into the Instagram handle field was cut down to "@reel". Clear such handles.
    id: "2026-12-clear-reel-handles",
    sql: `UPDATE users SET instagram_handle = NULL
           WHERE LOWER(REPLACE(instagram_handle, '@', '')) IN ('reel', 'reels', 'p', 'tv')`,
  },
  {
    // Anjana Issar's reel, asked for on 2026-12-02, so it plays on her booking page.
    id: "2026-12-anjana-issar-reel",
    sql: `UPDATE users
             SET portfolio_videos = TRIM(COALESCE(portfolio_videos || char(10), '') || 'https://www.instagram.com/reel/DgXlyogTegp/')
           WHERE role = 'artist' AND slug = 'anjana-issar' AND COALESCE(portfolio_videos, '') NOT LIKE '%DgXlyogTegp%'`,
  },
  {
    // Test accounts stay off the public artist pages; Admin → Artists can show them again.
    id: "2026-12-hide-test-artists",
    sql: `UPDATE users SET site_listed = 0
           WHERE role = 'artist' AND (LOWER(TRIM(name)) = 'test' OR LOWER(TRIM(name)) LIKE 'test %' OR LOWER(email) LIKE 'test@%')`,
  },
  {
    // Hyphening gigs were first imported hidden from the website. Gigs show by default now.
    id: "2026-11-list-imported-gigs",
    sql: `UPDATE events SET is_listed = 1
           WHERE external_ref LIKE 'hyphening:gig:%' AND is_listed = 0 AND COALESCE(fee_status, '') <> 'Cancelled'`,
  },
  {
    // Online invoice payments made before one payment could cover several invoices.
    id: "2026-11-invoice-payment-items",
    sql: "INSERT OR IGNORE INTO invoice_payment_items (payment_id, invoice_id, amount) SELECT id, invoice_id, amount FROM invoice_payments",
  },
  {
    // Starting platform fee on tickets, tips and dedications; the admin can change it in Settings.
    id: "2026-11-platform-fee-10",
    sql: "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('platform_fee_percent', '10')",
  },
  {
    // One live invoice per part of a gig, not per gig: a ticketed gig's guarantee (kind 'fee') and its ticket
    // money (kind 'ticketed') each have one (lib/server/invoices.ts partsOf).
    id: "2026-12-invoice-per-gig-part",
    sql: `DROP INDEX IF EXISTS gig_invoices_live_event_idx;
          CREATE UNIQUE INDEX IF NOT EXISTS gig_invoices_live_part_idx ON gig_invoices (event_id, kind) WHERE status <> 'void';`,
  },
]

function migrate(conn: DatabaseSync) {
  conn.exec(SCHEMA)
  for (const sql of ADDED_COLUMNS) {
    try {
      conn.exec(sql)
    } catch {
      // column already exists
    }
  }
  conn.exec("CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
  for (const m of DATA_MIGRATIONS) {
    if (conn.prepare("SELECT 1 FROM app_migrations WHERE id = ?").get(m.id)) continue
    conn.exec("BEGIN")
    try {
      conn.exec(m.sql)
      conn.prepare("INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)").run(m.id, new Date().toISOString())
      conn.exec("COMMIT")
    } catch (e) {
      conn.exec("ROLLBACK")
      throw e
    }
  }
}

/**
 * Demo data is on by default in development and off in production, so a live deployment never
 * ships the demo artist logins or their placeholder bank details. Override with SEED_DEMO_DATA=true|false.
 */
/**
 * Encrypts payout details still stored in plain text: rows from before encryption, the Hyphening import
 * script (which writes straight to the database) and the demo seed. Runs each time the app starts.
 */
function sealPlainPayoutDetails(conn: DatabaseSync) {
  if (!vaultReady()) {
    console.warn("[muse] PAYOUT_ENCRYPTION_KEY isn't set: artists' payout details can't be saved or encrypted.")
    return
  }
  for (const col of SEALED_COLUMNS) {
    const rows = conn.prepare(`SELECT id, ${col} AS v FROM users WHERE ${col} IS NOT NULL AND ${col} <> ''`).all() as { id: string; v: string }[]
    const update = conn.prepare(`UPDATE users SET ${col} = ? WHERE id = ?`)
    for (const r of rows) if (!isSealed(r.v)) update.run(seal(r.v), r.id)
  }
}

function shouldSeedDemoData() {
  const flag = process.env.SEED_DEMO_DATA
  if (flag === "true") return true
  if (flag === "false") return false
  return process.env.NODE_ENV !== "production"
}

type Row = SQLInputValue[]

/**
 * A demo venue login (venue@museing.com, the demo password) that hosts the Bengaluru demo gigs, for
 * trying the venue portal locally. Separate from seedDemoData so databases seeded before it get it too.
 */
function seedDemoVenue(conn: DatabaseSync) {
  addDemoVenue(conn)
  // The demo venue signs in with its phone number (9876543220) and PIN 1234.
  conn.prepare("UPDATE users SET pin_hash = ? WHERE email = 'venue@museing.com' AND pin_hash IS NULL").run(hashPassword("1234"))
}

function addDemoVenue(conn: DatabaseSync) {
  if (conn.prepare("SELECT 1 FROM users WHERE email = ?").get("venue@museing.com")) return
  const id = "venue-demo-01"
  conn
    .prepare(
      `INSERT OR IGNORE INTO users (id, name, email, phone, role, city, poc_name, poc_phone, password_hash)
       VALUES (?, 'Toit Brewhouse', 'venue@museing.com', '9876543220', 'venue', 'Bengaluru', 'Demo Manager', '9876543220', ?)`,
    )
    .run(id, hashPassword("artist123"))
  conn
    .prepare(
      `UPDATE events SET venue_id = ?
        WHERE venue_id IS NULL AND id IN ('gig-koramangala-tonight', 'gig-arjun-saturday', 'gig-arjun-friday-next')`,
    )
    .run(id)
}

/**
 * Gig fees on the demo venue's gigs, so the invoice flow can be tried locally (artist raises, venue
 * pays, admin settles). Only fills fees that aren't set, so it's safe on every start.
 */
function seedDemoFees(conn: DatabaseSync) {
  const fees: [string, number][] = [
    ["gig-koramangala-tonight", 10000],
    ["gig-arjun-saturday", 12000],
    ["gig-arjun-friday-next", 8000],
  ]
  const stmt = conn.prepare(
    "UPDATE events SET artist_fee = ?, fee_status = COALESCE(fee_status, 'Pending') WHERE id = ? AND artist_fee IS NULL AND venue_id = 'venue-demo-01'",
  )
  for (const [id, fee] of fees) stmt.run(fee, id)
}

function seedDemoData(conn: DatabaseSync) {
  if (conn.prepare("SELECT 1 FROM users WHERE email = ?").get("artist@museing.com")) return

  const day = (offset: number) => new Date(Date.now() + offset * 86400e3).toISOString().slice(0, 10)
  const today = day(0)
  const tomorrow = day(1)
  const nextWeek = day(5)
  const ARJUN = "artist-arjun-01"
  const MAYA = "artist-maya-02"
  const KABIR = "artist-kabir-03"
  const TONIGHT = "gig-koramangala-tonight"
  const BANDRA = "gig-bandra-tonight"
  const demoPassword = hashPassword("artist123")
  const unsplash = (id: string) => `https://images.unsplash.com/photo-${id}?w=400&auto=format&fit=crop&q=80`

  const users: Row[] = [
    [ARJUN, "Arjun Mehta & The Midnight Collective", "artist@museing.com", "9876543210", "@arjunmehtalive", unsplash("1511671782779-c97d3d27a1d4"), "Indie-pop & acoustic soul vocalist performing live crowd-curated sets across Bengaluru & Mumbai."],
    [MAYA, "Maya Sen", "maya@museing.com", "9876543211", "@mayasenmusic", unsplash("1516450360452-9312f5e86fc7"), "Neo-bollywood, retro classics & unplugged acoustic requests."],
    [KABIR, "Kabir & The Neon Strings", "kabir@museing.com", "9876543212", "@kabirneonstrings", unsplash("1493225457124-a3eb161ffa5f"), "High-energy rock, pop anthems & interactive sing-along nights."],
  ]

  // id, title, description, date, date only, location, slug, artist, price, karaoke video
  const events: Row[] = [
    [TONIGHT, "Unplugged Crowd Request Night", "Browse Arjun's live setlist, upvote the songs you want next, submit 3 song suggestions, or dedicate a song with a ₹50 live shoutout!", `${today}T20:30:00.000Z`, today, "Toit Brewhouse, Indiranagar • Bengaluru", "toit-indiranagar", ARJUN, 499, "sFMRqxCexDk"],
    [BANDRA, "Bollywood & Retro Sing-Along Live", "Interactive acoustic evening where every song on the setlist is upvoted and shaped by the audience.", `${today}T20:30:00.000Z`, today, "The Quarter, Royal Opera House • Mumbai", "the-quarter-mumbai", MAYA, 699, null],
    ["gig-indiranagar-tomorrow", "Saturday Arena Anthems & Dedications", "Electric acoustic mashups, live LED karaoke lyrics, and crowd dedications all night.", `${tomorrow}T21:00:00.000Z`, tomorrow, "Hard Rock Cafe, Koregaon Park • Pune", "hard-rock-pune", KABIR, 599, null],
    ["gig-arjun-saturday", "Saturday Rooftop Acoustic & Dedications", "Live acoustic requests, crowd sing-alongs, and UPIPay instant dedications.", `${tomorrow}T21:00:00.000Z`, tomorrow, "Windmills Craftworks, Whitefield • Bengaluru", "windmills-whitefield", ARJUN, 799, null],
    ["gig-arjun-friday-next", "Midnight Indie & Sufi Unplugged", "Intimate unplugged setlist powered by audience upvotes.", `${nextWeek}T20:30:00.000Z`, nextWeek, "Fandom at Gilly's Redefined, Koramangala • Bengaluru", "fandom-koramangala", ARJUN, 599, null],
  ]

  // id, event, requester, phone, voter token, wants dedication, dedicated to, message
  const batches: Row[] = [
    ["batch-demo-1", TONIGHT, "Rohan Verma", "9820112233", "seed-voter-1", 1, "Ananya (Happy Anniversary!)", "Please call out Ananya & Rohan's 3rd anniversary before singing this!"],
    ["batch-demo-2", TONIGHT, "Sneha & Table 7", "9811223344", "seed-voter-2", 1, "Vikram (Birthday Boy!)", "It's Vikram's 25th birthday at Table 7!"],
    ["batch-demo-3", TONIGHT, "Devika Nair", "9900112233", "seed-voter-3", 0, null, null],
    ["batch-demo-4", TONIGHT, "Aarav Patel", "9845012345", "seed-voter-4", 1, "Meera", "Dedicated to Meera!"],
    ["batch-demo-5", TONIGHT, "Priya Sharma (Table 4)", "9731098765", "seed-voter-5", 1, "Karthik & Priya", "Our first date song! Will pay ₹50 as soon as you confirm!"],
    ["batch-demo-6", TONIGHT, "Siddharth & Friends", "9880011223", "seed-voter-6", 0, null, null],
  ]

  const yt = (id: string) => [`https://www.youtube.com/watch?v=${id}`, id]
  const playlist = (id: string, event: string, title: string, artist: string, video: string, upvotes: number): Row =>
    [id, null, event, "artist_playlist", 1, title, artist, ...yt(video), "confirmed", upvotes, 0, null, null, "none", "Artist Playlist"]
  const ask = (id: string, batch: string, choice: number, title: string, artist: string, video: string | null, status: string, upvotes: number, wants: number, to: string | null, msg: string | null, pay: string, requester: string): Row =>
    [id, batch, TONIGHT, "audience_request", choice, title, artist, ...(video ? yt(video) : [null, null]), status, upvotes, wants, to, msg, pay, requester]

  const priya = "Our first date song! Will pay ₹50 as soon as you confirm!"
  const requests: Row[] = [
    playlist("playlist-arjun-1", TONIGHT, "gul", "Anuv Jain", "SmaY7RfB6b0", 27),
    playlist("playlist-arjun-2", TONIGHT, "Mitwa", "Shafqat Amanat Ali (Kabhi Alvida Naa Kehna)", "ru_5PA8cwkE", 19),
    playlist("playlist-arjun-3", TONIGHT, "Counting Stars", "OneRepublic", "hT_nvWreIhg", 15),
    playlist("playlist-arjun-4", TONIGHT, "Kun Faya Kun", "A.R. Rahman, Javed Ali, Mohit Chauhan", "T94PHkuydcw", 34),
    playlist("playlist-maya-1", BANDRA, "Lag Jaa Gale", "Lata Mangeshkar", "TFr6G5zveS8", 29),
    playlist("playlist-maya-2", BANDRA, "Agar Tum Saath Ho", "Alka Yagnik & Arijit Singh", "sK7riqg2mr4", 21),
    // Paid dedications (priority section)
    ask("req-demo-1a", "batch-demo-1", 1, "Kesariya", "Arijit Singh", "sFMRqxCexDk", "confirmed", 18, 1, "Ananya (Happy Anniversary!)", "Please call out Ananya & Rohan's 3rd anniversary before singing this!", "paid", "Rohan Verma"),
    ask("req-demo-1b", "batch-demo-1", 2, "Tum Se Hi", "Mohit Chauhan", null, "declined", 0, 1, "Ananya", null, "none", "Rohan Verma"),
    ask("req-demo-1c", "batch-demo-1", 3, "Raabta", "Arijit Singh", null, "declined", 0, 1, "Ananya", null, "none", "Rohan Verma"),
    ask("req-demo-2a", "batch-demo-2", 1, "Yellow", "Coldplay", "1G4isv_Fylg", "confirmed", 14, 1, "Vikram (Birthday Boy!)", "It's Vikram's 25th birthday at Table 7!", "paid", "Sneha & Table 7"),
    ask("req-demo-2b", "batch-demo-2", 2, "Fix You", "Coldplay", null, "declined", 0, 1, "Vikram", null, "none", "Sneha & Table 7"),
    ask("req-demo-2c", "batch-demo-2", 3, "Viva La Vida", "Coldplay", null, "declined", 0, 1, "Vikram", null, "none", "Sneha & Table 7"),
    // Confirmed crowd queue
    ask("req-demo-3a", "batch-demo-3", 1, "Channa Mereya", "Arijit Singh", "284Ov7ysmfA", "confirmed", 31, 0, null, null, "none", "Devika Nair"),
    ask("req-demo-3b", "batch-demo-3", 2, "Kabira", "Tochi Raina", null, "declined", 0, 0, null, null, "none", "Devika Nair"),
    ask("req-demo-3c", "batch-demo-3", 3, "Ilahi", "Arijit Singh", null, "declined", 0, 0, null, null, "none", "Devika Nair"),
    // Confirmed by the artist, dedication still awaiting payment
    ask("req-demo-4a", "batch-demo-4", 1, "Perfect", "Ed Sheeran", "2Vv-BfVoq4g", "confirmed", 22, 1, "Meera", "Dedicated to Meera!", "awaiting_payment", "Aarav Patel"),
    ask("req-demo-4b", "batch-demo-4", 2, "Thinking Out Loud", "Ed Sheeran", null, "declined", 0, 1, "Meera", null, "none", "Aarav Patel"),
    ask("req-demo-4c", "batch-demo-4", 3, "Photograph", "Ed Sheeran", null, "declined", 0, 1, "Meera", null, "none", "Aarav Patel"),
    // Waiting for the artist to pick one of three
    ask("req-demo-5a", "batch-demo-5", 1, "Tera Ban Jaunga", "Akhil Sachdeva", null, "pending_artist", 0, 1, "Karthik & Priya", priya, "none", "Priya Sharma (Table 4)"),
    ask("req-demo-5b", "batch-demo-5", 2, "Pehla Nasha", "Udit Narayan", null, "pending_artist", 0, 1, "Karthik & Priya", priya, "none", "Priya Sharma (Table 4)"),
    ask("req-demo-5c", "batch-demo-5", 3, "Wonderwall", "Oasis", null, "pending_artist", 0, 1, "Karthik & Priya", priya, "none", "Priya Sharma (Table 4)"),
    ask("req-demo-6a", "batch-demo-6", 1, "Dil Chahta Hai", "Shankar-Ehsaan-Loy", null, "pending_artist", 0, 0, null, null, "none", "Siddharth & Friends"),
    ask("req-demo-6b", "batch-demo-6", 2, "Senorita (ZNMD)", "Farhan Akhtar", null, "pending_artist", 0, 0, null, null, "none", "Siddharth & Friends"),
    ask("req-demo-6c", "batch-demo-6", 3, "Summer of '69", "Bryan Adams", null, "pending_artist", 0, 0, null, null, "none", "Siddharth & Friends"),
  ]

  // id, request, type, payer, phone, amount, song, note, order id, utr
  const transactions: Row[] = [
    ["tx-demo-1", "req-demo-1a", "dedication", "Rohan Verma", "9820112233", 50, "Kesariya", "Dedicated to Ananya (Happy Anniversary!)", "UPIPAY_DED_1001", "429518293012"],
    ["tx-demo-2", "req-demo-2a", "dedication", "Sneha & Table 7", "9811223344", 50, "Yellow", "Dedicated to Vikram (Birthday Boy!)", "UPIPAY_DED_1002", "429519847105"],
    ["tx-demo-3", null, "tip", "Kabir & Table 3", "9845099887", 200, null, "Amazing acoustic rendition of Kun Faya Kun!", "UPIPAY_TIP_1003", "429520491823"],
  ]

  const insertAll = (sql: string, rows: Row[]) => {
    const stmt = conn.prepare(sql)
    for (const r of rows) stmt.run(...r)
  }

  conn.exec("BEGIN")
  try {
    insertAll(
      `INSERT OR IGNORE INTO users (id, name, email, phone, role, instagram_handle, avatar_url, bio, password_hash)
       VALUES (?, ?, ?, ?, 'artist', ?, ?, ?, ?)`,
      users.map((u) => [...u, demoPassword])
    )
    conn
      .prepare(
        `UPDATE users SET upi_id = 'arjunmehta@ybl', payee_name = 'Arjun Mehta Live', bank_name = 'HDFC Bank • Indiranagar',
                          account_number = '5010048291034', ifsc_code = 'HDFC0000142', upipay_provider = 'upi_direct'
          WHERE id = ?`
      )
      .run(ARJUN)
    insertAll(
      `INSERT OR IGNORE INTO events
        (id, title, description, date, event_date_only, location_name, location_slug, artist_id, ticket_price, active_karaoke_Floor_video_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      events
    )
    insertAll(
      `INSERT OR IGNORE INTO song_batches
        (id, event_id, requester_name, requester_phone, voter_token, wants_dedication, dedicated_to, dedication_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      batches
    )
    insertAll(
      `INSERT OR IGNORE INTO song_requests
        (id, batch_id, event_id, source_type, choice_index, song_title, original_artist, youtube_url, youtube_video_id, status, upvotes, wants_dedication, dedicated_to, dedication_message, dedication_payment_status, requester_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      requests
    )
    insertAll(
      `INSERT OR IGNORE INTO artist_transactions
        (id, artist_id, event_id, request_id, type, payer_name, payer_phone, amount, song_title, note, upi_order_id, upi_utr, provider, status)
       VALUES (?, '${ARJUN}', '${TONIGHT}', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upipay', 'paid')`,
      transactions
    )
    conn.exec("COMMIT")
  } catch (e) {
    conn.exec("ROLLBACK")
    throw e
  }
}

const g = globalThis as unknown as { __museDb?: DatabaseSync; __museDbVersion?: number }

// Single shared connection (survives Next.js dev hot reloads).
export function db(): DatabaseSync {
  if (!g.__museDb) {
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "muse.db")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const conn = new DatabaseSync(file)
    conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
    g.__museDb = conn
  }
  if (g.__museDbVersion !== SCHEMA_VERSION) {
    migrate(g.__museDb)
    if (shouldSeedDemoData()) {
      seedDemoData(g.__museDb)
      seedDemoVenue(g.__museDb)
      seedDemoFees(g.__museDb)
    }
    sealPlainPayoutDetails(g.__museDb)
    g.__museDbVersion = SCHEMA_VERSION
  }
  return g.__museDb
}

export function all<T = any>(sql: string, ...params: any[]): T[] {
  return db().prepare(sql).all(...params) as T[]
}
export function get<T = any>(sql: string, ...params: any[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined
}
export function run(sql: string, ...params: any[]) {
  return db().prepare(sql).run(...params)
}

/** Runs fn inside a single transaction; rolls back if it throws. fn must be synchronous. */
export function transaction<T>(fn: () => T): T {
  const conn = db()
  conn.exec("BEGIN IMMEDIATE")
  try {
    const out = fn()
    conn.exec("COMMIT")
    return out
  } catch (e) {
    conn.exec("ROLLBACK")
    throw e
  }
}
