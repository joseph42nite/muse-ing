import { isRefundAction, updateRefund } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { sendRefund } from "@/lib/server/refunds"
import { notifyRefundChange } from "@/lib/server/audience"

/** Body: { action: "send" | "approve" | "reject" | "refund", notes?: string } "send" sends the money through Cashfree; "refund" records that it was sent another way. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const notes = typeof body.notes === "string" ? body.notes.slice(0, 2000) : null
  if (body.action === "send") {
    const sent = await sendRefund(id, notes)
    if (!sent.ok) return Response.json({ error: sent.error }, { status: sent.status })
    if (sent.changed) notifyRefundChange(id, "refunded", notes)
    return Response.json({ id, status: sent.status })
  }
  if (!isRefundAction(body.action)) {
    return Response.json({ error: "action must be approve, reject or refund." }, { status: 400 })
  }
  const result = updateRefund(id, body.action, notes)
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status })
  // Emails the guest where their cancellation stands (in the background).
  notifyRefundChange(id, result.status, notes)
  return Response.json({ id, status: result.status })
}
