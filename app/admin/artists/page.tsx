"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { CalendarPlus, Pencil, Plus } from "lucide-react"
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
}

export default function ArtistsPage() {
  const { data, error, loading, reload } = useAdminData<ArtistRow[]>("/api/admin/artists")
  const [editing, setEditing] = useState<ArtistRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [booking, setBooking] = useState<ArtistRow | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [paying, setPaying] = useState<ArtistRow | null>(null)
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const toReview = (data ?? []).filter((a) => a.kyc_status === "submitted").length
  const rows = useMemo(() => {
    if (!data) return null
    const needle = q.trim().toLowerCase().replace(/^@/, "")
    if (!needle) return data
    const digits = needle.replace(/\D/g, "")
    return data.filter(
      (a) =>
        [a.name, a.email, a.instagram_handle, a.category, a.city].some((s) => s?.toLowerCase().includes(needle)) ||
        (digits.length >= 3 && a.phone?.replace(/\D/g, "").includes(digits)),
    )
  }, [data, q])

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
          <p className="max-w-[220px] truncate text-[11px] text-[#F4EFE6]/45">
            {[a.category, a.city].filter(Boolean).join(" · ") || a.instagram_handle || a.email}
          </p>
        </div>
      ),
    },
    { header: "Phone", cell: (a) => <Muted>{a.phone}</Muted> },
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
              <span className="text-[12px] text-[#F4EFE6]/45">No paid gigs · open</span>
            ) : p.due.count ? (
              <>
                <span className="block text-[13px] text-[#ff7a7a]">{inr(p.due.amount)} due</span>
                <span className="block text-[11px] text-[#F4EFE6]/50">
                  {p.due_now.count ? `${inr(p.due_now.amount)} for ${p.due_now.count} played` : `${p.due.count} upcoming`} ·{" "}
                  {inr(p.paid.amount)} paid
                </span>
              </>
            ) : (
              <>
                <span className="block text-[13px]">All paid</span>
                <span className="block text-[11px] text-[#F4EFE6]/50">{inr(p.paid.amount)} over {p.paid.count} gigs</span>
              </>
            )}
            <span className="micro mt-0.5 block text-[#F4EFE6]/35 group-hover:text-[#F4EFE6]/70">Change status ▾</span>
          </button>
        )
      },
    },
    {
      header: "Bank",
      cell: (a) =>
        a.payout_complete ? (
          <span className="text-[12px] text-[#F4EFE6]/75">On file</span>
        ) : a.account_number || a.upi_id || a.bank_details ? (
          <span className="text-[12px] text-[#ffc46b]">Incomplete</span>
        ) : (
          <span className="text-[12px] text-[#ff7a7a]">Missing</span>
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
                : "border border-white/10 text-[#F4EFE6]/45")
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
          <span className="text-[#F4EFE6]/40">Nothing booked</span>
        ),
    },
    { header: "Upcoming", cell: (a) => a.gigs_upcoming, className: "text-right" },
    { header: "All gigs", cell: (a) => a.gigs_total, className: "text-right" },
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
              className="mt-0.5 text-[11px] text-[#ff7a7a] underline-offset-2 hover:underline"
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
        <p className="rounded-xl border border-[#D92323]/30 bg-[#D92323]/10 p-3 text-[13px] text-[#ff9a9a]">
          {toReview} artist{toReview === 1 ? " is" : "s are"} waiting for verification. Open “To review” to check their PAN and bank details.
        </p>
      )}
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search name, phone, email, Instagram or city"
        aria-label="Search artists"
        className="admin-field w-full max-w-sm"
      />
      <AdminTable
        title="All artists"
        description={
          data && rows ? (q.trim() ? `${rows.length} of ${data.length} artists` : `${data.length} artists`) : undefined
        }
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        empty={
          q.trim() && data?.length
            ? `No artists match “${q.trim()}”.`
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
