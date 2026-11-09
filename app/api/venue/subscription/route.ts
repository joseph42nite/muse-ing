import { NextResponse } from "next/server"
import { forbidden, requireRole } from "@/lib/server/auth"
import {
  GRACE_DAYS,
  nextPeriod,
  PERIOD_LABEL,
  refreshOpenPayments,
  startSubscriptionPayment,
  subscriptionHistory,
  venueSubscription,
} from "@/lib/server/subscriptions"
import { GST_PERCENT, gstin } from "@/lib/server/settings"

/** The origin the venue is using (venue.muse-ing.in behind Nginx), so Cashfree sends them back there. */
function requestOrigin(req: Request) {
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host")
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || new URL(req.url).protocol.replace(":", "")
  return host ? `${proto}://${host}` : new URL(req.url).origin
}

// The venue's plan, paid time and receipts. Settles any open payment first, in case the webhook
// hasn't arrived.
export async function GET() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  await refreshOpenPayments(user.id)
  const status = venueSubscription(user.id)
  if (!status) return NextResponse.json({ error: "Venue not found." }, { status: 404 })
  return NextResponse.json({
    venue: { name: user.name },
    subscription: status,
    next_period: status.state === "free" ? null : nextPeriod(status),
    period_label: PERIOD_LABEL[status.period],
    grace_days: GRACE_DAYS,
    gst: { registered: !!gstin(), percent: GST_PERCENT },
    payments: subscriptionHistory(user.id),
  })
}

// Starts paying for the next period; the portal sends the venue to the returned Cashfree link.
export async function POST(req: Request) {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  const r = await startSubscriptionPayment(user.id, requestOrigin(req))
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ id: r.id, payment_url: r.payment_url })
}
