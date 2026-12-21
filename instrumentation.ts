// Runs once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTicketPurchaseSweep } = await import("./lib/server/ticket-ads")
    startTicketPurchaseSweep()
  }
}
