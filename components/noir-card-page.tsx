import type React from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The red-to-black page with one card in the middle and the folded "M-" behind it: sign in, sign up
 * and the artist's first steps (payout details, verification).
 */
export function NoirCardPage({
  children,
  width = "max-w-[440px]",
  pad = "py-10",
  backHref,
  testId,
}: {
  children: React.ReactNode
  /** Tailwind max-width class for the card. */
  width?: string
  /** Tailwind vertical padding class for the page. */
  pad?: string
  /** Shows a "Muse-ing" link back to this address in the top corner. */
  backHref?: string
  testId?: string
}) {
  return (
    <div
      className={cn(
        "artist-clear relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(120%_80%_at_50%_0%,#5a0910_0%,#1a0507_55%,#070709_100%)] px-5 text-[#F4EFE6]",
        pad,
      )}
    >
      <p aria-hidden className="title-x pointer-events-none absolute -bottom-[4vw] left-1/2 -translate-x-1/2 select-none whitespace-nowrap text-[42vw] leading-[0.8] opacity-[0.05]">
        M-
      </p>

      {backHref && (
        <Link
          href={backHref}
          className="micro absolute left-5 top-6 flex items-center gap-1.5 text-[#F4EFE6]/85 transition hover:text-white sm:left-8 sm:top-8"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Muse-ing
        </Link>
      )}

      <div className={cn("card-noir relative z-10 w-full px-6 py-9 sm:px-10 sm:py-11", width)} data-testid={testId}>
        <div className="dots">
          <i />
        </div>
        {children}
      </div>
    </div>
  )
}
