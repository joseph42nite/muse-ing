// Tells the server how far a ticket checkout got, so Admin → Insights can show where buyers leave
// (lib/server/checkout-funnel.ts). It sends a random id for this tab's attempt and which fields were used,
// never what was typed. The id lives in the tab's own storage, not in a cookie, and goes when the tab closes.

const key = (eventId: string) => `muse_checkout:${eventId}`
const sent = new Set<string>()

/** This tab's checkout of this gig, or null when the browser blocks storage (then it isn't tracked). */
export function checkoutId(eventId: string): string | null {
  try {
    let id = window.sessionStorage.getItem(key(eventId))
    if (!id) {
      id = crypto.randomUUID()
      window.sessionStorage.setItem(key(eventId), id)
    }
    return id
  } catch {
    return null
  }
}

function send(body: object) {
  fetch("/api/public/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true, // the buyer is often leaving the page
  }).catch(() => {})
}

/** Each step and field is reported once per attempt. */
export function trackCheckout(eventId: string, step: "opened" | "details", field?: string) {
  const id = checkoutId(eventId)
  const once = `${id}:${step}:${field ?? ""}`
  if (!id || sent.has(once)) return
  sent.add(once)
  send({ id, event_id: eventId, step, field })
}

/** The /pay page is handing the buyer to Cashfree, or failed to. */
export const trackGateway = (orderId: string, failed = false) => send({ order_id: orderId, failed })

/** Paid: booking the same gig again in this tab is a new attempt. */
export function endCheckout(eventId: string) {
  try {
    window.sessionStorage.removeItem(key(eventId))
  } catch {}
}
