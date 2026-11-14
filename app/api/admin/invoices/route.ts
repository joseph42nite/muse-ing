import { forbidden, requireRole } from "@/lib/server/auth"
import { adminInvoices } from "@/lib/server/invoices"
import { collectionAccount, commissionPercent, companyName } from "@/lib/server/settings"
import { paidOnline } from "@/lib/server/invoice-payments"

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  const invoices = adminInvoices()
  // Invoices a venue paid through Cashfree: what came in and our online fee on top.
  const online = paidOnline(invoices.map((i) => i.id))
  return Response.json({
    invoices: invoices.map((i) => ({ ...i, online: online.get(i.id) ?? null })),
    commission_percent: commissionPercent(),
    company: companyName(),
    has_collection_account: !!collectionAccount(),
  })
}
