import type React from "react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireRole } from "@/lib/server/auth"
import PromoterShell from "./promoter-shell"

export const metadata: Metadata = { title: "Promoter | Muse-ing", robots: { index: false, follow: false } }

// Sends signed-out visitors and other roles to /login on first load, like the admin and venue portals.
// Layouts don't re-run on client navigation, so the real gate is still the API routes, which return 403.
export default async function PromoterLayout({ children }: { children: React.ReactNode }) {
  if (!(await requireRole("promoter", "admin"))) redirect("/login")
  return <PromoterShell>{children}</PromoterShell>
}
