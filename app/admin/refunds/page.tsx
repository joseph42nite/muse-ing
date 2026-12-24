"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { CheckCircle, XCircle, CreditCard } from "lucide-react"
import { AdminTable, PageHeader, StatusBadge, type Column } from "../admin-table"
import { inr, shortDate, useAdminData } from "../use-admin-data"
import { Button } from "@/components/button"

interface RefundRow {
  id: string
  booking_id: string
  user_email: string
  reason: string | null
  status: "pending" | "approved" | "rejected" | "refunded"
  admin_notes: string | null
  created_at: string
  booker_name: string
  booker_phone: string
  amount: number
  /** What to send back: the ticket price less any late cancellation fee. Null for requests from before fees. */
  refund_amount: number | null
  cancel_fee: number
  gateway_fee: number
  payment_status: string
  payment_link_id: string | null
  event_title: string | null
  /** Paid by cash, UPI or bank, so Cashfree has nothing to send back. */
  by_hand: number
  door_paid_to: "venue" | "company" | null
  gig_deleted: number
  /** Cashfree's word for a refund it was sent: SUCCESS, PENDING, ONHOLD… */
  gateway_status: string | null
}

type Action = "send" | "reject" | "refund"

const COPY: Record<Action, { title: string; body: string; button: string }> = {
  send: {
    title: "Send this refund?",
    body: "Cashfree sends the money back to how they paid. The ticket goes back on sale and the guest is emailed. It can't be undone.",
    button: "Send refund",
  },
  reject: { title: "Reject refund request?", body: "The request is closed as rejected, the ticket works at the door again, and the guest is emailed.", button: "Reject" },
  refund: {
    title: "Mark as refunded?",
    body: "Only do this once you have given the money back yourself. The ticket goes back on sale and the guest is emailed.",
    button: "Mark refunded",
  },
}

/** Where the money is, when the status alone doesn't say. */
function refundNote(r: RefundRow): string | null {
  if (r.status === "pending" || r.status === "approved") {
    if (r.by_hand) return `Paid by hand${r.door_paid_to === "venue" ? " to the venue" : ""}. Give it back yourself.`
    return r.gateway_status === "CANCELLED" || r.gateway_status === "REJECTED" ? "Cashfree turned it down. Try again." : null
  }
  if (r.status !== "refunded" || !r.gateway_status || r.gateway_status === "SUCCESS") return null
  return r.gateway_status === "ONHOLD" ? "On hold at Cashfree. Check your balance there." : "On its way from Cashfree."
}

export default function RefundsPage() {
  const { data, error, loading, reload } = useAdminData<RefundRow[]>("/api/admin/refunds")
  const [selected, setSelected] = useState<RefundRow | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [notes, setNotes] = useState("")
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const open = (row: RefundRow, a: Action) => {
    setSelected(row)
    setAction(a)
    setNotes(row.admin_notes ?? "")
    setActionError(null)
  }
  const close = () => {
    setSelected(null)
    setAction(null)
  }

  const confirm = async () => {
    if (!selected || !action) return
    setSaving(true)
    setActionError(null)
    try {
      const res = await fetch(`/api/admin/refunds/${encodeURIComponent(selected.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, notes }),
      })
      if (res.status === 401 || res.status === 403) {
        window.location.href = "/login"
        return
      }
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`)
      close()
      await reload()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const columns: Column<RefundRow>[] = [
    {
      header: "Requested by",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.booker_name}</div>
          <div className="text-[14px] text-muted-foreground">{r.user_email}</div>
        </div>
      ),
    },
    { header: "Event", cell: (r) => r.event_title ?? "—" },
    {
      header: "Refund",
      cell: (r) => (
        <div>
          <div className="font-semibold">{inr(r.refund_amount ?? r.amount)}</div>
          {r.cancel_fee > 0 && <div className="text-[14px] text-muted-foreground">{inr(r.amount)} less {inr(r.cancel_fee)} late fee</div>}
        </div>
      ),
    },
    {
      header: "Status",
      cell: (r) => (
        <div>
          <StatusBadge status={r.status} />
          {refundNote(r) && <div className="mt-1 w-[14rem] whitespace-normal text-[14px] text-muted-foreground">{refundNote(r)}</div>}
        </div>
      ),
    },
    {
      header: "Reason",
      cell: (r) => (
        <div className="max-w-xs text-[15px]">
          <div className="text-muted-foreground">{r.reason || "—"}</div>
          {r.admin_notes && <div className="text-[14px] mt-1">Note: {r.admin_notes}</div>}
        </div>
      ),
    },
    { header: "Date", cell: (r) => <span className="text-[15px] text-muted-foreground">{shortDate(r.created_at)}</span> },
    {
      header: "Actions",
      className: "text-right",
      cell: (r) => (
        <div className="flex gap-2 justify-end">
          {(r.status === "pending" || r.status === "approved") && !r.by_hand && (
            <Button size="sm" onClick={() => open(r, "send")}>
              <CreditCard className="h-3.5 w-3.5" />
              Refund
            </Button>
          )}
          {(r.status === "pending" || r.status === "approved") && !r.gig_deleted && (
            <Button variant="secondary" size="sm" className="border-[#D92323]/50! text-[#ff7a7a]!" onClick={() => open(r, "reject")}>
              <XCircle className="h-3.5 w-3.5" />
              Reject
            </Button>
          )}
          {r.status === "approved" && (
            <Button variant={r.by_hand ? "primary" : "secondary"} size="sm" onClick={() => open(r, "refund")}>
              <CheckCircle className="h-3.5 w-3.5" />
              Mark refunded
            </Button>
          )}
        </div>
      ),
    },
  ]

  const copy = action ? COPY[action] : null

  return (
    <div className="space-y-6">
      <PageHeader title="Refund requests" subtitle="Review and process refund requests from ticket buyers" />
      <AdminTable
        title="All refund requests"
        description="Pending first"
        columns={columns}
        rows={data}
        loading={loading}
        error={error}
        empty="No refund requests."
      />

      <Dialog open={!!selected} onOpenChange={(o) => !o && close()}>
        <DialogContent className="bg-card border-border">
          <DialogHeader>
            <DialogTitle className="title-x text-[24px]">{copy?.title}</DialogTitle>
            <DialogDescription className="text-muted-foreground">{copy?.body}</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[15px] text-muted-foreground">Booked by</p>
                  <p className="font-semibold text-foreground">{selected.booker_name}</p>
                </div>
                <div>
                  <p className="text-[15px] text-muted-foreground">Refund</p>
                  <p className="font-semibold text-foreground">{inr(selected.refund_amount ?? selected.amount)}</p>
                  <p className="text-[14px] text-muted-foreground">
                    Ticket price {inr(selected.amount)}
                    {selected.cancel_fee > 0 && <>, late fee {inr(selected.cancel_fee)} kept</>}
                    {selected.gateway_fee > 0 && (
                      <>
                        . Processing fee {inr(selected.gateway_fee)} {(selected.refund_amount ?? 0) > selected.amount ? "included" : "not refunded"}
                      </>
                    )}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[15px] text-muted-foreground">Event</p>
                  <p className="font-semibold text-foreground">{selected.event_title ?? "—"}</p>
                </div>
                {selected.payment_link_id && (
                  <div className="col-span-2">
                    <p className="text-[15px] text-muted-foreground">Cashfree link</p>
                    <p className="font-mono text-[15px] text-foreground">{selected.payment_link_id}</p>
                  </div>
                )}
              </div>
              <div>
                <Label htmlFor="admin-notes" className="text-foreground">
                  Admin notes
                </Label>
                <Textarea
                  id="admin-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="bg-input border-border text-foreground mt-1"
                  rows={3}
                  placeholder="Optional"
                />
              </div>
              {actionError && <p className="text-[15px] text-[#ff7a7a]">{actionError}</p>}
            </div>
          )}
          <div className="flex gap-3 justify-end">
            <Button variant="secondary" size="sm" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button variant={action === "reject" ? "danger" : "primary"} size="sm" onClick={confirm} disabled={saving}>
              {saving ? "Saving…" : copy?.button}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
