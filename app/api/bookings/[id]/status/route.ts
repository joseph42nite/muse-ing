import { NextResponse } from "next/server"
import { get } from "@/lib/server/db"
import { ensureTicketCode, sendBookingConfirmation } from "@/lib/server/booking-ticket"
import { refreshBookingPayment } from "@/lib/server/door"

// Used by the post-payment page. If the webhook hasn't landed yet, ask Cashfree directly
// so the guest sees the right state and the booking becomes check-in-able immediately.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const status = await refreshBookingPayment(id)
  if (!status) return NextResponse.json({ error: "Booking not found." }, { status: 404 })
  if (status !== "paid") return NextResponse.json({ status })
  const b = get<{ email: string | null; confirmation_sent_at: string | null }>(
    "SELECT email, confirmation_sent_at FROM audience_bookings WHERE id = ?",
    id,
  )!
  // A paid booking whose email didn't go (SMTP was down): try again while the buyer is on the page.
  if (!b.confirmation_sent_at) void sendBookingConfirmation(id)
  // The ticket, shown on the thanks page as well as emailed.
  return NextResponse.json({ status, ticket_code: ensureTicketCode(id), email: b.email })
}
