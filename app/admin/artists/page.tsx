"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { CalendarPlus, Check, ExternalLink, Link2, Pencil, Plus } from "lucide-react"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { dateTime, inr, useAdminData } from "../use-admin-data"
import { AccountDialog, type EditableAccount } from "../account-dialog"
import { EventDialog } from "../event-dialog"
import { adminWrite, Notice } from "../admin-form"
import { ArtistPaymentsDialog } from "../artist-payments-dialog"
import { KYC_LABEL, KycDialog, cashfreeState } from "../kyc-dialog"
import { Button, buttonClass } from "@/components/button"

interface Bucket {
  count: number
  amount: number
}
interface Payments {
  gigs: number
  paid: Bucket
  due: Bucket
  due_now: Bucket
  average_fee: number | null
  reliability: number | null
  status: string
}

interface ArtistRow extends EditableAccount {
  category: string | null
  city: string | null
  average_fee: number | null
  payment_status: string | null
  amount_pending: number | null
  account_number: string | null
  upi_id: string | null
  bank_details: string | null
  payout_complete: boolean
  gigs_total: number
  gigs_upcoming: number
  next_gig: string | null
  earnings: number
  tips_owed: number
  payments: Payments | null
  kyc_status: "none" | "submitted" | "approved" | "rejected"
  kyc_submitted_at: string | null
  cashfree_vendor_status: string | null
  cashfree_vendor_note: string | null
  commission_percent: number | null
  setup: { done: number; total: number; missing: string[] }
  slug: string | null
  site_listed: number | null
}

// The public site, not the admin host this page runs on: links are for venues and clients.
const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""
const bookingLink = (slug: string) => `${SITE || window.location.origin}/artists/${slug}`

/** Copy and open buttons for the artist's public booking page, to send to a venue or client. */
function BookingLink({ artist }: { artist: ArtistRow }) {
  const [copied, setCopied] = useState(false)
  if (!artist.slug) return null
  if (artist.site_listed === 0)
    return (
      <span className="micro text-[8.5px]! text-[#F4EFE6]/70" title="Their page is hidden. Set “On the website” to “Shown” in Edit to share it.">
        Page hidden
      </span>
    )
  const slug = artist.slug
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bookingLink(slug))
    } catch {
      window.prompt("Copy this link:", bookingLink(slug))
      return
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }
  const btn = "inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-[14px] text-[#F4EFE6]/70 transition hover:border-white/25 hover:text-[#F4EFE6]"
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" onClick={copy} className={btn} title={`Copy ${bookingLink(slug)}`} aria-label={`Copy ${artist.name}'s booking link`}>
        {copied ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
        {copied ? "Copied" : "Copy link"}
      </button>
      <a href={`${SITE}/artists/${slug}`} target="_blank" rel="noreferrer" className={btn} title="Open their page" aria-label={`Open ${artist.name}'s page`}>
        <ExternalLink className="h-3 w-3" />
      </a>
    </span>
  )
}

// useSearchParams (?q= from an activity toast) needs a Suspense boundary.
export default function ArtistsPage() {
  return (
    <Suspense fallback={<p className="micro text-[#F4EFE6]/78">Loading…</p>}>
      <Artists />
    </Suspense>
  )
}

function Artists() {
  const params = useSearchParams()
  const { data, error, loading, reload } = useAdminData<ArtistRow[]>("/api/admin/artists")
  const [editing, setEditing] = useState<ArtistRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [booking, setBooking] = useState<ArtistRow | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [paying, setPaying] = useState<ArtistRow | null>(null)
  const [reviewing, setReviewing] = useState<string | null>(null)
  const linked = params.get("q") ?? ""
  const [q, setQ] = useState(linked)
  // A toast clicked while this page is already open changes ?q= without remounting it.
  useEffect(() => setQ(linked), [linked])
  const [onlyIncomplete, setOnlyIncomplete] = useState(false)
  const toReview = (data ?? []).filter((a) => a.kyc_status === "submitted").length
  const incomplete = (data ?? []).filter((a) => a.setup.missing.length).length
  const rows = useMemo(() => {
    if (!data) return null
    const pool = onlyIncomplete ? data.filter((a) => a.setup.missing.length) : data
    const needle = q.trim().toLowerCase().replace(/^@/, "")
    if (!needle) return pool
    const digits = needle.replace(/\D/g, "")
    return pool.filter(
      (a) =>
        [a.name, a.email, a.instagram_handle, a.category, a.city].some((s) => s?.toLowerCase().includes(needle)) ||
        (digits.length >= 3 && a.phone?.replace(/\D/g, "").includes(digits)),
    )
  }, [data, q, onlyIncomplete])

  const payOutTips = async (a: ArtistRow) => {
    if (!window.confirm(`Mark ${inr(a.tips_owed)} of tips and dedications as paid out to ${a.name}?`)) return
    try {
      await adminWrite(`/api/admin/artists/${encodeURIComponent(a.id)}/tip-payout`, "POST")
      setNotice(`Marked ${inr(a.tips_owed)} as paid out to ${a.name}.`)
      reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn't mark the payout.")
    }
  }

  const columns: Column<ArtistRow>[] = [
    {
      header: "Artist",
      cell: (a) => (
        <div>
          <p className="font-medium">{a.name}</p>
          <p className="max-w-[240px] truncate text-[14px] text-[#F4EFE6]/78">
            {[a.category, a.city].filter(Boolean).join(" · ") || a.instagram_handle || a.email}
          </p>
          {a.phone && <p className="text-[14px] text-[#F4EFE6]/78">{a.phone}</p>}
          <div className="mt-1.5">
            <BookingLink artist={a} />
          </div>
        </div>
      ),
    },
    {
      header: "Setup",
      cell: (a) => {
        const { done, total, missing } = a.setup
        if (!missing.length) return <span className="text-[14px] text-[#F4EFE6]/75">Complete</span>
        return (
          <div title={`Still to do: ${missing.join(", ")}`} className="max-w-[200px]">
            <span className={"block text-[15px] " + (done < total / 2 ? "text-[#ff7a7a]" : "text-[#ffc46b]")}>
              {done}/{total} done
            </span>
            <span className="block truncate text-[14px] text-[#F4EFE6]/78">Needs {missing.map((m) => (/^(KYC|Cashfree)/.test(m) ? m : m.toLowerCase())).join(", ")}</span>
          </div>
        )
      },
    },
    {
      header: "Fee",
      // Average of paid gigs, like Hyphening; the roster's usual fee until there are any.
      cell: (a) => {
        const fee = a.payments?.average_fee ?? a.average_fee
        return fee ? inr(fee) : <Muted>{null}</Muted>
      },
      className: "text-right",
    },
    {
      header: "Payments",
      cell: (a) => {
        const p = a.payments
        return (
          <button
            type="button"
            onClick={() => setPaying(a)}
            className="group -mx-2 rounded-lg px-2 py-1 text-left transition hover:bg-white/[0.06]"
            title="Change payment status"
          >
            {!p || !p.gigs ? (
              <span className="text-[14px] text-[#F4EFE6]/78">No paid gigs · open</span>
            ) : p.due.count ? (
              <>
                <span className="block text-[15px] text-[#ff7a7a]">{inr(p.due.amount)} due</span>
                <span className="block text-[14px] text-[#F4EFE6]/78">
                  {p.due_now.count ? `${inr(p.due_now.amount)} for ${p.due_now.count} played` : `${p.due.count} upcoming`} ·{" "}
                  {inr(p.paid.amount)} paid
                </span>
              </>
            ) : (
              <>
                <span className="block text-[15px]">All paid</span>
                <span className="block text-[14px] text-[#F4EFE6]/78">{inr(p.paid.amount)} over {p.paid.count} gigs</span>
              </>
            )}
            <span className="micro mt-0.5 block text-[#F4EFE6]/70 group-hover:text-[#F4EFE6]/70">Change status ▾</span>
          </button>
        )
      },
    },
    {
      header: "Bank",
      cell: (a) =>
        a.payout_complete ? (
          <span className="text-[14px] text-[#F4EFE6]/75">On file</span>
        ) : a.account_number || a.upi_id || a.bank_details ? (
          <span className="text-[14px] text-[#ffc46b]">Incomplete</span>
        ) : (
          <span className="text-[14px] text-[#ff7a7a]">Missing</span>
        ),
    },
    {
      header: "Verified",
      cell: (a) => (
        <button
          type="button"
          onClick={() => setReviewing(a.id)}
          data-testid={`kyc-${a.id}`}
          className={
            "micro rounded-full px-2.5 py-1 text-[9px]! " +
            (a.kyc_status === "approved"
              ? cashfreeState(a.cashfree_vendor_status, a.cashfree_vendor_note).tone === "bad"
                ? "border border-[#ff7a7a]/60 text-[#ff7a7a]"
                : "border border-[#F4EFE6]/25 text-[#F4EFE6]/75"
              : a.kyc_status === "submitted"
                ? "bg-[#D92323] text-white"
                : "border border-white/10 text-[#F4EFE6]/78")
          }
          title={a.kyc_status === "approved" ? `Cashfree: ${cashfreeState(a.cashfree_vendor_status, a.cashfree_vendor_note).label}` : undefined}
        >
          {KYC_LABEL[a.kyc_status] ?? "Not sent"}
          {a.kyc_status === "approved" && cashfreeState(a.cashfree_vendor_status, a.cashfree_vendor_note).tone === "bad" && " · Cashfree"}
        </button>
      ),
    },
    {
      header: "Next gig",
      cell: (a) =>
        a.next_gig ? (
          <span className="whitespace-nowrap">{dateTime(a.next_gig)}</span>
        ) : (
          <span className="text-[#F4EFE6]/70">Nothing booked</span>
        ),
    },
    {
      header: "Gigs",
      cell: (a) => (
        <span className="whitespace-nowrap">
          {a.gigs_upcoming} <span className="text-[#F4EFE6]/78">coming · {a.gigs_total} in all</span>
        </span>
      ),
    },
    {
      header: "Tips & dedications",
      className: "text-right",
      cell: (a) => (
        <div>
          <span className="block">{inr(a.earnings)}</span>
          {a.tips_owed > 0 && (
            <button
              type="button"
              onClick={() => payOutTips(a)}
              className="mt-0.5 text-[14px] text-[#ff7a7a] underline-offset-2 hover:underline"
              title="Mark their share of Cashfree-collected tips and dedications as paid"
            >
              {inr(a.tips_owed)} to pay out · Mark paid
            </button>
          )}
        </div>
      ),
    },
    {
      header: " ",
      className: "text-right",
      cell: (a) => (
        <div className="flex justify-end gap-1.5">
          <Link href={`/admin/schedule?artist=${encodeURIComponent(a.id)}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
            Schedule
          </Link>
          <Button variant="secondary" size="sm" onClick={() => setBooking(a)} aria-label={`Book ${a.name}`} title="Book a gig">
            <CalendarPlus className="h-3.5 w-3.5" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`} title="Edit">
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Artists"
        subtitle="Who's playing next, how busy each artist is and what the room has paid them."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add artist
          </Button>
        }
      />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {toReview > 0 && (
        <p className="rounded-xl border border-[#D92323]/30 bg-[#D92323]/10 p-3 text-[15px] text-[#ff9a9a]">
          {toReview} artist{toReview === 1 ? " is" : "s are"} waiting for verification. Open “To review” to check their PAN and bank details.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, phone, email, Instagram or city"
          aria-label="Search artists"
          className="admin-field w-full max-w-sm"
        />
        <label className="flex cursor-pointer items-center gap-2 text-[15px] text-[#F4EFE6]/75">
          <input type="checkbox" checked={onlyIncomplete} onChange={(e) => setOnlyIncomplete(e.target.checked)} className="h-4 w-4 accent-[#D92323]" />
          Only incomplete setups{data ? ` (${incomplete})` : ""}
        </label>
      </div>
      <AdminTable
        title="All artists"
        description={
          data && rows ? (q.trim() || onlyIncomplete ? `${rows.length} of ${data.length} artists` : `${data.length} artists`) : undefined
        }
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        empty={
          (q.trim() || onlyIncomplete) && data?.length
            ? q.trim()
              ? `No artists match “${q.trim()}”${onlyIncomplete ? " with an incomplete setup" : ""}.`
              : "Every artist's setup is complete."
            : "No artists yet. Add one, or they can sign up at /auth/sign-up."
        }
      />
      <AccountDialog
        kind="artist"
        open={adding || !!editing}
        account={editing}
        onClose={() => {
          setAdding(false)
          setEditing(null)
        }}
        onSaved={(m) => {
          setNotice(m)
          reload()
        }}
      />
      <KycDialog
        artistId={reviewing}
        onClose={() => setReviewing(null)}
        onChanged={(m) => {
          setNotice(m)
          reload()
        }}
      />
      <ArtistPaymentsDialog
        artist={paying}
        onClose={() => setPaying(null)}
        onChanged={() => void reload()}
      />
      <EventDialog
        open={!!booking}
        defaults={booking ? { artist_id: booking.id } : undefined}
        onClose={() => setBooking(null)}
        onSaved={() => {
          setNotice(`Gig added for ${booking?.name}.`)
          reload()
        }}
      />
    </div>
  )
}
