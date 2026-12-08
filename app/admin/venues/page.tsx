"use client"

import { useEffect, useState } from "react"
import { Building2, Plus } from "lucide-react"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { shortDate, useAdminData } from "../use-admin-data"
import { AccountDialog, type EditableAccount } from "../account-dialog"
import { Field, FormDialog, Notice, adminWrite } from "../admin-form"
import { Button } from "@/components/button"

interface VenueRow extends EditableAccount {
  created_at: string
  city: string | null
  poc_name: string | null
  poc_phone: string | null
  company_id: string | null
  company_name: string | null
  has_pin: number
  no_email: number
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
        <p className="text-[11px] text-[#F4EFE6]/45">
          {v.city ?? "—"}
          {v.company_name ? ` · ${v.company_name}` : ""}
        </p>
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
  {
    header: "Login",
    cell: (v) =>
      v.has_pin ? (
        <div>
          <p className="text-[13px]">{v.phone}</p>
          <p className="text-[11px] text-[#F4EFE6]/45">Phone + PIN</p>
        </div>
      ) : (
        <div>
          <p className="text-[13px]">{v.no_email ? "—" : v.email}</p>
          <p className="text-[11px] text-[#ff9a9a]">No PIN yet</p>
        </div>
      ),
  },
  { header: "Portal", cell: (v) => <Plan s={v.subscription} /> },
  { header: "Upcoming", cell: (v) => v.events_upcoming, className: "text-right" },
  { header: "All gigs", cell: (v) => v.events_hosted, className: "text-right" },
  { header: "Added", cell: (v) => shortDate(v.created_at) },
]

interface CompanyRow {
  id: string
  name: string
  phone: string | null
  poc_name: string | null
  notes: string | null
  has_pin: number
  venues: number
  venue_names: string | null
  gigs: number
  gigs_upcoming: number
  created_at: string
}

const companyColumns: Column<CompanyRow>[] = [
  {
    header: "Company",
    cell: (c) => (
      <div>
        <p className="font-medium">{c.name}</p>
        <p className="text-[11px] text-[#F4EFE6]/45">{c.poc_name ?? "—"}</p>
      </div>
    ),
  },
  {
    header: "Login",
    cell: (c) => (
      <div>
        <p className="text-[13px]">{c.phone ?? "—"}</p>
        <p className={`text-[11px] ${c.has_pin ? "text-[#F4EFE6]/45" : "text-[#ff9a9a]"}`}>{c.has_pin ? "Phone + PIN" : "No PIN yet"}</p>
      </div>
    ),
  },
  {
    header: "Venues",
    cell: (c) => (c.venues ? <span className="text-[13px]">{c.venue_names}</span> : <Muted>None yet</Muted>),
  },
  { header: "Upcoming", cell: (c) => c.gigs_upcoming, className: "text-right" },
  { header: "All gigs", cell: (c) => c.gigs, className: "text-right" },
]

export default function VenuesPage() {
  const { data, error, loading, reload } = useAdminData<VenueRow[]>("/api/admin/venues")
  const companies = useAdminData<CompanyRow[]>("/api/admin/companies")
  const [editing, setEditing] = useState<VenueRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [company, setCompany] = useState<CompanyRow | "new" | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const reloadAll = () => {
    reload()
    companies.reload()
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title="Venues"
        subtitle="Venues sign in at the venue login with their phone number and a 4-digit PIN, for their gigs, door list and billing. A company running several venues signs in once and switches between them. Click a row to edit details, the PIN or the portal price (0 = free)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setCompany("new")}>
              <Building2 className="h-4 w-4" /> Add company
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add venue
            </Button>
          </div>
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
      <AdminTable
        title="Companies"
        description={companies.data ? `${companies.data.length} ${companies.data.length === 1 ? "company" : "companies"}` : undefined}
        columns={companyColumns}
        rows={companies.data}
        loading={companies.loading}
        error={companies.error}
        empty="No companies yet. Add one when a single owner runs more than one venue."
        onRowClick={setCompany}
      />
      <CompanyDialog
        company={company}
        onClose={() => setCompany(null)}
        onSaved={(m) => {
          setNotice(m)
          reloadAll()
        }}
      />
      <AccountDialog
        kind="venue"
        open={adding || !!editing}
        account={editing}
        companies={companies.data ?? []}
        onClose={() => {
          setAdding(false)
          setEditing(null)
        }}
        onSaved={(m) => {
          setNotice(m)
          reloadAll()
        }}
      />
    </div>
  )
}

/** Add or edit a venue company: its name, the phone and PIN it signs in with, and a contact. */
function CompanyDialog({
  company,
  onClose,
  onSaved,
}: {
  company: CompanyRow | "new" | null
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const editing = company && company !== "new" ? company : null
  const [f, setF] = useState({ name: "", phone: "", pin: "", poc_name: "", notes: "" })
  useEffect(() => {
    if (!company) return
    setF({
      name: editing?.name ?? "",
      phone: editing?.phone ?? "",
      pin: "",
      poc_name: editing?.poc_name ?? "",
      notes: editing?.notes ?? "",
    })
  }, [company, editing])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))

  const save = async () => {
    const body: Record<string, string> = { name: f.name, phone: f.phone, poc_name: f.poc_name, notes: f.notes }
    if (f.pin) body.pin = f.pin
    if (editing) await adminWrite(`/api/admin/companies/${encodeURIComponent(editing.id)}`, "PATCH", body)
    else await adminWrite("/api/admin/companies", "POST", body)
    onSaved(
      f.pin
        ? `${f.name} signs in at the venue login with ${f.phone} and PIN ${f.pin}. Send it to them on WhatsApp, then put their venues under the company.`
        : "Saved.",
    )
  }

  return (
    <FormDialog
      open={!!company}
      onClose={onClose}
      title={editing ? "Edit company" : "Add company"}
      description={
        editing
          ? "Leave the PIN empty to keep it. A new PIN signs the company out everywhere."
          : "For an owner running several venues. They sign in once with this phone number and PIN and switch between their venues."
      }
      submitLabel={editing ? "Save changes" : "Add company"}
      onSubmit={save}
    >
      <Field label="Company name">
        <input className="admin-field" value={f.name} onChange={set("name")} required />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Phone (login)" hint="Not the same number as one of its venues">
          <input type="tel" className="admin-field" value={f.phone} onChange={set("phone")} required={!editing || !!editing.has_pin} />
        </Field>
        <Field label={editing?.has_pin ? "New 4-digit PIN" : "4-digit PIN"} hint={editing?.has_pin ? "Empty keeps the current PIN" : undefined}>
          <input
            className="admin-field tracking-[0.3em]"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            value={f.pin}
            onChange={(e) => setF((s) => ({ ...s, pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
            placeholder="1234"
            autoComplete="off"
            required={!editing}
          />
        </Field>
      </div>
      <Field label="Contact person">
        <input className="admin-field" value={f.poc_name} onChange={set("poc_name")} />
      </Field>
      <Field label="Notes">
        <textarea className="admin-field min-h-[70px] resize-y" value={f.notes} onChange={set("notes")} />
      </Field>
      {editing && (
        <p className="text-[12px] text-[#F4EFE6]/55">
          Venues: {editing.venues ? editing.venue_names : "none yet. Open a venue above and pick this company."}
        </p>
      )}
    </FormDialog>
  )
}
