import { forbidden, requireRole } from "@/lib/server/auth"
import { adminInvoices } from "@/lib/server/invoices"
import { collectionAccount, commissionPercent, companyName } from "@/lib/server/settings"

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json({
    invoices: adminInvoices(),
    commission_percent: commissionPercent(),
    company: companyName(),
    has_collection_account: !!collectionAccount(),
  })
}
