import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { QrSvg } from "@/components/qr-svg"
import { normalizeTicketCode, ticketByCode, ticketUrl } from "@/lib/server/booking-ticket"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Your ticket · Muse-ing", robots: { index: false, follow: false } }

const IST = "Asia/Kolkata"

// The ticket a guest's QR opens: show it at the door and the venue scans it (Venue → Gigs → Scan tickets).
export default async function TicketPage({ params }: { params: Promise<{ code: string }> }) {
  const code = normalizeTicketCode((await params).code)
  const t = ticketByCode(code)
  if (!t) notFound()
  const when = new Date(t.event.date).toLocaleString("en-IN", {
    timeZone: IST,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
  const headline = t.event.artist?.trim() || t.event.title
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#070709] px-4 py-10 text-[#F4EFE6]">
      <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-[#F4EFE6] text-[#14100a]">
        <div className="bg-[#6b0510] px-6 py-5 text-[#F4EFE6]">
          <p className="text-[11px] uppercase tracking-[0.2em] opacity-75">Muse-ing · Ticket</p>
          <h1 className="mt-2 text-[24px] font-semibold leading-tight">{headline}</h1>
          {t.event.title !== headline && <p className="mt-1 text-[14px] opacity-85">{t.event.title}</p>}
        </div>
        <div className="px-6 py-5">
          <p className="text-[15px]">
            {when} IST
            {t.event.venue && <span className="block text-[#14100a]/70">{t.event.venue}</span>}
          </p>
          <div className="mt-5 flex flex-col items-center">
            {t.cancel_state === "pending" || t.cancel_state === "approved" || t.cancel_state === "refunded" ? (
              <p className="rounded-2xl border border-[#7a1018]/30 px-4 py-6 text-center text-[15px] text-[#7a1018]">
                {t.cancel_state === "refunded" ? "This booking was cancelled and refunded" : "This booking was cancelled"}, so it
                can&apos;t be used for entry.
              </p>
            ) : t.paid ? (
              <QrSvg text={ticketUrl(t.code)} size={232} label={`Ticket ${t.code}`} />
            ) : (
              <p className="rounded-2xl border border-[#7a1018]/30 px-4 py-6 text-center text-[15px] text-[#7a1018]">
                This booking isn&apos;t paid yet, so it can&apos;t be used for entry.
              </p>
            )}
            <p className="mt-2 font-mono text-[18px] tracking-[0.2em]">{t.code}</p>
            {t.arrived_at && <p className="mt-1 text-[13px] text-[#14100a]/60">Checked in</p>}
          </div>
          <ul className="mt-5 divide-y divide-[#14100a]/10 border-t border-[#14100a]/10 text-[15px]">
            <li className="flex justify-between py-2">
              <span className="text-[#14100a]/60">Name</span>
              <span>{t.name}</span>
            </li>
            {t.lines.map((l) => (
              <li key={l.type_id} className="flex justify-between py-2">
                <span>{l.name}</span>
                <span>× {l.qty}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-[#14100a]/60">
            <span className="font-semibold text-[#14100a]">Take a screenshot of this ticket</span> and show it at the door: the venue
            scans it. Your phone number (ending {t.phone_last4}) works too.
          </p>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
            <Link href={`/events/${encodeURIComponent(t.event.id)}`} className="text-[#6b0510] underline-offset-2 hover:underline">
              Gig details
            </Link>
            <Link href={`/my-tickets?ticket=${encodeURIComponent(t.code)}`} className="text-[#6b0510] underline-offset-2 hover:underline">
              Cancel or manage booking
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}
