"use client"

import { useMemo, useState } from "react"
import { MessageCircle, Phone } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { buttonClass } from "@/components/button"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { dateTime, shortDate, useAdminData } from "../use-admin-data"

interface InquiryRow {
  id: string
  name: string
  email: string
  phone: string | null
  inquiry_type: string
  event_id: string | null
  event_title: string | null
  message: string | null
  created_at: string
}

interface BookingEnquiry {
  id: string
  artist_id: string | null
  name: string
  phone: string
  email: string | null
  booking_type: string | null
  city: string | null
  event_date: string | null
  guests: string | null
  budget: string | null
  venue: string | null
  message: string | null
  page_url: string | null
  created_at: string
}

interface EnquiryArtist {
  id: string
  name: string
  slug: string | null
  phone: string | null
  email: string | null
  city: string | null
  category: string | null
  booking_fees: string | null
  enquiries: number
  latest: string
}

interface Data {
  contact: InquiryRow[]
  enquiries: BookingEnquiry[]
  artists: EnquiryArtist[]
}

const ALL = "all"
const GENERAL = "general"

/** wa.me wants the number with its country code and no "+": a 10-digit Indian number gets 91. */
const whatsapp = (phone: string) => {
  const d = phone.replace(/\D/g, "")
  return `https://wa.me/${d.length === 10 ? `91${d}` : d.replace(/^0+/, "")}`
}

const contactColumns: Column<InquiryRow>[] = [
  { header: "Received", cell: (i) => <span className="text-sm text-muted-foreground">{dateTime(i.created_at)}</span> },
  {
    header: "From",
    cell: (i) => (
      <div>
        <div className="font-medium">{i.name}</div>
        <a className="text-xs text-primary underline" href={`mailto:${i.email}`}>
          {i.email}
        </a>
        {i.phone && <div className="text-xs text-muted-foreground">{i.phone}</div>}
      </div>
    ),
  },
  { header: "Type", cell: (i) => <Badge className="bg-gray-500/20 text-gray-700">{i.inquiry_type}</Badge> },
  { header: "Event", cell: (i) => i.event_title ?? i.event_id ?? "—" },
  {
    header: "Message",
    cell: (i) => <p className="max-w-md whitespace-pre-wrap text-sm">{i.message || "—"}</p>,
  },
]

export default function InquiriesPage() {
  const { data, error, loading } = useAdminData<Data>("/api/admin/inquiries")
  const [pick, setPick] = useState(ALL)

  const artistById = useMemo(() => new Map((data?.artists ?? []).map((a) => [a.id, a])), [data])
  const general = data?.enquiries.filter((e) => !e.artist_id).length ?? 0
  const rows = useMemo(() => {
    const all = data?.enquiries ?? null
    if (!all || pick === ALL) return all
    return all.filter((e) => (pick === GENERAL ? !e.artist_id : e.artist_id === pick))
  }, [data, pick])
  const artist = artistById.get(pick)

  const columns: Column<BookingEnquiry>[] = [
    { header: "Received", cell: (e) => <span className="whitespace-nowrap text-[#F4EFE6]/70">{dateTime(e.created_at)}</span> },
    ...(pick === ALL
      ? [
          {
            header: "For",
            cell: (e: BookingEnquiry) => {
              const a = e.artist_id ? artistById.get(e.artist_id) : null
              return a ? (
                <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setPick(a.id)}>
                  {a.name}
                </button>
              ) : (
                <Muted>General enquiry</Muted>
              )
            },
          },
        ]
      : []),
    {
      header: "Client",
      cell: (e) => (
        <div className="space-y-1">
          <div className="font-medium">{e.name}</div>
          <div className="flex flex-wrap items-center gap-2">
            <a href={`tel:${e.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 underline underline-offset-4">
              <Phone className="h-3 w-3" /> {e.phone}
            </a>
            <a href={whatsapp(e.phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#F4EFE6]/70 underline underline-offset-4">
              <MessageCircle className="h-3 w-3" /> WhatsApp
            </a>
          </div>
          {e.email && (
            <a href={`mailto:${e.email}`} className="block text-[#F4EFE6]/60 underline underline-offset-4">
              {e.email}
            </a>
          )}
        </div>
      ),
    },
    {
      header: "Event",
      cell: (e) => (
        <div className="space-y-0.5">
          <div>{e.booking_type || "—"}</div>
          <div className="text-[#F4EFE6]/60">
            {[e.event_date && shortDate(e.event_date), e.city, e.guests && `${e.guests} guests`].filter(Boolean).join(" · ") || null}
          </div>
          {e.venue && <div className="text-[#F4EFE6]/60">{e.venue}</div>}
          {e.budget && <div className="text-[#F4EFE6]/60">Budget: {e.budget}</div>}
        </div>
      ),
    },
    { header: "Message", cell: (e) => <p className="max-w-sm whitespace-pre-wrap text-[#F4EFE6]/80">{e.message || <Muted />}</p> },
  ]

  const chip = (value: string, label: string, n: number) => (
    <button
      key={value}
      type="button"
      onClick={() => setPick(value)}
      aria-pressed={pick === value}
      className={`rounded-full border px-3.5 py-1.5 text-[13px] transition ${
        pick === value ? "border-transparent bg-[#F4EFE6] text-[#14100a]" : "border-white/15 text-[#F4EFE6]/80 hover:border-white/35"
      }`}
    >
      {label} <span className="opacity-60">{n}</span>
    </button>
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enquiries"
        subtitle="Booking enquiries from each artist's page, with the client's number so we can call them for the artist. Contact-form messages are below."
      />

      {data && (data.artists.length > 0 || general > 0) && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show enquiries for">
          {chip(ALL, "All", data.enquiries.length)}
          {data.artists.map((a) => chip(a.id, a.name, a.enquiries))}
          {general > 0 && chip(GENERAL, "General", general)}
        </div>
      )}

      {artist && (
        <section className="admin-panel grid gap-5 p-5 sm:grid-cols-[1fr_1.2fr] sm:p-6">
          <div>
            <h2 className="micro text-[#F4EFE6]/60">Artist</h2>
            <p className="title-x mt-2 text-[24px]">{artist.name}</p>
            <p className="mt-1 text-[13px] text-[#F4EFE6]/65">{[artist.category, artist.city].filter(Boolean).join(" · ")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {artist.phone && (
                <a href={`tel:${artist.phone.replace(/[^\d+]/g, "")}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <Phone className="h-3.5 w-3.5" /> Call {artist.name.split(/\s+/)[0]}
                </a>
              )}
              {artist.slug && (
                <a href={`/artists/${artist.slug}`} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>
                  Booking page
                </a>
              )}
            </div>
          </div>
          <div>
            <h2 className="micro text-[#F4EFE6]/60">Their fees</h2>
            {artist.booking_fees ? (
              <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed">{artist.booking_fees}</p>
            ) : (
              <p className="mt-2 text-[13px] text-[#F4EFE6]/55">
                Not set yet. The artist adds them in their portal under Profile → Your fees.
              </p>
            )}
          </div>
        </section>
      )}

      <AdminTable
        title={artist ? `Enquiries for ${artist.name}` : pick === GENERAL ? "General booking enquiries" : "Booking enquiries"}
        description={rows ? `${rows.length} ${rows.length === 1 ? "enquiry" : "enquiries"}` : undefined}
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        empty="No booking enquiries yet."
      />

      <AdminTable
        title="Contact messages"
        description={data ? `${data.contact.length} messages` : undefined}
        columns={contactColumns}
        rows={data?.contact ?? null}
        loading={loading}
        error={error}
        empty="No contact messages yet."
      />
    </div>
  )
}
