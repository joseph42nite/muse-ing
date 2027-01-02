import { startJobPayment } from "@/lib/server/job-payments"
import { readJson, requestOrigin } from "@/lib/server/respond"

// A client starts paying their invoice. The secret token in the link is the permission.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const r = await startJobPayment((await params).token, (await readJson(req)).phone, requestOrigin(req))
  return r.ok ? Response.json({ payment_url: r.payment_url }) : Response.json({ error: r.error }, { status: r.status })
}
