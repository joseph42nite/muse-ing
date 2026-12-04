import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/server/auth"
import { googleEnabled } from "@/lib/server/google"
import { homeFor } from "@/lib/roles"
import SignUpForm from "./signup-form"

// Read the Google keys per request, so adding them on the server needs no rebuild.
export const dynamic = "force-dynamic"

export default async function SignUpPage() {
  // Already signed in: straight to their dashboard.
  const user = await getSessionUser()
  if (user) redirect(homeFor(user.role))
  return <SignUpForm googleEnabled={googleEnabled()} />
}
