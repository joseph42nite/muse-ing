"use client"

import { useMemo, useState } from "react"
import { Plus, Trash2, Users } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { GuestList } from "@/components/guest-list"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { dateTime, inr, useAdminData } from "../use-admin-data"
import { EventDialog, type EditableEvent } from "../event-dialog"
import { FeeStatusPill, gigBalance } from "../fee-status"
import { Button } from "@/components/button"

interface EventRow extends EditableEvent {
  artist_name: string | null
  venue_name: string | null
  created_by_name: string | null
  tickets_sold: number
  ticket_revenue: number
  bookings: number
  directions_clicks: number
  paid_to_artist: number
}

const eventColumns = (openGuests: (e: EventRow) => void, askDelete: (e: EventRow) => void): Column<EventRow>[] => [
  {
    header: "Event",
    cell: (e) => (
      <div>
        <p className="font-medium">{e.title}</p>
        {e.is_listed === 0 && <p className="text-[14px] text-[#F4EFE6]/78">Not on website</p>}
      </div>
    ),
  },
  { header: "When", cell: (e) => <span className="whitespace-nowrap">{dateTime(e.date)}</span> },
  // Up front so it's in view without scrolling the table sideways: people with paid tickets, and the guest list.
  {
    header: "Bookings",
    cell: (e) => (
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="min-w-[3.5rem]">
          {e.tickets_sold + (e.outside_tickets_sold ?? 0)} <span className="text-[#F4EFE6]/78">sold</span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={(ev) => {
            ev.stopPropagation()
            openGuests(e)
          }}
          title="Guest list: every booking, who has arrived and who paid at the door"
        >
          <Users className="h-3.5 w-3.5" /> Guests{e.bookings ? ` · ${e.bookings}` : ""}
        </Button>
        <button
          type="button"
          aria-label={`Delete ${e.title}`}
          title="Delete this gig, and refund anyone who paid"
          onClick={(ev) => {
            ev.stopPropagation()
            askDelete(e)
          }}
          className="rounded-full p-2.5 text-[#ff7a7a] hover:bg-white/10 hover:text-[#ff9a9a]"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    ),
  },
  { header: "Artist", cell: (e) => <Muted>{e.artist_name}</Muted> },
  { header: "Where", cell: (e) => <Muted>{e.location_name ?? e.venue_name}</Muted> },
  { header: "Price", cell: (e) => (e.ticket_price ? inr(e.ticket_price) : "Free") },
  {
    header: "Artist fee",
    cell: (e) =>
      e.gig_type === "ticketed" ? (
        <div>
          <p>Ticketed</p>
          {e.fee_status && (
            <p>
              <FeeStatusPill status={e.fee_status} />
            </p>
          )}
        </div>
      ) : e.artist_fee != null ? (
        <div>
          <p>{inr(e.artist_fee)}</p>
          {e.fee_status === "Advance Paid" ? (
            <p className="text-[14px] whitespace-nowrap">
              <span className="text-[#F4EFE6]/85">{inr(gigBalance(e).paid)} paid</span>
              {gigBalance(e).due > 0 && <span className="text-[#ff7a7a]"> · {inr(gigBalance(e).due)} due</span>}
            </p>
          ) : (
            e.fee_status && (
              <p>
                <FeeStatusPill status={e.fee_status} />
              </p>
            )
          )}
        </div>
      ) : (
        <Muted>{null}</Muted>
      ),
  },
  {
    header: "Paid to artist",
    cell: (e) => (e.paid_to_artist > 0 ? <span className="whitespace-nowrap">{inr(e.paid_to_artist)}</span> : <Muted>{null}</Muted>),
    className: "text-right",
  },
  { header: "Directions", cell: (e) => e.directions_clicks || <Muted>0</Muted>, className: "text-right" },
  {
    header: "Revenue",
    cell: (e) => (
      <div>
        <p className="font-semibold">{inr(e.ticket_revenue + (e.outside_ticket_amount ?? 0))}</p>
        {!!e.outside_ticket_amount && <p className="text-[14px] whitespace-nowrap text-[#F4EFE6]/78">incl. {inr(e.outside_ticket_amount)} elsewhere</p>}
      </div>
    ),
    className: "text-right",
  },
]

type Filter = "upcoming" | "past" | "all"

export default function EventsPage() {
  const { data, error, loading, reload } = useAdminData<EventRow[]>("/api/admin/events")
  const [editing, setEditing] = useState<EventRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState<Filter>("upcoming")
  const [q, setQ] = useState("")
  const [guestsFor, setGuestsFor] = useState<EventRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const columns = useMemo(
    () =>
      eventColumns(setGuestsFor, (e) => {
        setDeleting(true)
        setEditing(e)
      }),
    [],
  )

  const rows = useMemo(() => {
    if (!data) return null
    const now = Date.now()
    const needle = q.trim().toLowerCase()
    return data
      .filter((e) => filter === "all" || (filter === "upcoming") === new Date(e.date).getTime() >= now - 6 * 3600e3)
      .filter((e) => !needle || [e.title, e.artist_name, e.venue_name, e.location_name].some((s) => s?.toLowerCase().includes(needle)))
      .sort((a, b) => (filter === "upcoming" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))
  }, [data, filter, q])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events"
        subtitle="Every gig on the platform. Click a row to record a payment, reassign the artist, move it or delete it."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add event
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        {(["upcoming", "past", "all"] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`pill-dark micro ${filter === f ? "bg-[#F4EFE6]! text-[#14100a]!" : ""}`}
          >
            {f}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search title, artist or venue"
          className="admin-field w-full max-w-xs sm:ml-auto"
        />
      </div>
      <AdminTable
        title={`${filter[0].toUpperCase()}${filter.slice(1)} events`}
        description={rows ? `${rows.length} events` : undefined}
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        empty={filter === "upcoming" ? "Nothing coming up. Add an event to fill the gig list." : "No events here."}
        onRowClick={(e) => {
          setDeleting(false)
          setEditing(e)
        }}
      />
      <Dialog open={!!guestsFor} onOpenChange={(o) => !o && setGuestsFor(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-2xl sm:p-8">
          <DialogHeader>
            <DialogTitle className="title-x text-[24px] sm:text-[28px]">Guests</DialogTitle>
            <DialogDescription className="fine text-[14px]!">
              {guestsFor ? `${guestsFor.title} · ${dateTime(guestsFor.date)}` : ""}. Mark who has arrived, and who paid at the door.
            </DialogDescription>
          </DialogHeader>
          {guestsFor && <GuestList eventId={guestsFor.id} />}
        </DialogContent>
      </Dialog>
      <EventDialog
        open={adding || !!editing}
        event={editing}
        startDelete={deleting}
        onClose={() => {
          setAdding(false)
          setEditing(null)
        }}
        onSaved={reload}
      />
    </div>
  )
}
