import type React from "react"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { requireRole } from "@/lib/server/auth"
import { adminMenuCounts } from "@/lib/server/admin"
import { ENQUIRIES_PAGES } from "@/lib/enquiries-access"
import AdminShell from "./admin-shell"

export const metadata: Metadata = { title: "Admin | Muse-ing", robots: { index: false, follow: false } }

// Sends signed-out users and non-admins to /login on first load. Layouts don't re-run on
// client navigation, so the real gate is the admin API routes, which return 403, and
// useAdminData, which redirects when they do.
// An Enquiries-only login has the pages in ENQUIRIES_PAGES, and is sent to Today from any other admin page (proxy.ts
// passes the path).
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("admin", "enquiries")
  if (!user) redirect("/login")
  if (user.role === "enquiries") {
    const path = (await headers()).get("x-muse-path")
    if (path && !ENQUIRIES_PAGES.includes(path)) redirect("/admin/today")
  }
  return (
    <AdminShell
      user={{ name: user.name, email: user.email }}
      access={user.role === "enquiries" ? "enquiries" : "full"}
      counts={adminMenuCounts()}
      since={new Date().toISOString()}
    >
      {children}
    </AdminShell>
  )
}
