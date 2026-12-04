import { buttonClass } from "@/components/button"
/** "Continue with Google": a plain link, since the flow is a full-page redirect to Google and back. */
export function GoogleButton({ label = "Continue with Google" }: { label?: string }) {
  return (
    <a
      href="/api/auth/google"
      className={buttonClass({ variant: "secondary", block: true }, "gap-3")}
    >
      <svg aria-hidden viewBox="0 0 48 48" className="h-[18px] w-[18px]">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </a>
  )
}

/** "or" between the Google button and the email form. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-[#F4EFE6]/68" aria-hidden>
      <span className="h-px flex-1 bg-white/10" />
      <span className="micro">or with email</span>
      <span className="h-px flex-1 bg-white/10" />
    </div>
  )
}

/** What a ?error= code from the Google callback means, in words. */
export const GOOGLE_ERRORS: Record<string, string> = {
  google_unavailable: "Google sign-in isn't set up yet. Use your email and password for now.",
  google_cancelled: "Google sign-in was cancelled.",
  google_expired: "That sign-in took too long or was opened in another tab. Please try again.",
  google_failed: "Google sign-in didn't work. Please try again.",
  google_unverified: "Your Google email isn't verified, so we can't use it. Use email and password instead.",
  google_not_artist: "This email belongs to a venue or team login. Sign in with your email and password.",
}

/** What a ?google= code means on the artist portal, after connecting Google to an existing account. */
export const GOOGLE_LINK_NOTES: Record<string, { ok: boolean; text: string }> = {
  linked: { ok: true, text: "Google is connected. From now on you can sign in with Continue with Google." },
  unavailable: { ok: false, text: "Google sign-in isn't set up yet." },
  cancelled: { ok: false, text: "Connecting Google was cancelled." },
  expired: { ok: false, text: "That took too long or was opened in another tab. Please try again." },
  failed: { ok: false, text: "Connecting Google didn't work. Please try again." },
  unverified: { ok: false, text: "That Google email isn't verified, so we can't connect it." },
  in_use: { ok: false, text: "That Google account already signs in to another Muse-ing account. Ask the Muse-ing team to merge them." },
}
