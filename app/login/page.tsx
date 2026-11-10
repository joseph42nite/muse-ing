import { googleEnabled } from "@/lib/server/google"
import LoginForm from "./login-form"

// Read the Google keys per request, so adding them on the server needs no rebuild.
export const dynamic = "force-dynamic"

// Server side only so the page knows whether Google sign-in is configured.
export default function LoginPage() {
  return <LoginForm googleEnabled={googleEnabled()} />
}
