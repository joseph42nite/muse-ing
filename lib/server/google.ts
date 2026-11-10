// "Continue with Google" for artists: the OAuth 2.0 authorization-code flow, no SDK.
// Docs: https://developers.google.com/identity/protocols/oauth2/web-server
//
// /api/auth/google sends the visitor to Google with a one-time state cookie; Google sends them back to
// /api/auth/google/callback, which swaps the code for tokens server to server, reads the verified
// profile and signs them in (googleSignIn below), creating an artist account the first time.
import crypto from "node:crypto"
import { get, run } from "./db"

export const STATE_COOKIE = "muse_google_state"
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

/** Google is offered only once both keys are set (Google Cloud console → APIs & Services → Credentials). */
export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)

/** Must match an "Authorised redirect URI" on the OAuth client exactly. */
export function redirectUri(origin: string) {
  return process.env.GOOGLE_REDIRECT_URI || `${process.env.NEXT_PUBLIC_SITE_URL || origin}/api/auth/google/callback`
}

export function authUrl(state: string, origin: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  })
  return `${AUTH_URL}?${q}`
}

export const newState = () => crypto.randomBytes(24).toString("base64url")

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
export async function fetchProfile(code: string, origin: string): Promise<GoogleProfile> {
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri(origin),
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
