"use client"

import { Button } from "@/components/button"
import type React from "react"
import { useState } from "react"
import { Lock } from "lucide-react"
import { cn } from "@/lib/utils"

export interface KycSummary {
  status: "none" | "submitted" | "approved" | "rejected"
  note: string | null
  submitted_at: string | null
  legal_name: string | null
  entity_type: "individual" | "band" | "company" | null
  pan: string | null // masked
  billing_address: string | null
  gstin: string | null
  tax_resident: boolean | null
  phone: string | null
  agreement_accepted: boolean
  agreement_version: string
}

/** What the artist agrees to, so we can invoice venues in their name, collect for them and keep our cut. */
export function AgreementText({ company }: { company: string }) {
  return (
    <>
      I authorise {company} to raise invoices in my name to venues for gigs booked through Muse-ing, to collect those
      payments and the audience&apos;s tips, tickets and dedications on my behalf, to keep its commission (plus GST on it where
      it applies) and the fees shown in my portal, and to pay me the rest. The details I&apos;ve given are true and mine.
    </>
  )
}

/** The artist's verification: legal name, PAN, address, GST and tax residency, plus the agreement. */
export function KycForm({
  saved,
  fallbackName,
  fallbackPhone,
  company,
  onSaved,
  submitLabel = "Send for approval",
  tone = "panel",
}: {
  saved: KycSummary | null
  fallbackName?: string
  fallbackPhone?: string | null
  company: string
  onSaved: (k: KycSummary) => void
  submitLabel?: string
  tone?: "panel" | "card"
}) {
  const [f, setF] = useState({
    legal_name: saved?.legal_name || fallbackName || "",
    entity_type: saved?.entity_type || "individual",
    pan: "",
    billing_address: saved?.billing_address || "",
    gst_registered: !!saved?.gstin,
    gstin: saved?.gstin || "",
    tax_resident: saved?.tax_resident ?? true,
    phone: saved?.phone || fallbackPhone || "",
    agreement: !!saved?.agreement_accepted,
  })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const field = tone === "card" ? "field-noir" : "admin-field"
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((v) => ({ ...v, [k]: k === "pan" || k === "gstin" ? e.target.value.toUpperCase() : e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    try {
      const res = await fetch("/api/artist/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit_kyc", ...f }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || "Couldn't send your details.")
      setF((v) => ({ ...v, pan: "" }))
      setMsg({ ok: true, text: "Sent. We'll check your details and let you know." })
      onSaved(json.kyc)
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't send your details." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Row id="legal_name" label="Legal name, as on PAN" wide>
          <input id="legal_name" className={field} value={f.legal_name} onChange={set("legal_name")} autoComplete="name" required />
        </Row>
        <Row id="entity_type" label="Paid as">
          <select id="entity_type" className={field} value={f.entity_type} onChange={set("entity_type")}>
            <option value="individual">An individual</option>
            <option value="band">A band (firm or group)</option>
            <option value="company">A company</option>
          </select>
        </Row>
        <Row id="pan" label="PAN" hint={saved?.pan ? `On file: ${saved.pan}. Type it again to change it.` : undefined}>
          <input
            id="pan"
            className={field}
            value={f.pan}
            onChange={set("pan")}
            placeholder={saved?.pan ? "Leave blank to keep" : "ABCDE1234F"}
            maxLength={10}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required={!saved?.pan}
          />
        </Row>
        <Row id="phone" label="Mobile">
          <input id="phone" className={field} value={f.phone} onChange={set("phone")} inputMode="tel" autoComplete="tel" placeholder="98765 43210" required />
        </Row>
        <Row id="tax_resident" label="Tax resident of India?">
          <select
            id="tax_resident"
            className={field}
            value={f.tax_resident ? "1" : "0"}
            onChange={(e) => setF((v) => ({ ...v, tax_resident: e.target.value === "1" }))}
          >
            <option value="1">Yes</option>
            <option value="0">No, I live abroad</option>
          </select>
        </Row>
        <Row id="billing_address" label="Address, with PIN code" hint="It goes on your invoices." wide>
          <textarea id="billing_address" className={cn(field, "min-h-[70px] resize-y")} value={f.billing_address} onChange={set("billing_address")} required />
        </Row>
        <div className="sm:col-span-2">
          <label className="flex cursor-pointer items-center gap-3 text-[15px]">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#F4EFE6]"
              checked={f.gst_registered}
              onChange={(e) => setF((v) => ({ ...v, gst_registered: e.target.checked }))}
            />
            I&apos;m registered for GST
          </label>
          <p className="mt-1.5 text-[13.5px] text-[#F4EFE6]/72">
            Most artists aren&apos;t. If you are, 18% GST is added to your gig invoices and passed on to you to file.
          </p>
        </div>
        {f.gst_registered && (
          <Row id="gstin" label="GSTIN" wide>
            <input id="gstin" className={field} value={f.gstin} onChange={set("gstin")} placeholder="29ABCDE1234F1Z5" maxLength={15} autoComplete="off" required />
          </Row>
        )}
      </div>

      {!f.tax_resident && (
        <p className="rounded-xl border border-white/15 p-2.5 text-xs text-[#F4EFE6]/75">
          We&apos;ll also need your Tax Residency Certificate and Form 10F before paying you. We&apos;ll email you about them.
        </p>
      )}

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3 text-[14.5px] leading-relaxed text-[#F4EFE6]/75">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#F4EFE6]"
          checked={f.agreement}
          onChange={(e) => setF((v) => ({ ...v, agreement: e.target.checked }))}
          aria-label="I accept the artist agreement"
        />
        <span>
          <AgreementText company={company} />
        </span>
      </label>

      <p className="flex items-start gap-2 text-[14px] leading-relaxed text-[#F4EFE6]/78">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Your PAN is encrypted. It&apos;s used for invoices, tax (TDS) and to set up your payouts.
      </p>

      {msg && (
        <p
          className={cn(
            "rounded-xl border p-2.5 text-xs",
            msg.ok ? "border-white/15 text-[#F4EFE6]/75" : "border-[#ff9a9a]/25 bg-[#ff9a9a]/10 text-[#ff9a9a]",
          )}
        >
          {msg.text}
        </p>
      )}

      <Button type="submit" disabled={saving} size={tone === "card" ? "md" : "sm"} block={tone === "card"}>
        {saving ? "Sending…" : submitLabel}
      </Button>
    </form>
  )
}

function Row({ id, label, hint, wide, children }: { id: string; label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <label htmlFor={id} className="micro block text-[#F4EFE6]/78">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[13.5px] text-[#F4EFE6]/72">{hint}</p>}
    </div>
  )
}

/** One line on where the artist's verification stands. */
export function kycLine(k: KycSummary | null, company: string) {
  switch (k?.status) {
    case "approved":
      return { tone: "ok" as const, title: "Verified", body: `You can raise invoices and ${company} can pay you.` }
    case "submitted":
      return { tone: "wait" as const, title: "Waiting for approval", body: `${company} is checking your details. You can still play and take requests.` }
    case "rejected":
      return { tone: "fix" as const, title: "Needs a fix", body: k.note || "Please correct your details and send them again." }
    default:
      return { tone: "fix" as const, title: "Get verified to be paid", body: "Send your PAN and address so we can invoice venues and pay you." }
  }
}
