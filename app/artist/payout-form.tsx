"use client"

import type React from "react"
import { useState } from "react"
import { Lock } from "lucide-react"
import { cn } from "@/lib/utils"

export interface PayoutSummary {
  complete: boolean
  required: boolean
  upi_id: string | null // masked
  account_number: string | null // masked
  payee_name: string | null
  bank_name: string | null
  ifsc_code: string | null
}

const EMPTY = { upi_id: "", payee_name: "", bank_name: "", ifsc_code: "", account_number: "", confirm_account_number: "" }

/**
 * The artist's UPI ID and bank account. The saved UPI ID and account number only come back masked, so
 * those fields start empty once saved and are left as they are unless the artist types new ones.
 */
export function PayoutForm({
  saved,
  fallbackName,
  onSaved,
  submitLabel = "Save",
  tone = "panel",
}: {
  saved: PayoutSummary | null
  fallbackName?: string
  onSaved: (p: PayoutSummary) => void
  submitLabel?: string
  tone?: "panel" | "card"
}) {
  const [f, setF] = useState({
    ...EMPTY,
    payee_name: saved?.payee_name || fallbackName || "",
    bank_name: saved?.bank_name || "",
    ifsc_code: saved?.ifsc_code || "",
  })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((v) => ({ ...v, [k]: k === "ifsc_code" ? e.target.value.toUpperCase() : e.target.value }))

  const field = tone === "card" ? "field-noir" : "admin-field"
  const hasUpi = !!saved?.upi_id
  const hasAccount = !!saved?.account_number

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    try {
      const res = await fetch("/api/artist/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_bank_details", ...f }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || "Couldn't save.")
      setF((v) => ({ ...v, upi_id: "", account_number: "", confirm_account_number: "" }))
      setMsg({ ok: true, text: "Saved." })
      onSaved(json.payout)
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't save." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Row id="upi_id" label="UPI ID" hint={hasUpi ? `On file: ${saved!.upi_id}. Type a new one to change it.` : undefined} wide>
          <input
            id="upi_id"
            className={field}
            value={f.upi_id}
            onChange={set("upi_id")}
            placeholder={hasUpi ? "Leave blank to keep" : "yourname@okhdfcbank"}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required={!hasUpi}
          />
        </Row>
        <Row id="payee_name" label="Name on the account">
          <input id="payee_name" className={field} value={f.payee_name} onChange={set("payee_name")} autoComplete="name" required />
        </Row>
        <Row id="bank_name" label="Bank" optional>
          <input id="bank_name" className={field} value={f.bank_name} onChange={set("bank_name")} placeholder="e.g. HDFC Bank" />
        </Row>
        <Row id="account_number" label="Account number" hint={hasAccount ? `On file: ${saved!.account_number}` : undefined}>
          <input
            id="account_number"
            className={field}
            value={f.account_number}
            onChange={set("account_number")}
            placeholder={hasAccount ? "Leave blank to keep" : "9 to 18 digits"}
            inputMode="numeric"
            autoComplete="off"
            required={!hasAccount}
          />
        </Row>
        <Row id="confirm_account_number" label="Confirm account number">
          <input
            id="confirm_account_number"
            className={field}
            value={f.confirm_account_number}
            onChange={set("confirm_account_number")}
            onPaste={(e) => e.preventDefault()}
            inputMode="numeric"
            autoComplete="off"
            required={!hasAccount || !!f.account_number}
          />
        </Row>
        <Row id="ifsc_code" label="IFSC" wide>
          <input id="ifsc_code" className={field} value={f.ifsc_code} onChange={set("ifsc_code")} placeholder="e.g. HDFC0000142" autoComplete="off" required />
        </Row>
      </div>

      <p className="flex items-start gap-2 text-[12px] leading-relaxed text-[#F4EFE6]/55">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Your UPI ID and account number are encrypted, and only used to pay you for gigs, tips and dedications.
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

      <button
        type="submit"
        disabled={saving}
        className={cn("btn-light disabled:opacity-60", tone === "card" ? "w-full justify-center" : "btn-sm")}
      >
        {saving ? "Saving…" : submitLabel}
      </button>
    </form>
  )
}

function Row({
  id,
  label,
  hint,
  optional,
  wide,
  children,
}: {
  id: string
  label: string
  hint?: string
  optional?: boolean
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <label htmlFor={id} className="micro block text-[#F4EFE6]/55">
        {label}
        {optional && <span className="text-[#F4EFE6]/35"> · optional</span>}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[11.5px] text-[#F4EFE6]/45">{hint}</p>}
    </div>
  )
}
