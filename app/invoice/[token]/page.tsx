import type { Metadata, Viewport } from "next"
import { notFound } from "next/navigation"
import { buttonClass } from "@/components/button"
import { LEGAL } from "@/lib/legal"
import { canPayOnline, clientPhone, invoiceByToken, refreshJobPayments } from "@/lib/server/job-payments"
import { collectionAccount, companyName, GST_PERCENT, jobOnlineQuote, round2 } from "@/lib/server/settings"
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
  const due = round2(i.amount + i.artist_gst)
  const q = jobOnlineQuote(due)
  const online = canPayOnline()
  const facts = [
    ["Invoice", i.number],
    ["Job", j.number],
    ["From", seller.name],
    ["Billed to", j.bill_name],
    ["Performance", [j.artist_name, day(j.event_date)].join(", ")],
    ["Venue", [j.venue, j.city].filter(Boolean).join(", ")],
    ["For", `${i.part === 1 ? "First" : "Second"} 50% of the ${rs(j.fee)} fee${i.artist_gst > 0 ? `, plus ${rs(i.artist_gst)} GST` : ""}`],
  ] as [string, string][]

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

        {!cancelled && !paid && account?.account_number && (
          <section className="mt-8">
            <h2 className="text-lg font-medium">Pay by bank transfer</h2>
            <Rows
              rows={[
                ["Transfer", rs(due)],
                ["Account name", account.account_name || company],
                ["Account number", account.account_number],
                ["IFSC", account.ifsc],
                ["Bank", account.bank_name],
                ["UPI", !online && account.upi_id],
                ["Quote", j.number],
              ]}
            />
            <p className="mt-3 text-[14px] text-[#F4EFE6]/80">Deducting TDS? Pay this way: online payment is for the full amount.</p>
          </section>
        )}
        {!cancelled && !paid && online && (
          <section className="mt-9">
            <h2 className="text-lg font-medium">{account?.account_number ? "Or pay" : "Pay"} online by UPI, card or netbanking</h2>
            <Rows
              rows={[
                ["Invoice amount", rs(due)],
                [`Platform fee (${q.percent}%)`, q.fee > 0 && rs(q.fee)],
                [`GST on the platform fee (${GST_PERCENT}%)`, q.gst > 0 && rs(q.gst)],
                ["To pay", rs(q.total)],
              ]}
            />
            <PayButton token={token} amount={rs(q.total)} needsPhone={!clientPhone(j.enquiry_id)} />
          </section>
        )}

        <h2 className="mt-9 text-lg font-medium">Booking details</h2>
        <Rows rows={facts} />
        {i.status !== "void" && (
          <a href={`/api/invoice-pay/${token}/pdf`} className={buttonClass({ variant: "secondary" }, "mt-6 w-full justify-center")}>
            Download the invoice
          </a>
        )}
        {i.fee_invoice_number && (
          <a href={`/api/invoice-pay/${token}/pdf?fee=1`} className={buttonClass({ variant: "secondary" }, "mt-3 w-full justify-center")}>
            Download the platform fee invoice
          </a>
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

/** Label and value lines; an empty value is left out, and what there is to pay stands out. */
function Rows({ rows }: { rows: [string, string | null | false | undefined][] }) {
  return (
    <dl className="mt-3 divide-y divide-white/10 border-y border-white/10 text-[15px]">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className={`flex justify-between gap-6 py-3 ${k === "Transfer" || k === "To pay" ? "font-semibold" : ""}`}>
            <dt className={k === "Transfer" || k === "To pay" ? "" : "text-[#F4EFE6]/75"}>{k}</dt>
            <dd className="text-right [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
    </dl>
  )
}
