// "Continue with Google" for artists: the OAuth 2.0 authorization-code flow, no SDK.
// Docs: https://developers.google.com/identity/protocols/oauth2/web-server
//
// /api/auth/google sends the visitor to Google with a one-time state cookie; Google sends them back to
// /api/auth/google/callback, which swaps the code for tokens server to server, reads the verified
// profile and signs them in (googleSignIn below), creating an artist account the first time.
import crypto from "node:crypto"
import { ARTIST_HOSTS, hostOf } from "@/lib/hosts"
import { requestOrigin } from "./respond"
import { get, run, transaction } from "./db"

export const STATE_COOKIE = "muse_google_state"
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

/** Google is offered only once both keys are set (Google Cloud console → APIs & Services → Credentials). */
export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)

/**
 * Must match an "Authorised redirect URI" on the OAuth client exactly. Normally the main site's. `portal`
 * is for a sign-in started on the artist host (artist.muse-ing.in): Google must come back to that same host,
 * because that is where the one-time state cookie is and where the session has to be made. That address
 * needs its own entry in the OAuth client's authorised redirect URIs.
 */
export function redirectUri(origin: string, portal = false) {
  if (portal) return `${origin}/api/auth/google/callback`
  return process.env.GOOGLE_REDIRECT_URI || `${process.env.NEXT_PUBLIC_SITE_URL || origin}/api/auth/google/callback`
}

/** The artist host's own address when the request came in on it, else null (the main site handles it). */
export function artistPortalOrigin(req: Request) {
  return ARTIST_HOSTS.includes(hostOf(req.headers)) ? requestOrigin(req) : null
}

export function authUrl(state: string, origin: string, portal = false) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(origin, portal),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  })
  return `${AUTH_URL}?${q}`
}

/** A state that starts with this is "connect Google to the account I'm signed in to", not a sign-in. */
export const LINK_PREFIX = "link."
export const newState = (link = false) => (link ? LINK_PREFIX : "") + crypto.randomBytes(24).toString("base64url")
export const isLinkState = (state: string | null | undefined) => Boolean(state?.startsWith(LINK_PREFIX))

/** Constant-time compare of the state Google returned with the one in our cookie. */
export function stateMatches(fromGoogle: string | null, fromCookie: string | undefined) {
  if (!fromGoogle || !fromCookie) return false
  const a = Buffer.from(fromGoogle)
  const b = Buffer.from(fromCookie)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export interface GoogleProfile {
  sub: string
  email: string
  email_verified: boolean
  name?: string
  picture?: string
}

/** Swaps the code for an access token and reads the profile. Both calls go straight to Google over TLS. */
export async function fetchProfile(code: string, origin: string, portal = false): Promise<GoogleProfile> {
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri(origin, portal),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  })
  const tokens = await tokenRes.json().catch(() => ({}))
  if (!tokenRes.ok || !tokens.access_token) throw new Error(tokens.error_description || "Google sign-in failed.")
  const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` }, cache: "no-store" })
  const p = await res.json().catch(() => ({}))
  if (!res.ok || !p.sub || !p.email) throw new Error("Couldn't read your Google profile.")
  return { sub: String(p.sub), email: String(p.email).toLowerCase(), email_verified: p.email_verified === true, name: p.name, picture: p.picture }
}

export type SignInResult =
  | { ok: true; userId: string; created: boolean }
  | { ok: false; code: "unverified" | "not_artist" }

/**
 * Finds or creates the artist for a Google profile:
 *  - already linked to this Google account → that login;
 *  - an artist with the same email → links Google to it;
 *  - the email belongs to an admin, venue or promoter → refused (they sign in with their password);
 *  - otherwise a new artist account, with a password nobody knows (they can only use Google).
 */
export function googleSignIn(p: GoogleProfile): SignInResult {
  if (!p.email_verified) return { ok: false, code: "unverified" }
  const linked = get<{ id: string; role: string }>("SELECT id, role FROM users WHERE google_sub = ?", p.sub)
  if (linked) return linked.role === "artist" ? { ok: true, userId: linked.id, created: false } : { ok: false, code: "not_artist" }

  const byEmail = get<{ id: string; role: string; avatar_url: string | null }>(
    "SELECT id, role, avatar_url FROM users WHERE email = ?",
    p.email,
  )
  if (byEmail) {
    if (byEmail.role !== "artist") return { ok: false, code: "not_artist" }
    run("UPDATE users SET google_sub = ?, avatar_url = COALESCE(avatar_url, ?) WHERE id = ?", p.sub, p.picture ?? null, byEmail.id)
    return { ok: true, userId: byEmail.id, created: false }
  }

  const id = crypto.randomUUID()
  const name = (p.name?.trim() || p.email.split("@")[0]).slice(0, 120)
  run(
    `INSERT INTO users (id, name, email, role, avatar_url, google_sub, password_hash)
     VALUES (?, ?, ?, 'artist', ?, ?, ?)`,
    id,
    name,
    p.email,
    p.picture ?? null,
    p.sub,
    // Not a valid scrypt hash, so no password ever matches it.
    `google$${crypto.randomBytes(16).toString("hex")}`,
  )
  return { ok: true, userId: id, created: true }
}

export type LinkResult = { ok: true } | { ok: false; code: "unverified" | "in_use" }

// What an artist account can own. An account with none of it, made by Google sign-in, is a leftover.
const OWNED = [
  "SELECT 1 FROM events WHERE artist_id = ? OR created_by = ?",
  "SELECT 1 FROM artist_transactions WHERE artist_id = ?",
  "SELECT 1 FROM gateway_payments WHERE artist_id = ?",
  "SELECT 1 FROM gig_invoices WHERE artist_id = ?",
  "SELECT 1 FROM booking_jobs WHERE artist_id = ?",
  "SELECT 1 FROM artist_blocks WHERE artist_id = ?",
  "SELECT 1 FROM artist_follows WHERE artist_id = ?",
  "SELECT 1 FROM booking_enquiries WHERE artist_id = ?",
  "SELECT 1 FROM artist_playlists WHERE artist_id = ?",
]

/** True for an artist account that Google sign-in created and nobody has used: no password, shows, money, details or playlists. */
function isUnusedGoogleAccount(userId: string) {
  const u = get<{ role: string; password_hash: string; upi_id: string | null; account_number: string | null; kyc_status: string | null }>(
    "SELECT role, password_hash, upi_id, account_number, kyc_status FROM users WHERE id = ?",
    userId,
  )
  if (!u || u.role !== "artist" || !u.password_hash.startsWith("google$")) return false
  if (u.upi_id || u.account_number || (u.kyc_status && u.kyc_status !== "none")) return false
  return !OWNED.some((sql) => get(sql, ...Array((sql.match(/\?/g) || []).length).fill(userId)))
}

/**
 * Connects a Google account to the artist who is signed in, so they can use "Continue with Google"
 * from then on. Their email, password and everything they own stay as they are.
 *
 * If that Google account already opened its own artist account by signing in before connecting, and
 * that account was never used, it is removed so the Google account can point here instead. A Google
 * account that belongs to a login someone has used is refused.
 */
export function linkGoogle(userId: string, p: GoogleProfile): LinkResult {
  if (!p.email_verified) return { ok: false, code: "unverified" }
  return transaction(() => {
    const holder = get<{ id: string }>("SELECT id FROM users WHERE google_sub = ?", p.sub)
    if (holder && holder.id !== userId) {
      if (!isUnusedGoogleAccount(holder.id)) return { ok: false as const, code: "in_use" as const }
      run("DELETE FROM users WHERE id = ?", holder.id)
    }
    run("UPDATE users SET google_sub = ?, avatar_url = COALESCE(avatar_url, ?) WHERE id = ?", p.sub, p.picture ?? null, userId)
    return { ok: true as const }
  })
}
