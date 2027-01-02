"use client"

import { useEffect, useState } from "react"
import { adminWrite, Field, FormDialog } from "../admin-form"
import { shortDate } from "../use-admin-data"

export interface SendableInvoice {
  id: string
  number: string
  sent_at: string | null
  sent_to: string | null
}

/** "Emailed 2 Jan 2027 to …", once it has been. */
export function SentLine({ invoice: i }: { invoice: SendableInvoice }) {
  return i.sent_at ? (
    <p className="text-[14px] text-[#F4EFE6]/78 [overflow-wrap:anywhere]">
      Emailed {shortDate(i.sent_at)} to {i.sent_to}
    </p>
  ) : null
}

/** Emails an invoice's PDF to the client, after the address has been checked. */
export function SendInvoiceDialog({
  target,
  onClose,
  onSent,
}: {
  target: { invoice: SendableInvoice; email: string | null; client: string } | null
  onClose: () => void
  onSent: (notice: string) => void
}) {
  const [to, setTo] = useState("")
  const id = target?.invoice.id
  const email = target?.email
  useEffect(() => {
    if (id) setTo(email ?? "")
  }, [id, email])
  return (
    <FormDialog
      keepOpen
      open={!!target}
      onClose={onClose}
      title={target?.invoice.sent_at ? "Send the invoice again" : "Send the invoice"}
      description={target ? `Emails ${target.invoice.number} to ${target.client}, with the PDF, terms and cancellation policy attached.` : undefined}
      submitLabel="Send"
      savingLabel="Sending…"
      onSubmit={async () => {
        const r = await adminWrite<{ sent_to: string }>(`/api/job-invoices/${encodeURIComponent(target!.invoice.id)}/send`, "POST", { to })
        onSent(`${target!.invoice.number} was emailed to ${r.sent_to}.`)
      }}
    >
      {target && <SentLine invoice={target.invoice} />}
      <Field label="Client's email" hint="More than one? Put a comma between them.">
        <input className="admin-field" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} required maxLength={600} autoComplete="off" />
      </Field>
    </FormDialog>
  )
}
