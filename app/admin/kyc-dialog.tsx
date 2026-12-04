"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { adminWrite, ErrorNote, Field } from "./admin-form"
import { dateTime } from "./use-admin-data"
import { Button } from "@/components/button"

interface KycDetail {
  id: string
  name: string
  email: string
  phone: string | null
  status: "none" | "submitted" | "approved" | "rejected"
  note: string | null
  submitted_at: string | null
  reviewed_at: string | null
  legal_name: string | null
  entity_type: string | null
  pan: string | null
  billing_address: string | null
  gstin: string | null
  tax_resident: boolean | null
  agreement_accepted_at: string | null
  payee_name: string | null
  account_number: string | null
  ifsc_code: string | null
  upi_id: string | null
  cashfree_vendor_id: string | null
  cashfree_vendor_status: string | null
}

export const KYC_LABEL: Record<KycDetail["status"], string> = {
  none: "Not sent",
  submitted: "To review",
  approved: "Verified",
  rejected: "Sent back",
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "")

/** Reviews an artist's verification: approve (registers them with Cashfree) or send back with a note. */
export function KycDialog({ artistId, onClose, onChanged }: { artistId: string | null; onClose: () => void; onChanged: (msg: string) => void }) {
  const [d, setD] = useState<KycDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const [rejecting, setRejecting] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!artistId) return
    setD(null)
    setError(null)
    setNote("")
    setRejecting(false)
    fetch(`/api/admin/artists/${encodeURIComponent(artistId)}/kyc`)
      .then((r) => r.json())
      .then((j) => (j.error ? setError(j.error) : setD(j)))
      .catch(() => setError("Couldn't load the details."))
  }, [artistId])

  const act = async (action: "approve" | "reject") => {
    if (!d) return
    setBusy(true)
    setError(null)
    try {
      const r = await adminWrite<{ vendor?: string }>(`/api/admin/artists/${encodeURIComponent(d.id)}/kyc`, "POST", { action, note })
      onChanged(action === "approve" ? `${d.name} is verified. ${r.vendor ?? ""}` : `Sent ${d.name}'s details back.`)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.")
    } finally {
      setBusy(false)
    }
  }

  // The name on the bank account should match the PAN name; Cashfree checks it again when the vendor is made.
  const nameMismatch = d && d.legal_name && d.payee_name && norm(d.legal_name) !== norm(d.payee_name)
  const rows: [string, React.ReactNode][] = d
    ? [
        ["Legal name", d.legal_name],
        ["Paid as", d.entity_type],
        ["PAN", <span key="pan" className="font-mono">{d.pan}</span>],
        ["GST", d.gstin ? <span key="g" className="font-mono">{d.gstin}</span> : "Not registered"],
        ["Tax resident", d.tax_resident == null ? "—" : d.tax_resident ? "India" : "Abroad: get TRC and Form 10F"],
        ["Address", d.billing_address],
        ["Mobile · email", `${d.phone ?? "—"} · ${d.email}`],
        ["Bank", `${d.payee_name ?? "—"} · ${d.account_number ?? "—"} · ${d.ifsc_code ?? "—"}`],
        ["UPI", d.upi_id],
        ["Agreement", d.agreement_accepted_at ? `Accepted ${dateTime(d.agreement_accepted_at)}` : "Not accepted"],
        ["Cashfree", d.cashfree_vendor_status ? `${d.cashfree_vendor_id} · ${d.cashfree_vendor_status}` : "Not registered yet"],
      ]
    : []

  return (
    <Dialog open={!!artistId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg sm:p-8">
        <DialogHeader>
          <div className="dots">
            <i />
          </div>
          <DialogTitle className="title-x mt-3 text-[24px] sm:text-[28px]">{d ? d.name : "Verification"}</DialogTitle>
          <DialogDescription className="fine text-[12.5px]!">
            {d
              ? `${KYC_LABEL[d.status]}${d.submitted_at ? ` · sent ${dateTime(d.submitted_at)}` : ""}. Check the PAN and bank name match before approving.`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>
        {d && (
          <div className="mt-2 space-y-5">
            <dl className="divide-y divide-white/[0.07] text-[13px]">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[120px_1fr] gap-3 py-2">
                  <dt className="micro pt-0.5 text-[#F4EFE6]/50">{k}</dt>
                  <dd className="min-w-0 break-words">{v || "—"}</dd>
                </div>
              ))}
            </dl>
            {nameMismatch && (
              <p className="rounded-xl border border-[#ffc46b]/30 bg-[#ffc46b]/10 p-2.5 text-xs text-[#ffc46b]">
                The bank account name ({d.payee_name}) doesn&apos;t match the legal name. Cashfree&apos;s account check may fail.
              </p>
            )}
            {d.status === "rejected" && d.note && <p className="text-[12px] text-[#F4EFE6]/60">Last note: {d.note}</p>}
            {rejecting && (
              <Field label="What should the artist fix?">
                <textarea className="admin-field min-h-[70px] resize-y" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            )}
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" type="button" onClick={onClose}>
                Close
              </Button>
              {d.status !== "none" &&
                (rejecting ? (
                  <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => act("reject")} className="text-[#ff9a9a]">
                    Send back
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" type="button" onClick={() => setRejecting(true)}>
                    Send back…
                  </Button>
                ))}
              {(d.status === "submitted" || (d.status === "approved" && d.cashfree_vendor_status?.startsWith("ERROR"))) && (
                <Button size="sm" type="button" disabled={busy} onClick={() => act("approve")}>
                  {busy ? "Saving…" : d.status === "approved" ? "Retry Cashfree" : "Approve"}
                </Button>
              )}
            </div>
          </div>
        )}
        {!d && error && <ErrorNote>{error}</ErrorNote>}
      </DialogContent>
    </Dialog>
  )
}
