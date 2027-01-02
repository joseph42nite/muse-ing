import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { get, run } from "@/lib/server/db"
import { bookingStatusFor, verifyWebhook, webhookPayment, CashfreeConfigError } from "@/lib/server/cashfree"
import { settleGatewayPayment } from "@/lib/server/gateway-payments"
import { settleSubscriptionPayment } from "@/lib/server/subscriptions"
import { settleInvoicePayment } from "@/lib/server/invoice-payments"
import { syncAccounts } from "@/lib/server/hyphening-accounts"
import { settleJobPayment } from "@/lib/server/job-payments"
import { markBookingPaid } from "@/lib/server/booking-ticket"

// Cashfree webhook: flips bookings to paid/failed/cancelled and logs the raw event, and settles
// tips and dedications (lib/server/gateway-payments.ts).
// In the Cashfree dashboard, send payment webhooks (Payment Gateway) to {SITE_URL}/api/cashfree/webhook.
// Payment Link webhooks are still understood, for links made before the switch to orders.
export async function POST(req: Request) {
  const raw = await req.text()
  const signature = req.headers.get("x-webhook-signature") ?? ""
  const timestamp = req.headers.get("x-webhook-timestamp") ?? ""

  try {
    if (!verifyWebhook(raw, signature, timestamp)) {
      return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
    }
  } catch (e) {
    if (e instanceof CashfreeConfigError) return NextResponse.json({ error: e.message }, { status: 503 })
    throw e
  }

  let evt: any
  try {
    evt = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: "Bad payload." }, { status: 400 })
  }

  const data = evt.data ?? {}
  const { linkId, status } = webhookPayment(data)
  if (!linkId) return NextResponse.json({ ok: true })
  const next = bookingStatusFor(status)

  // Venue portal subscriptions
  if (get("SELECT 1 FROM venue_subscription_payments WHERE id = ?", linkId)) {
    run("INSERT INTO payment_events (id, booking_id, event_type, payload) VALUES (?,NULL,?,?)",
      crypto.randomUUID(), String(evt.type ?? "unknown"), raw)
    settleSubscriptionPayment(linkId, status)
    return NextResponse.json({ ok: true })
  }

  // Venues paying artists' invoices online: paid marks the invoice received (lib/server/invoice-payments.ts)
  if (get("SELECT 1 FROM invoice_payments WHERE id = ?", linkId)) {
    run("INSERT INTO payment_events (id, booking_id, event_type, payload) VALUES (?,NULL,?,?)",
      crypto.randomUUID(), String(evt.type ?? "unknown"), raw)
    settleInvoicePayment(linkId, status)
    return NextResponse.json({ ok: true })
  }

  // Clients paying a booking job's invoice (lib/server/job-payments.ts)
  if (get("SELECT 1 FROM job_payments WHERE id = ?", linkId)) {
    run("INSERT INTO payment_events (id, booking_id, event_type, payload) VALUES (?,NULL,?,?)",
      crypto.randomUUID(), String(evt.type ?? "unknown"), raw)
    settleJobPayment(linkId, status)
    void syncAccounts()
    return NextResponse.json({ ok: true })
  }

  const booking =
    get<{ id: string }>("SELECT id FROM audience_bookings WHERE payment_link_id = ?", linkId) ??
    // Paid through an order the door has since replaced: order ids start with the booking's id (lib/server/door.ts).
    (next === "paid" ? get<{ id: string }>("SELECT id FROM audience_bookings WHERE id = ?", linkId.slice(0, 36)) : undefined)
  if (booking) {
    run("INSERT INTO payment_events (id, booking_id, event_type, payload) VALUES (?,?,?,?)",
      crypto.randomUUID(), booking.id, String(evt.type ?? "unknown"), raw)
    if (next === "paid") {
      // The order that was paid is the one a refund goes back through.
      run("UPDATE audience_bookings SET payment_link_id = ? WHERE id = ? AND payment_status NOT IN ('paid', 'refunded')", linkId, booking.id)
      markBookingPaid(booking.id) // and emails the ticket with its QR
    } else if (next) {
      run("UPDATE audience_bookings SET payment_status = ? WHERE id = ? AND payment_status = 'pending'", next, booking.id)
    }
  }

  // Tips and dedications (logged with no booking)
  if (!booking && get("SELECT 1 FROM gateway_payments WHERE id = ?", linkId)) {
    run("INSERT INTO payment_events (id, booking_id, event_type, payload) VALUES (?,NULL,?,?)",
      crypto.randomUUID(), String(evt.type ?? "unknown"), raw)
  }
  if (settleGatewayPayment(linkId, status) === null && next === "paid") {
    // Dedication links made before gateway_payments existed
    run(
      "UPDATE song_requests SET dedication_payment_status = 'paid', wants_dedication = 1 WHERE payment_link_id = ?",
      linkId
    )
  }
  return NextResponse.json({ ok: true })
}
