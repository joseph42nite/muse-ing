"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { shortDate, useAdminData } from "../use-admin-data"
import { AccountDialog, type EditableAccount } from "../account-dialog"
import { Notice } from "../admin-form"
import { Button } from "@/components/button"

interface VenueRow extends EditableAccount {
  created_at: string
  city: string | null
  poc_name: string | null
  poc_phone: string | null
  events_hosted: number
  events_upcoming: number
  subscription: {
    state: "free" | "active" | "due_soon" | "grace" | "locked"
    amount: number
    period: "monthly" | "quarterly" | "yearly"
    total: number
    paid_until: string | null
    grace_ends: string | null
  }
}

const per = { monthly: "mo", quarterly: "qtr", yearly: "yr" } as const
const day = (d: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—"

function Plan({ s }: { s: VenueRow["subscription"] }) {
  if (s.state === "free") return <span className="text-[#F4EFE6]/60">Free</span>
  const tone =
    s.state === "locked" ? "text-[#ff9a9a]" : s.state === "grace" || s.state === "due_soon" ? "text-[#F4EFE6]" : "text-[#F4EFE6]/80"
  const line =
    s.state === "locked"
      ? `Locked since ${day(s.grace_ends)}`
      : s.state === "grace"
        ? `Overdue · locks after ${day(s.grace_ends)}`
        : `Paid until ${day(s.paid_until)}`
  return (
    <div>
      <p>
        ₹{s.amount.toLocaleString("en-IN")}/{per[s.period]}
      </p>
      <p className={`text-[11px] ${tone}`}>{line}</p>
    </div>
  )
}

const columns: Column<VenueRow>[] = [
  {
    header: "Venue",
    cell: (v) => (
      <div>
        <p className="font-medium">{v.name}</p>
        <p className="text-[11px] text-[#F4EFE6]/45">{v.city ?? "—"}</p>
      </div>
    ),
  },
  {
    header: "Contact",
    cell: (v) =>
      v.poc_name || v.poc_phone || v.phone ? (
        <div>
          <p>{v.poc_name ?? "—"}</p>
          <p className="text-[11px] text-[#F4EFE6]/45">{v.poc_phone ?? v.phone}</p>
        </div>
      ) : (
        <Muted>{null}</Muted>
      ),
  },
  { header: "Login", cell: (v) => <span className="text-[13px]">{v.email}</span> },
  { header: "Portal", cell: (v) => <Plan s={v.subscription} /> },
  { header: "Upcoming", cell: (v) => v.events_upcoming, className: "text-right" },
  { header: "All gigs", cell: (v) => v.events_hosted, className: "text-right" },
  { header: "Added", cell: (v) => shortDate(v.created_at) },
]

export default function VenuesPage() {
  const { data, error, loading, reload } = useAdminData<VenueRow[]>("/api/admin/venues")
  const [editing, setEditing] = useState<VenueRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <div className="space-y-6">
      <PageHeader
        title="Venues"
        subtitle="Venues sign in at muse-ing.in/login (Venue tab) for their gigs, door list and billing. Click a row to edit details, set the portal price (0 = free) or a password."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add venue
          </Button>
        }
      />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      <AdminTable
        title="All venues"
        description={data ? `${data.length} venues` : undefined}
        columns={columns}
        rows={data}
        loading={loading}
        error={error}
        empty="No venues yet."
        onRowClick={setEditing}
      />
      <AccountDialog
        kind="venue"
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
    </div>
  )
}
