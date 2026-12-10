import crypto from "node:crypto"
import { cookies } from "next/headers"
import { get, run } from "./db"

export const SESSION_COOKIE = "muse_session"
const SESSION_DAYS = 14

/**
 * "enquiries" is an admin login limited to Admin → Enquiries (users.admin_access = 'enquiries'). It's
 * stored as an admin row but never reported as "admin", so every requireRole("admin") check refuses it.
 */
export type Role = "promoter" | "venue" | "admin" | "artist" | "enquiries"

/** The role a users row signs in as. */
export const ROLE_SQL = "CASE WHEN u.role = 'admin' AND u.admin_access = 'enquiries' THEN 'enquiries' ELSE u.role END"
export interface SessionUser {
  id: string
  name: string
  email: string
  phone: string | null
  role: Role
  promoter_code: string | null
  instagram_handle?: string | null
  avatar_url?: string | null
  bio?: string | null
  /** Set when a venue company signed in: the session can switch between its venues. */
  company_id?: string | null
}

export { hashPassword, verifyPassword } from "./password"

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")

export async function createSession(userId: string, companyId: string | null = null) {
  const token = crypto.randomBytes(32).toString("base64url")
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3)
  run(
    "INSERT INTO sessions (token_hash, user_id, expires_at, company_id) VALUES (?, ?, ?, ?)",
    sha(token),
    userId,
    expires.toISOString(),
    companyId,
  )
  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  })
}

export async function destroySession() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token) run("DELETE FROM sessions WHERE token_hash = ?", sha(token))
  jar.delete(SESSION_COOKIE)
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null
  const row = get<SessionUser & { expires_at: string }>(
    `SELECT u.id, u.name, u.email, u.phone, ${ROLE_SQL} AS role, u.promoter_code, u.instagram_handle, u.avatar_url, u.bio, s.company_id, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    sha(token),
  )
  if (!row) return null
  if (new Date(row.expires_at).getTime() < Date.now()) {
    run("DELETE FROM sessions WHERE token_hash = ?", sha(token))
    return null
  }
  const { expires_at: _e, ...user } = row
  return user
}

/**
 * Moves a company's session to another of its venues. Only for sessions a company signed in to, and only
 * to venues that are still under that company.
 */
export async function switchVenue(venueId: string): Promise<boolean> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return false
  const s = get<{ company_id: string | null }>("SELECT company_id FROM sessions WHERE token_hash = ?", sha(token))
  if (!s?.company_id) return false
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'venue' AND company_id = ?", venueId, s.company_id)) return false
  run("UPDATE sessions SET user_id = ? WHERE token_hash = ?", venueId, sha(token))
  return true
}

/** Returns the signed-in user if their role is allowed, else null. */
export async function requireRole(...roles: Role[]): Promise<SessionUser | null> {
  const user = await getSessionUser()
  return user && roles.includes(user.role) ? user : null
}

export const unauthorized = () => Response.json({ error: "Not signed in." }, { status: 401 })
export const forbidden = () => Response.json({ error: "Not allowed." }, { status: 403 })
