// Ticket types for a gig (Entry, VIP table, Couple…), the price of an order across them, and the
// Cashfree processing fee the buyer pays on top.
//
// Types are stored on the event as JSON (events.ticket_types). events.ticket_price stays the lowest
// price, so every listing that shows "₹X" keeps working. A gig with no types set sells one "Entry"
// ticket at ticket_price, exactly as before.
import { all, get, run } from "./db"
import { round2 } from "./settings"
import { HOLD_MINUTES } from "./coupons"
import { gatewayFeeFor } from "../ticket-fee"

export const MAX_TICKET_TYPES = 10
export const MAX_TICKETS_PER_ORDER = 20

export interface TicketType {
  id: string
  name: string
  price: number
  /** How many of this type can be sold in all. null: no limit. */
  seats: number | null
  /** People one ticket lets in (a Couple ticket: 2). Missing means 1. */
  admits?: number
  description?: string | null
}

export interface OrderLine {
  type_id: string
  name: string
  price: number
  qty: number
  amount: number
  /** People per ticket; missing means 1. */
  admits?: number
}

const ENTRY_ID = "entry"

function parseStored(json: string | null | undefined): TicketType[] {
  if (!json) return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((t) => t && typeof t.id === "string" && Number(t.price) > 0) : []
  } catch {
    return []
  }
}

/** The ticket types on sale for an event (a single "Entry" type when none are set). */
export function ticketTypesOf(ev: { ticket_price: number; ticket_types?: string | null }): TicketType[] {
  const types = parseStored(ev.ticket_types)
  if (types.length) return types
  return ev.ticket_price > 0 ? [{ id: ENTRY_ID, name: "Entry", price: ev.ticket_price, seats: null }] : []
}

/** Tickets of each type taken: paid bookings, plus checkouts still inside the hold window. */
export function seatsTakenByType(eventId: string): Record<string, number> {
  const since = new Date(Date.now() - HOLD_MINUTES * 60e3).toISOString()
  const rows = all<{ items_json: string | null; num_people: number }>(
    `SELECT items_json, num_people FROM audience_bookings
      WHERE event_id = ? AND (payment_status = 'paid' OR door_paid_at IS NOT NULL OR (payment_status = 'pending' AND created_at >= ?))`,
    eventId,
    since,
  )
  const out: Record<string, number> = {}
  for (const r of rows) {
    const lines = parseLines(r.items_json)
    // Bookings from before ticket types were all "Entry".
    if (!lines.length) out[ENTRY_ID] = (out[ENTRY_ID] ?? 0) + r.num_people
    for (const l of lines) out[l.type_id] = (out[l.type_id] ?? 0) + l.qty
  }
  return out
}

/** The types with how many are left (null = no limit), for the booking page. */
export function ticketTypesWithAvailability(ev: { id: string; ticket_price: number; ticket_types?: string | null }) {
  const taken = seatsTakenByType(ev.id)
  return ticketTypesOf(ev).map((t) => ({ ...t, left: t.seats == null ? null : Math.max(0, t.seats - (taken[t.id] ?? 0)) }))
}

export function parseLines(json: string | null | undefined): OrderLine[] {
  if (!json) return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** "2 × VIP table, 1 × Entry" */
export const linesSummary = (lines: OrderLine[]) => lines.map((l) => `${l.qty} × ${l.name}`).join(", ")

export type PricedOrder = { ok: true; lines: OrderLine[]; num_people: number; list_amount: number } | { ok: false; error: string }

/**
 * Prices an order from the buyer's quantities ({ typeId: qty }) using the event's own prices, never the
 * client's, and checks each type still has room. Run it inside the booking transaction.
 */
export function priceOrder(
  ev: { id: string; ticket_price: number; ticket_types?: string | null },
  quantities: Record<string, unknown>,
): PricedOrder {
  const types = ticketTypesOf(ev)
  if (!types.length) return { ok: false, error: "Entry to this gig is free, so there is nothing to book." }
  const taken = seatsTakenByType(ev.id)
  const lines: OrderLine[] = []
  for (const t of types) {
    const raw = quantities?.[t.id]
    if (raw === undefined || raw === null || raw === "" || raw === 0 || raw === "0") continue
    const qty = Number(raw)
    if (!Number.isInteger(qty) || qty < 0) return { ok: false, error: `Choose a whole number of ${t.name} tickets.` }
    if (t.seats != null) {
      const left = Math.max(0, t.seats - (taken[t.id] ?? 0))
      if (left === 0) return { ok: false, error: `${t.name} is sold out.` }
      if (qty > left) return { ok: false, error: `Only ${left} ${t.name} ${left === 1 ? "ticket is" : "tickets are"} left.` }
    }
    const admits = t.admits && t.admits > 1 ? t.admits : undefined
    lines.push({ type_id: t.id, name: t.name, price: t.price, qty, amount: round2(t.price * qty), ...(admits ? { admits } : {}) })
  }
  const unknown = Object.keys(quantities ?? {}).find((k) => Number(quantities[k]) > 0 && !types.some((t) => t.id === k))
  if (unknown) return { ok: false, error: "One of those ticket types is no longer on sale. Reload the page and pick again." }
  // People, not tickets: a Couple ticket lets two in. That's what the door list counts.
  const num = lines.reduce((s, l) => s + l.qty * (l.admits ?? 1), 0)
  if (num < 1) return { ok: false, error: "Choose at least one ticket." }
  if (num > MAX_TICKETS_PER_ORDER) return { ok: false, error: `You can book for up to ${MAX_TICKETS_PER_ORDER} people at a time.` }
  return { ok: true, lines, num_people: num, list_amount: round2(lines.reduce((s, l) => s + l.amount, 0)) }
}

/* ── Admin: validating the types typed into the event dialog ── */

const slugId = (name: string, used: Set<string>) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "ticket"
  let id = base
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`
  used.add(id)
  return id
}

/**
 * Cleans the list from the admin form. Each row keeps its id when it has one, so bookings made under it
 * still count against its seats after a rename. Returns the JSON to store (null = no types) and the
 * lowest price, which becomes events.ticket_price.
 */
export function cleanTicketTypes(input: unknown): { ok: true; json: string | null; lowest: number } | { ok: false; error: string } {
  if (input == null || input === "") return { ok: true, json: null, lowest: 0 }
  let rows: any[]
  try {
    rows = typeof input === "string" ? JSON.parse(input) : (input as any[])
  } catch {
    return { ok: false, error: "The ticket types couldn't be read." }
  }
  if (!Array.isArray(rows)) return { ok: false, error: "The ticket types couldn't be read." }
  rows = rows.filter((r) => r && (String(r.name ?? "").trim() || String(r.price ?? "").trim()))
  if (rows.length > MAX_TICKET_TYPES) return { ok: false, error: `A gig can have up to ${MAX_TICKET_TYPES} ticket types.` }
  const used = new Set<string>()
  const out: TicketType[] = []
  for (const r of rows) {
    const name = String(r.name ?? "").trim().slice(0, 60)
    if (!name) return { ok: false, error: "Give every ticket type a name." }
    const price = Number(r.price)
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) return { ok: false, error: `Enter a price above ₹0 for ${name}.` }
    let seats: number | null = null
    if (r.seats !== undefined && r.seats !== null && String(r.seats).trim() !== "") {
      seats = Number(r.seats)
      if (!Number.isInteger(seats) || seats < 1 || seats > 100000) return { ok: false, error: `Enter how many ${name} tickets there are as a whole number, or leave it empty.` }
    }
    let admits = 1
    if (r.admits !== undefined && r.admits !== null && String(r.admits).trim() !== "") {
      admits = Number(r.admits)
      if (!Number.isInteger(admits) || admits < 1 || admits > 20) return { ok: false, error: `Enter how many people one ${name} ticket lets in (1 to 20).` }
    }
    const keep = typeof r.id === "string" && /^[a-z0-9-]{1,40}$/.test(r.id) && !used.has(r.id) ? r.id : null
    if (keep) used.add(keep)
    const description = String(r.description ?? "").trim().slice(0, 140) || null
    out.push({
      id: keep ?? slugId(name, used),
      name,
      price: round2(price),
      seats,
      ...(admits > 1 ? { admits } : {}),
      ...(description ? { description } : {}),
    })
  }
  if (!out.length) return { ok: true, json: null, lowest: 0 }
  return { ok: true, json: JSON.stringify(out), lowest: Math.min(...out.map((t) => t.price)) }
}

/* ── Cashfree's fee, charged to the buyer ── */

/**
 * Cashfree's standard rate on domestic cards, netbanking, wallets and UPI (Dec 2026: 1.95%), before
 * the 18% GST Cashfree adds on its fee. The buyer picks how to pay on Cashfree's page, so one rate covers all.
 * Admin → Settings changes it; 0 stops charging it.
 */
export const DEFAULT_GATEWAY_FEE_PERCENT = 1.95

export function gatewayFeePercent(): number {
  const v = get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'gateway_fee_percent'")?.value
  const n = Number(v ?? DEFAULT_GATEWAY_FEE_PERCENT)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 10) : DEFAULT_GATEWAY_FEE_PERCENT
}

export function setGatewayFeePercent(n: number) {
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('gateway_fee_percent', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    String(n),
    new Date().toISOString(),
  )
}

/** The fee on `amount` at the current rate (lib/ticket-fee.ts). */
export const gatewayFeeOn = (amount: number) => gatewayFeeFor(amount, gatewayFeePercent())

/* ── The buyer's invoice ── */

/** Indian financial year of a date: 2026-27. */
const fyOf = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 330 * 60e3)
  const y = d.getUTCFullYear()
  const start = d.getUTCMonth() >= 3 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
}

/** Gives a paid booking its invoice number (TKT/2026-27/00001) the first time it's asked for, and returns it. */
export function ensureReceiptNumber(bookingId: string): string | null {
  const b = get<{ receipt_number: string | null; payment_status: string; created_at: string }>(
    "SELECT receipt_number, payment_status, created_at FROM audience_bookings WHERE id = ?",
    bookingId,
  )
  if (!b || b.payment_status !== "paid") return null
  if (b.receipt_number) return b.receipt_number
  const prefix = `TKT/${fyOf(b.created_at)}/`
  const n = Number(
    get<{ n: number | null }>(
      "SELECT MAX(CAST(substr(receipt_number, ?) AS INTEGER)) AS n FROM audience_bookings WHERE substr(receipt_number, 1, ?) = ?",
      prefix.length + 1,
      prefix.length,
      prefix,
    )?.n ?? 0,
  )
  const number = `${prefix}${String(n + 1).padStart(5, "0")}`
  run("UPDATE audience_bookings SET receipt_number = ? WHERE id = ? AND receipt_number IS NULL", number, bookingId)
  return get<{ receipt_number: string }>("SELECT receipt_number FROM audience_bookings WHERE id = ?", bookingId)?.receipt_number ?? number
}
