import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { get, run } from "@/lib/server/db"
import { createSession, hashPassword } from "@/lib/server/auth"
import { normalizeInstagramHandle } from "@/lib/server/format"

// Self sign-up is for artists only. Venue and promoter logins are made by the Muse-ing team in admin,
// so nobody can open a venue portal (or a promoter code) on their own.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}))
  const name = String(b.name ?? "").trim().slice(0, 120)
  const email = String(b.email ?? "").trim().toLowerCase()
  const phone = String(b.phone ?? "").trim() || null
  const password = String(b.password ?? "")
  const instagramHandle = normalizeInstagramHandle(b.instagram_handle)

  if (!name || !/^\S+@\S+\.\S+$/.test(email)) {
    return NextResponse.json({ error: "A name and valid email are required." }, { status: 400 })
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 })
  }
  if (get("SELECT 1 FROM users WHERE email = ?", email)) {
    return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 })
  }

  const id = crypto.randomUUID()
  run(
    `INSERT INTO users (id, name, email, phone, role, instagram_handle, password_hash)
     VALUES (?, ?, ?, ?, 'artist', ?, ?)`,
    id,
    name,
    email,
    phone,
    instagramHandle,
    hashPassword(password),
  )
  await createSession(id)
  return NextResponse.json({ role: "artist" })
}
