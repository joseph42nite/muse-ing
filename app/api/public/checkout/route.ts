import { recordCheckoutStep, recordGatewayOpened } from "@/lib/server/checkout-funnel"

// How far a ticket checkout got, sent by lib/checkout-track.ts. Pressing Pay and paying aren't accepted here:
// the server sees those for itself.
export async function POST(req: Request) {
  const b = await req.json().catch(() => null)
  if (b?.order_id) recordGatewayOpened(b.order_id, b.failed)
  else if (b?.step === "opened" || b?.step === "details") {
    recordCheckoutStep({
      id: b.id,
      eventId: String(b.event_id ?? ""),
      step: b.step,
      field: b.field,
      userAgent: req.headers.get("user-agent"),
    })
  }
  return new Response(null, { status: 204 })
}
