import { googleEnabled } from "@/lib/server/google"
import SignUpForm from "./signup-form"

// Read the Google keys per request, so adding them on the server needs no rebuild.
export const dynamic = "force-dynamic"

export default function SignUpPage() {
  return <SignUpForm googleEnabled={googleEnabled()} />
}
