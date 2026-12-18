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
  cashfree_vendor_note: string | null
  cashfree_vendor_checked_at: string | null
  cashfree_configured: boolean
}

/**
 * Cashfree's vendor status in plain words. `tone`: ok (payouts can go), wait (Cashfree is still working),
 * bad (something to fix), none (not sent yet).
 */
export function cashfreeState(status: string | null | undefined, note?: string | null): { label: string; tone: "ok" | "wait" | "bad" | "none" } {
  if (!status) return { label: "Not registered yet", tone: "none" }
  if (status.startsWith("ERROR")) return { label: status.replace(/^ERROR:\s*/, "Cashfree refused it: "), tone: "bad" }
  if (status === "BANK_VALIDATION_FAILED") return { label: "The bank account check failed", tone: "bad" }
  if (/FAILED|BLOCKED|DELETED/.test(status)) return { label: `Stopped by Cashfree (${status.toLowerCase().replace(/_/g, " ")})`, tone: "bad" }
  if (status === "ACTIVE") return note ? { label: "Registered, but Cashfree wants something fixed", tone: "bad" } : { label: "Registered. Ready for payouts", tone: "ok" }
  if (status === "IN_BANK_VALIDATION") return { label: "Cashfree is checking the bank account", tone: "wait" }
  if (status === "IN_BENE_CREATION")
    return note ? { label: "Bank account checked, but Cashfree wants something fixed", tone: "bad" } : { label: "Bank account checked. Cashfree is finishing the setup", tone: "wait" }
  return { label: status.toLowerCase().replace(/_/g, " "), tone: "wait" }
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

  const [cfBusy, setCfBusy] = useState<"register" | "refresh" | null>(null)
  const [cfMessage, setCfMessage] = useState<string | null>(null)

  const load = (id: string) =>
    fetch(`/api/admin/artists/${encodeURIComponent(id)}/kyc`)
      .then((r) => r.json())
      .then((j) => (j.error ? setError(j.error) : setD(j)))
      .catch(() => setError("Couldn't load the details."))

  useEffect(() => {
    if (!artistId) return
    setD(null)
    setError(null)
    setNote("")
    setRejecting(false)
    setCfMessage(null)
    void load(artistId)
  }, [artistId])

  // While Cashfree is still working on it, ask again every few seconds so the panel moves on by itself.
  const waiting = d ? cashfreeState(d.cashfree_vendor_status, d.cashfree_vendor_note).tone === "wait" : false
  useEffect(() => {
    if (!artistId || !waiting) return
    const t = setInterval(() => void load(artistId), 8000)
    return () => clearInterval(t)
  }, [artistId, waiting])

  // Send (or resend) the artist to Cashfree, or ask it for the latest, without closing the panel.
  const cashfree = async (action: "register" | "refresh") => {
    if (!d) return
    setCfBusy(action)
    setError(null)
    setCfMessage(null)
    try {
      const r = await adminWrite<{ vendor?: string }>(`/api/admin/artists/${encodeURIComponent(d.id)}/kyc`, "POST", { action })
      if (action === "register") setCfMessage(r.vendor ?? null)
      await load(d.id)
      onChanged("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach Cashfree.")
    } finally {
      setCfBusy(null)
    }
  }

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
          <DialogDescription className="fine text-[14px]!">
            {d
              ? `${KYC_LABEL[d.status]}${d.submitted_at ? ` · sent ${dateTime(d.submitted_at)}` : ""}. Check the PAN and bank name match before approving.`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>
        {d && (
          <div className="mt-2 space-y-5">
            <dl className="divide-y divide-white/[0.07] text-[15px]">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[120px_1fr] gap-3 py-2">
                  <dt className="micro pt-0.5 text-[#F4EFE6]/78">{k}</dt>
                  <dd className="min-w-0 break-words">{v || "—"}</dd>
                </div>
              ))}
            </dl>
            {nameMismatch && (
              <p className="rounded-xl border border-[#ffc46b]/30 bg-[#ffc46b]/10 p-2.5 text-[14px] text-[#ffc46b]">
                The bank account name ({d.payee_name}) doesn&apos;t match the legal name. Cashfree&apos;s account check may fail.
              </p>
            )}
            {(() => {
              const cf = cashfreeState(d.cashfree_vendor_status, d.cashfree_vendor_note)
              const canSend = d.status === "approved" && d.cashfree_configured && (cf.tone === "none" || cf.tone === "bad")
              return (
                <section
                  className={
                    "rounded-2xl border p-4 " +
                    (cf.tone === "bad" ? "border-[#ff7a7a]/50 bg-[#D92323]/10" : cf.tone === "ok" ? "border-[#F4EFE6]/40 bg-[#F4EFE6]/[0.06]" : "border-white/10")
                  }
                >
                  <p className="micro text-[#F4EFE6]/85">Cashfree registration</p>
                  <p className="mt-1.5 flex items-center gap-2 text-[15px] font-semibold">
                    {cf.tone === "wait" && <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#F4EFE6]" />}
                    {cf.label}
                  </p>
                  {d.cashfree_vendor_note && <p className="mt-1.5 text-[14px] text-[#ffb3b3]">Cashfree says: {d.cashfree_vendor_note}</p>}
                  {cf.tone === "bad" && d.cashfree_vendor_status && !d.cashfree_vendor_status.startsWith("ERROR") && (
                    <p className="mt-1.5 text-[15px] text-[#F4EFE6]/75">
                      Send it back so the artist can correct their details, then approve again. Their corrected details go to Cashfree
                      automatically.
                    </p>
                  )}
                  {!d.cashfree_configured && (
                    <p className="mt-1.5 text-[15px] text-[#F4EFE6]/75">This server has no Cashfree keys, so nothing can be registered from here.</p>
                  )}
                  {d.cashfree_configured && d.status !== "approved" && cf.tone === "none" && (
                    <p className="mt-1.5 text-[15px] text-[#F4EFE6]/75">Approving sends the bank account and PAN to Cashfree for you.</p>
                  )}
                  {cf.tone === "wait" && <p className="mt-1.5 text-[15px] text-[#F4EFE6]/75">This usually takes a few minutes. It updates here by itself.</p>}
                  {cfMessage && <p className="mt-1.5 text-[15px] text-[#F4EFE6]/85">{cfMessage}</p>}
                  {(d.cashfree_vendor_id || d.cashfree_vendor_checked_at) && (
                    <p className="mt-2 text-[14px] text-[#F4EFE6]/78">
                      {d.cashfree_vendor_id}
                      {d.cashfree_vendor_checked_at ? ` · checked ${dateTime(d.cashfree_vendor_checked_at)}` : ""}
                    </p>
                  )}
                  {(canSend || (d.cashfree_vendor_id && d.cashfree_configured)) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {canSend && (
                        <Button size="sm" type="button" disabled={!!cfBusy} onClick={() => cashfree("register")}>
                          {cfBusy === "register" ? "Sending…" : cf.tone === "none" ? "Register with Cashfree" : "Register again"}
                        </Button>
                      )}
                      {d.cashfree_vendor_id && d.cashfree_configured && (
                        <Button variant="secondary" size="sm" type="button" disabled={!!cfBusy} onClick={() => cashfree("refresh")}>
                          {cfBusy === "refresh" ? "Checking…" : "Check status"}
                        </Button>
                      )}
                    </div>
                  )}
                </section>
              )
            })()}
            {d.status === "rejected" && d.note && <p className="text-[14px] text-[#F4EFE6]/85">Last note: {d.note}</p>}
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
              {d.status === "submitted" && (
                <Button size="sm" type="button" disabled={busy} onClick={() => act("approve")}>
                  {busy ? "Saving…" : "Approve"}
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
