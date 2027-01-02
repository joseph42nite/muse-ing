import type { Metadata, Viewport } from "next"
import { notFound } from "next/navigation"
import { buttonClass } from "@/components/button"
import { LEGAL } from "@/lib/legal"
import { canPayOnline, clientPhone, invoiceByToken, refreshJobPayments } from "@/lib/server/job-payments"
import { collectionAccount, companyName, round2 } from "@/lib/server/settings"
import { PayButton } from "./pay-button"

// Where the Pay button in an invoice email goes: one half of a booking, for the client. Opening it never starts a
// payment, so mail scanners that follow links do no harm. It never mentions our commission.
export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Your invoice | Muse-ing", robots: { index: false, follow: false }, referrer: "no-referrer" }
export const viewport: Viewport = { themeColor: "#070709" }

const rs = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ payment?: string }> }) {
  const { token } = await params
  const back = !!(await searchParams).payment
  let d = invoiceByToken(token)
  if (!d) notFound()
  if (back && d.invoice.status === "unpaid") {
    await refreshJobPayments(d.invoice.id)
    d = invoiceByToken(token)!
  }
  const { job: j, invoice: i, seller } = d
  const company = companyName()
  const account = collectionAccount()
  const cancelled = i.status === "void" || i.status === "refunded" || (j.status === "cancelled" && i.status === "unpaid")
  const paid = i.status === "held" || i.status === "paid_out"
  const facts = [
    ["Invoice", i.number],
    ["Job", j.number],
    ["From", seller.name],
    ["Billed to", j.bill_name],
    ["Performance", [j.artist_name, day(j.event_date)].join(", ")],
    ["Venue", [j.venue, j.city].filter(Boolean).join(", ")],
    ["For", `${i.part === 1 ? "First" : "Second"} 50% of the ${rs(j.fee)} fee${i.artist_gst > 0 ? `, plus ${rs(i.artist_gst)} GST` : ""}`],
  ].filter(([, v]) => v)

  return (
    <main className="min-h-screen bg-[#070709] px-5 py-12 text-[#F4EFE6]">
      <div className="mx-auto w-full max-w-md">
        <p className="title-x text-[28px] leading-none">M-</p>
        <h1 className="mt-8 text-2xl font-medium">{cancelled ? "This invoice is cancelled" : paid ? "Paid. Thank you." : "Your invoice"}</h1>
        {!cancelled && <p className="title-x mt-4 text-[40px]">{rs(round2(i.amount + i.artist_gst))}</p>}
        {!cancelled && !paid && <p className="mt-2 text-base text-[#F4EFE6]/80">Due {day(i.due_on)}</p>}
        {paid && <p className="mt-2 text-base text-[#F4EFE6]/80">{company} has received your payment.</p>}
        {back && !paid && !cancelled && (
          <p role="status" className="mt-5 rounded-xl border border-white/15 p-4 text-[15px]">
            We haven&apos;t received your payment yet. If you just paid, reload this page in a minute. Otherwise you can try again.
          </p>
        )}

        {!cancelled && !paid && canPayOnline() && <PayButton token={token} needsPhone={!clientPhone(j.enquiry_id)} />}

        <dl className="mt-8 divide-y divide-white/10 border-y border-white/10 text-[15px]">
          {facts.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-6 py-3">
              <dt className="shrink-0 text-[#F4EFE6]/70">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
        {i.status !== "void" && (
          <a href={`/api/invoice-pay/${token}/pdf`} className={buttonClass({ variant: "secondary" }, "mt-6 w-full justify-center")}>
            Download the invoice
          </a>
        )}

        {!cancelled && !paid && account && (
          <section className="mt-8 text-[15px]">
            <h2 className="font-medium">Or pay by bank transfer</h2>
            <p className="mt-2 leading-relaxed text-[#F4EFE6]/80">
              {account.account_name || company}
              {account.account_number && <span className="block">Account {account.account_number}</span>}
              {account.ifsc && <span className="block">IFSC {account.ifsc}</span>}
              {account.bank_name && <span className="block">{account.bank_name}</span>}
              {account.upi_id && <span className="block">UPI {account.upi_id}</span>}
            </p>
            <p className="mt-3 text-[#F4EFE6]/80">Quote {j.number}. Deducting TDS? Pay by bank transfer, as online payment is for the full amount.</p>
          </section>
        )}
        {!cancelled && !paid && (
          <p className="mt-8 text-[14px] text-[#F4EFE6]/70">{company} holds your payment in escrow for the artist. Please don&apos;t pay the artist directly.</p>
        )}
        <p className="mt-4 text-[14px] text-[#F4EFE6]/70">
          Questions? <a className="underline" href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> or{" "}
          <a className="underline" href={`tel:${LEGAL.phone.replace(/[^+\d]/g, "")}`}>{LEGAL.phone}</a>
        </p>
      </div>
    </main>
  )
}
