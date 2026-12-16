// Cashfree's processing fee, passed on to the ticket buyer. Shared by the server (which charges it) and
// the booking page (which shows it), so both always come to the same paisa.

/** GST Cashfree adds on its own fee. */
export const GATEWAY_GST_PERCENT = 18

/** Cashfree's rate with its GST: 1.95% → 2.301%. */
export const gatewayRate = (percent: number) => (percent * (1 + GATEWAY_GST_PERCENT / 100)) / 100

/**
 * The fee to add to `amount` so that, after Cashfree takes its rate plus GST from the whole payment, the
 * full `amount` is left: amount / (1 − rate) − amount, rounded up to the paisa.
 */
export function gatewayFeeFor(amount: number, percent: number): number {
  if (!(amount > 0) || !(percent > 0)) return 0
  const rate = gatewayRate(percent)
  return Math.ceil((amount / (1 - rate) - amount) * 100 - 1e-6) / 100
}

/** What the buyer pays on top, as a percent of the tickets: 1.95% → "2.36%". */
export const gatewayFeeLabel = (percent: number) => {
  const r = gatewayRate(percent)
  return `${Math.round((r / (1 - r)) * 10000) / 100}%`
}
