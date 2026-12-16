"use client"

import { useEffect, useState } from "react"
import { CheckCheck } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { adminWrite, ErrorNote } from "./admin-form"
import { inr, useAdminData } from "./use-admin-data"
import { FEE_STATUS_OPTIONS } from "./fee-status"
import { Button } from "@/components/button"

interface Gig {
  id: string
  title: string
  date: string
  venue_name: string | null
  location_name: string | null
  artist_fee: number | null
  advance_paid: number | null
  fee_status: string | null
  amount_due: number | null
  amount_due_gst: number | null
  gig_type: string | null
  /** One per part: a ticketed gig with a guarantee has the guarantee and the ticket sales. */
  breakdowns: Breakdown[]
}
interface Breakdown {
  kind: "fee" | "ticketed"
  guarantee: boolean
  gross: number
  tickets: number | null
  commission_percent: number
  commission: number
  commission_gst: number
  artist_gst: number
  tds_amount: number
  net_payout: number
  invoice_number: string | null
  invoice_status: "raised" | "venue_paid" | "settled" | null
}
interface Bucket {
  count: number
  amount: number
}
interface Summary {
  gigs: number
  played: number
  upcoming: number
  paid: Bucket
  due: Bucket
  due_now: Bucket
  total_fees: number
  average_fee: number | null
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
const played = (iso: string) => new Date(iso).getTime() <= Date.now()
const GST_PERCENT = 18
const gstOf = (amount: number) => Math.round(amount * GST_PERCENT) / 100
/** Rupees with paise when there are any (GST on a commission often has them). */
const rs = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const INVOICE_STATUS = { raised: "waiting on the venue", venue_paid: "ready to pay the artist", settled: "paid to the artist" } as const

/** Sales or fee, our commission and GST on it, and what the artist gets. */
function BreakdownLines({ b, paid }: { b: Breakdown; paid: boolean }) {
  const rows: [string, string, string?][] = [
    [b.kind === "ticketed" ? `Ticket sales${b.tickets != null ? ` (${b.tickets} sold)` : ""}` : b.guarantee ? "Guarantee, from the venue" : "Fee", rs(b.gross)],
    [`Our commission (${b.commission_percent}%)`, `− ${rs(b.commission)}`],
    [`GST on commission (${GST_PERCENT}%)`, b.commission_gst ? `− ${rs(b.commission_gst)}` : "none"],
  ]
  if (b.artist_gst) rows.push(["Artist's GST, from the venue", `+ ${rs(b.artist_gst)}`])
  if (b.tds_amount) rows.push(["TDS the venue deducted", `− ${rs(b.tds_amount)}`])
  return (
    <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px]" data-testid="payout-breakdown">
      {rows.map(([k, v]) => (
        <p key={k} className="flex justify-between gap-4 text-[#F4EFE6]/70">
          <span>{k}</span>
          <span className="tabular-nums">{v}</span>
        </p>
      ))}
      <p className="mt-1 flex justify-between gap-4 border-t border-white/10 pt-1 font-medium">
        <span>Artist gets</span>
        <span className="tabular-nums">{rs(b.net_payout)}</span>
      </p>
      <p className="mt-0.5 text-[11px] text-[#F4EFE6]/45">
        {b.invoice_number && b.invoice_status
          ? `Invoice ${b.invoice_number}, ${INVOICE_STATUS[b.invoice_status]}. Figures fixed.`
          : paid
            ? "Marked paid. Worked out from the ticket sales and the gig's commission."
            : `Estimate: fixed when the artist ${b.kind === "ticketed" ? "asks for payout" : b.guarantee ? "invoices the guarantee" : "raises the invoice"}.`}
      </p>
    </div>
  )
}

/** Every gig of one artist with a payment status dropdown on each. */
export function ArtistPaymentsDialog({
  artist,
  onClose,
  onChanged,
}: {
  artist: { id: string; name: string } | null
  onClose: () => void
  onChanged: () => void
}) {
  const url = artist ? `/api/admin/artists/${encodeURIComponent(artist.id)}/gigs` : ""
  return (
    <Dialog open={!!artist} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-2xl sm:p-8">
        <DialogHeader>
          <div className="dots">
            <i />
          </div>
          <DialogTitle className="title-x mt-3 text-[24px] sm:text-[28px]">{artist?.name ?? "Payments"}</DialogTitle>
          <DialogDescription className="fine text-[12.5px]!">
            Change a gig&apos;s status and it saves straight away. Due is the fee minus anything already paid. Amount due
            and GST are what the artist sees on their gig as what we&apos;ll pay them.
          </DialogDescription>
        </DialogHeader>
        {artist && <Body key={url} url={url} artistId={artist.id} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ url, artistId, onChanged }: { url: string; artistId: string; onChanged: () => void }) {
  const { data, error, reload } = useAdminData<{ gigs: Gig[]; summary: Summary | null }>(url)
  const [busy, setBusy] = useState<string | null>(null)
  const [fail, setFail] = useState<string | null>(null)
  const [advance, setAdvance] = useState<Record<string, string>>({})
  const [amountDue, setAmountDue] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!data) return
    setAdvance(Object.fromEntries(data.gigs.map((g) => [g.id, g.advance_paid ? String(g.advance_paid) : ""])))
    setAmountDue(Object.fromEntries(data.gigs.map((g) => [g.id, g.amount_due == null ? "" : String(g.amount_due)])))
  }, [data])

  const save = async (id: string, body: Record<string, unknown>) => {
    setBusy(id)
    setFail(null)
    try {
      await adminWrite(`/api/admin/events/${encodeURIComponent(id)}`, "PATCH", body)
      await reload()
      onChanged()
    } catch (e) {
      setFail(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const settle = async () => {
    if (!window.confirm("Mark these gigs as paid? Do this only after you have sent the money.")) return
    setBusy("all")
    setFail(null)
    try {
      const res = await adminWrite(`/api/admin/artists/${encodeURIComponent(artistId)}/settle`, "POST")
      const skipped = Number((res as { skipped?: number } | null)?.skipped ?? 0)
      if (skipped) setFail(`${skipped} gig${skipped === 1 ? " has" : "s have"} an open invoice and ${skipped === 1 ? "was" : "were"} left as is. Pay ${skipped === 1 ? "it" : "them"} from Invoices.`)
      await reload()
      onChanged()
    } catch (e) {
      setFail(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!data) return <p className="micro text-[#F4EFE6]/50">Loading…</p>
  const s = data.summary
  const gigs = [...data.gigs].reverse() // newest first

  return (
    <div className="mt-2 space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          { k: "Gigs", v: String(s?.gigs ?? 0), sub: `${s?.played ?? 0} played · ${s?.upcoming ?? 0} to come` },
          { k: "Paid", v: inr(s?.paid.amount), sub: `${s?.paid.count ?? 0} gigs` },
          { k: "Due now", v: inr(s?.due_now.amount), sub: `${s?.due_now.count ?? 0} played, unpaid`, alert: (s?.due_now.amount ?? 0) > 0 },
          { k: "Total due", v: inr(s?.due.amount), sub: `${s?.due.count ?? 0} gigs incl. upcoming` },
        ].map((t) => (
          <div key={t.k} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="micro text-[#F4EFE6]/50">{t.k}</p>
            <p className={`title-x mt-1.5 text-[18px] ${t.alert ? "text-[#ff7a7a]!" : ""}`}>{t.v}</p>
            <p className="mt-0.5 text-[11px] text-[#F4EFE6]/45">{t.sub}</p>
          </div>
        ))}
      </div>

      {(s?.due_now.count ?? 0) > 0 && (
        <Button size="sm" type="button" onClick={settle} disabled={!!busy}>
          <CheckCheck className="h-3.5 w-3.5" />
          {busy === "all" ? "Saving…" : `Mark ${s?.due_now.count} played gig${s?.due_now.count === 1 ? "" : "s"} paid`}
        </Button>
      )}
      {fail && <ErrorNote>{fail}</ErrorNote>}

      {!gigs.length ? (
        <p className="fine text-[13px]!">No gigs with a fee yet. Add the fee on the event to track it here.</p>
      ) : (
        <ul className="divide-y divide-white/[0.07] rounded-2xl border border-white/10">
          {gigs.map((g) => {
            const due = g.fee_status === "Paid" || g.fee_status === "Cancelled" ? 0 : Math.max(0, (g.artist_fee ?? 0) - (g.advance_paid ?? 0))
            return (
              <li key={g.id} className={`grid gap-3 px-4 py-3 sm:grid-cols-[1fr_auto] ${busy === g.id ? "opacity-60" : ""}`}>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">
                    {day(g.date)}
                    {!played(g.date) && <span className="micro ml-2 text-[#F4EFE6]/45">Upcoming</span>}
                  </p>
                  <p className="truncate text-[12px] text-[#F4EFE6]/55">{g.venue_name ?? g.location_name ?? g.title}</p>
                  <p className="mt-1 text-[12px] text-[#F4EFE6]/70">
                    {g.gig_type === "ticketed"
                      ? g.breakdowns.some((b) => b.kind === "ticketed")
                        ? "Ticketed"
                        : "Ticketed · no ticket sales entered yet"
                      : `Fee ${inr(g.artist_fee)}`}
                    {due > 0 && <span className="text-[#ff7a7a]"> · {inr(due)} due</span>}
                  </p>
                  {/* A fee gig paid outside invoices (older bookkeeping) has no record of the split, so none is shown. */}
                  {g.breakdowns
                    .filter((b) => b.kind === "ticketed" || b.guarantee || b.invoice_number || g.fee_status !== "Paid")
                    .map((b) => (
                      <BreakdownLines key={b.kind} b={b} paid={g.fee_status === "Paid"} />
                    ))}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label={`Amount due to the artist for ${day(g.date)}`}
                      placeholder="Amount due ₹"
                      className="admin-field w-32! py-1.5! text-[13px]"
                      value={amountDue[g.id] ?? ""}
                      disabled={!!busy}
                      onChange={(e) => setAmountDue((a) => ({ ...a, [g.id]: e.target.value }))}
                      onBlur={() => {
                        const v = amountDue[g.id] ?? ""
                        if (v !== (g.amount_due == null ? "" : String(g.amount_due))) void save(g.id, { amount_due: v })
                      }}
                    />
                    <label className="flex items-center gap-1.5 text-[12px] text-[#F4EFE6]/75">
                      <input
                        type="checkbox"
                        checked={g.amount_due_gst === 1}
                        disabled={!!busy}
                        onChange={(e) => void save(g.id, { amount_due_gst: e.target.checked })}
                      />
                      + {GST_PERCENT}% GST
                    </label>
                    {g.amount_due != null && (
                      <span className="text-[12px] text-[#F4EFE6]/70">
                        {g.amount_due_gst === 1
                          ? `GST ${inr(gstOf(g.amount_due))} · Total ${inr(g.amount_due + gstOf(g.amount_due))}`
                          : `Total ${inr(g.amount_due)}`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {g.fee_status === "Advance Paid" && (
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label="Paid so far"
                      placeholder="Paid so far ₹"
                      className="admin-field w-28! py-1.5! text-[13px]"
                      value={advance[g.id] ?? ""}
                      onChange={(e) => setAdvance((a) => ({ ...a, [g.id]: e.target.value }))}
                      onBlur={() => {
                        const v = advance[g.id] ?? ""
                        if (v !== (g.advance_paid ? String(g.advance_paid) : "")) void save(g.id, { advance_paid: v })
                      }}
                    />
                  )}
                  <select
                    aria-label={`Payment status for ${day(g.date)}`}
                    className="admin-field w-40! py-1.5! text-[13px]"
                    value={g.fee_status ?? "Pending"}
                    disabled={!!busy}
                    onChange={(e) => void save(g.id, { fee_status: e.target.value })}
                  >
                    {FEE_STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
