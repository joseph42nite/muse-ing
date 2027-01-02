"use client"

import { Download } from "lucide-react"
import { buttonClass } from "@/components/button"

/** A booking our team invoiced for the artist (lib/server/jobs.ts artistJobs). */
export interface ArtistJob {
  id: string
  number: string
  status: "active" | "cancelled"
  client: string
  event_date: string
  event_type: string | null
  venue: string | null
  city: string | null
  fee: number
  commission_percent: number
  commission: number
  commission_gst: number
  artist_gst: number
  tds: number
  artist_gets: number
  invoices: {
    id: string
    part: 1 | 2
    number: string
    amount: number
    gst: number
    due_on: string
    status: "unpaid" | "held" | "paid_out" | "refunded" | "void"
    received_at: string | null
    you_get: number
    paid_out_at: string | null
    payout_ref: string | null
    commission_invoice_number: string | null
  }[]
}

const rs = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "")

/** Every booking's money in full: what the client pays, our cut, what the artist gets, and where each half is. */
export function JobMoney({ jobs, company }: { jobs: ArtistJob[]; company: string }) {
  const where = (i: ArtistJob["invoices"][number]) =>
    ({
      unpaid: `Client hasn't paid yet, due ${day(i.due_on)}`,
      held: `Client paid ${day(i.received_at)}. ${company} is holding it for you`,
      paid_out: `Paid to you ${day(i.paid_out_at)}, ref ${i.payout_ref}`,
      refunded: "Refunded to the client",
      void: "Cancelled",
    })[i.status]
  return (
    <ul className="divide-y divide-white/10" data-testid="artist-jobs">
      {jobs.map((j) => {
        // Cancelled and refunded halves are out of the sums, so the lines always add up to what the artist gets.
        const fee = j.invoices.filter((i) => i.status !== "void" && i.status !== "refunded").reduce((n, i) => n + i.amount, 0)
        const lines: [string, string][] = [
          ["Client pays", rs(fee)],
          [`${company}'s commission (${j.commission_percent}%)`, `− ${rs(j.commission)}`],
          ...(j.commission_gst > 0 ? [["GST on the commission", `− ${rs(j.commission_gst)}`] as [string, string]] : []),
          ...(j.artist_gst > 0 ? [["Your GST, paid by the client", `+ ${rs(j.artist_gst)}`] as [string, string]] : []),
          ...(j.tds > 0 ? [["TDS the client deducted, on your PAN", `− ${rs(j.tds)}`] as [string, string]] : []),
        ]
        return (
          <li key={j.id} className="grid gap-5 py-5 first:pt-1 last:pb-1 lg:grid-cols-[1.2fr_1fr]">
            <div className="min-w-0">
              <p className="text-[16px] font-medium">{j.client}</p>
              <p className="mt-0.5 text-[14px] text-[#F4EFE6]/78">
                {[j.number, day(j.event_date), j.event_type, j.venue, j.city].filter(Boolean).join(" · ")}
              </p>
              {j.status === "cancelled" && <p className="mt-1 text-[14px] text-[#ff9a9a]">Cancelled</p>}
              <ul className="mt-4 space-y-3">
                {j.invoices.map((i) => (
                  <li key={i.id} className="flex items-start justify-between gap-4 text-[15px]">
                    <div className="min-w-0">
                      <p>
                        {i.part === 1 ? "First" : "Second"} 50%{i.status !== "void" && i.status !== "refunded" && ` · you get ${rs(i.you_get)}`}
                      </p>
                      <p className="text-[14px] text-[#F4EFE6]/78">{where(i)}</p>
                      {i.commission_invoice_number && (
                        <a href={`/api/job-invoices/${encodeURIComponent(i.id)}/pdf?our=commission`} className="inline-block py-1 text-[14px] underline underline-offset-4">
                          {company}&apos;s commission invoice
                        </a>
                      )}
                    </div>
                    {i.status !== "void" && (
                      <a
                        href={`/api/job-invoices/${encodeURIComponent(i.id)}/pdf`}
                        aria-label={`Download invoice ${i.number}`}
                        className={buttonClass({ variant: "secondary", size: "sm" }, "shrink-0")}
                      >
                        <Download className="h-3.5 w-3.5" /> PDF
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <dl className="space-y-2 self-start rounded-2xl border border-white/10 p-4 text-[15px]">
              {lines.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt className="text-[#F4EFE6]/85">{k}</dt>
                  <dd className="whitespace-nowrap tabular-nums">{v}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-white/15 pt-2 font-semibold">
                <dt>You get</dt>
                <dd className="whitespace-nowrap tabular-nums">{rs(j.artist_gets)}</dd>
              </div>
            </dl>
          </li>
        )
      })}
    </ul>
  )
}
