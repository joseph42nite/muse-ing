// Where each kind of account lands after signing in. Safe to import from client and server code.
const HOME: Record<string, string> = {
  artist: "/artist",
  admin: "/admin",
  enquiries: "/admin/inquiries",
  promoter: "/promoter",
  venue: "/venue",
}

export const homeFor = (role: string | null | undefined) => HOME[role ?? ""] ?? "/artist"
