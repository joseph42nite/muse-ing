// Registers our own invoices (our-invoices.ts) in Hyphening's accounts, where the money is received. Once the client has
// paid, each goes over and gets the next number of Hyphening's sequence, then its PDF follows with that number on it.
// One that changes is sent again and keeps its number. Hyphening: src/routes/museing.js.
// Off until HYPHENING_ACCOUNTS_URL is set. A failed one is tried again every few minutes (ticket-sweep.ts).
import crypto from "node:crypto"
import { all, run } from "./db"
import { ourInvoicePdf } from "./job-pdf"
import { jobInvoice } from "./jobs"
import { ourInvoicesOf, type OurInvoiceKind } from "./our-invoices"
import { accountsLinked } from "./settings"

const PER_SWEEP = 20
const target = () => ({ url: process.env.HYPHENING_ACCOUNTS_URL?.trim() || "", key: process.env.HYPHENING_LEADS_KEY?.trim() || "" })
const paise = (n: number) => Math.round(n * 100)

/** Our name for an invoice, which never changes. */
const refOf = (invoiceId: string, kind: OurInvoiceKind) => `${invoiceId}:${kind}`

/** What Hyphening gets for one half, without the PDFs, and a hash that changes when any of it does. */
function bodyOf(invoiceId: string) {
  const d = jobInvoice(invoiceId)
  if (!d) return null
  const invoices = ourInvoicesOf(d).map((o) => ({
    ref: refOf(invoiceId, o.kind), kind: o.kind, job_no: d.job.number, issued_on: o.issued_on,
    supplier: { name: o.supplier.name, address: o.supplier.address, tax_id: o.supplier.gstin },
    bill_to: { name: o.bill_to.name, address: o.bill_to.address, tax_id: o.bill_to.gstin },
    name: o.name, description: o.details.join("; "),
    subtotal_paise: paise(o.taxable), cgst_paise: paise(o.cgst), sgst_paise: paise(o.sgst), igst_paise: paise(o.igst), total_paise: paise(o.total),
    paid_note: `Muse-ing ${d.job.number}, client's ref ${d.invoice.received_ref}`, cancelled: o.cancelled,
  }))
  // Without our own details: moving office isn't a correction to every invoice ever sent.
  const hash = crypto.createHash("sha256").update(JSON.stringify(invoices.map((o) => ({ ...o, supplier: null })))).digest("hex")
  return { invoices, hash }
}

/** Posts invoices and returns the number Hyphening gave each, by ref. */
async function post(invoices: object[]) {
  const { url, key } = target()
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ invoices }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null)
  if (!res) throw new Error("Hyphening's server didn't answer.")
  const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; invoices?: { ref: string; invoice_no: string }[] }
  if (!res.ok || !r.ok || !r.invoices) throw new Error(String(r.error || `Hyphening answered ${res.status}.`).slice(0, 300))
  return new Map(r.invoices.map((i) => [i.ref, i.invoice_no]))
}

async function send(invoiceId: string) {
  const b = bodyOf(invoiceId)
  if (!b) return
  if (b.invoices.length) {
    const numbers = await post(b.invoices)
    for (const o of b.invoices) {
      const number = numbers.get(o.ref)
      if (!number) throw new Error("Hyphening didn't give the invoice a number.")
      run(`UPDATE job_invoices SET ${o.kind === "platform_fee" ? "fee_invoice_number" : "commission_invoice_number"} = ? WHERE id = ?`, number, invoiceId)
    }
    await post(await Promise.all(b.invoices.map(async (o) => ({ ...o, pdf: (await ourInvoicePdf(invoiceId, o.kind))!.pdf.toString("base64") }))))
  }
  run("UPDATE job_invoices SET accounts_hash = ?, accounts_error = NULL WHERE id = ?", b.hash, invoiceId)
}

/** Sends every paid half whose invoices Hyphening doesn't have as they are now. Never throws. */
export async function syncAccounts() {
  if (!accountsLinked()) return
  const g = globalThis as { __museAccountsSyncing?: boolean }
  if (g.__museAccountsSyncing) return
  g.__museAccountsSyncing = true
  try {
    // Ones refused before go last, so they can't hold up the rest.
    const paid = all<{ id: string; accounts_hash: string | null }>("SELECT id, accounts_hash FROM job_invoices WHERE received_at IS NOT NULL ORDER BY accounts_error IS NOT NULL, received_at")
    for (const { id } of paid.filter((i) => bodyOf(i.id)?.hash !== i.accounts_hash).slice(0, PER_SWEEP)) {
      await send(id).catch((e) => {
        const why = e instanceof Error ? e.message : String(e)
        run("UPDATE job_invoices SET accounts_error = ? WHERE id = ?", why, id)
        console.error(`Invoice ${id}: not in Hyphening's accounts yet: ${why}`)
      })
    }
  } finally {
    g.__museAccountsSyncing = false
  }
}
