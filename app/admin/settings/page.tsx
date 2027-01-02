"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { PageHeader } from "../admin-table"
import { useAdminData } from "../use-admin-data"
import { adminWrite, ErrorNote, Field, Notice } from "../admin-form"
import { Button } from "@/components/button"
import { ArtistMessages } from "./artist-messages"
import { gatewayFeeFor, gatewayFeeLabel } from "@/lib/ticket-fee"
import { cleanCancelPolicy, policyText } from "@/lib/cancel-policy"
import { EnquiryLogins } from "./enquiry-logins"

interface Account {
  account_name: string
  account_number: string
  ifsc: string
  bank_name: string
  upi_id: string
}
interface Settings {
  platform_fee_percent: number
  tip_fee_percent: number
  commission_percent: number
  company_name: string
  collection_account: Account | null
  gstin: string | null
  gst_percent: number
  gateway_fee_percent: number
  gateway_fee_label: string
  cancel_policy: { full_hours: number; late_fee_percent: number; close_hours: number }
  cancel_policy_text: string
  job_platform_percent: number
  job_terms: string
  job_cancellation: string
}

const EMPTY: Account = { account_name: "", account_number: "", ifsc: "", bank_name: "", upi_id: "" }

function PercentField({
  label,
  hint,
  value,
  onChange,
  step = "0.5",
  max = 50,
}: {
  label: string
  hint: string
  value: string
  onChange: (v: string) => void
  step?: string
  max?: number
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        className="admin-field"
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step={step}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}

export default function SettingsPage() {
  const { data, error, loading, reload } = useAdminData<Settings>("/api/admin/settings")
  const [fee, setFee] = useState("")
  const [tipFee, setTipFee] = useState("")
  const [gatewayFee, setGatewayFee] = useState("")
  const [commission, setCommission] = useState("")
  const [policy, setPolicy] = useState({ full_hours: "", late_fee_percent: "", close_hours: "" })
  const [company, setCompany] = useState("")
  const [account, setAccount] = useState<Account>(EMPTY)
  const [gstin, setGstin] = useState("")
  const [jobPlatform, setJobPlatform] = useState("")
  const [jobTerms, setJobTerms] = useState("")
  const [jobCancellation, setJobCancellation] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (data) {
      setFee(String(data.platform_fee_percent))
      setTipFee(String(data.tip_fee_percent))
      setGatewayFee(String(data.gateway_fee_percent))
      setCommission(String(data.commission_percent))
      setPolicy({
        full_hours: String(data.cancel_policy.full_hours),
        late_fee_percent: String(data.cancel_policy.late_fee_percent),
        close_hours: String(data.cancel_policy.close_hours),
      })
      setCompany(data.company_name)
      setAccount({ ...EMPTY, ...(data.collection_account ?? {}) })
      setGstin(data.gstin ?? "")
      setJobPlatform(String(data.job_platform_percent))
      setJobTerms(data.job_terms)
      setJobCancellation(data.job_cancellation)
    }
  }, [data])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      const r = await adminWrite<Settings>("/api/admin/settings", "PATCH", {
        platform_fee_percent: fee.trim(),
        tip_fee_percent: tipFee.trim(),
        gateway_fee_percent: gatewayFee.trim(),
        commission_percent: commission.trim(),
        cancel_policy: policy,
        company_name: company.trim(),
        collection_account: account,
        gstin: gstin.trim(),
        job_platform_percent: jobPlatform.trim(),
        job_terms: jobTerms,
        job_cancellation: jobCancellation,
      })
      setNotice(
        `Saved. Platform fee ${r.platform_fee_percent}%, tip fee ${r.tip_fee_percent}%, commission ${r.commission_percent}%. ` +
          (r.gstin ? `GST at ${r.gst_percent}% applies from now on.` : "No GSTIN, so no GST is added."),
      )
      reload()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save.")
    } finally {
      setSaving(false)
    }
  }

  const pct = Number(fee)
  const example = Number.isFinite(pct) && fee.trim() !== "" ? Math.round(500 * pct) / 100 : null
  const c = Number(commission)
  const setA = (k: keyof Account) => (e: { target: { value: string } }) => setAccount((a) => ({ ...a, [k]: e.target.value }))

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" subtitle="How Muse-ing earns from the money that passes through it, where venues pay, and the GST on it." />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {error && <p className="text-[#ff7a7a]">Couldn&apos;t load settings: {error}</p>}
      {loading && !data ? (
        <p className="micro text-[#F4EFE6]/78">Loading…</p>
      ) : (
        <form onSubmit={save} className="admin-panel max-w-lg space-y-5 p-6">
          <PercentField
            label="Platform fee (%)"
            hint="Taken from every ticket sale and dedication paid through Cashfree. The buyer pays the listed price; the fee comes out of the promoter's or artist's share. Payments already started keep the rate they began with."
            value={fee}
            onChange={setFee}
          />
          {example !== null && (
            <p className="text-[14px] text-[#F4EFE6]/85">
              On a ₹500 sale, Muse-ing keeps ₹{example.toLocaleString("en-IN")} and the promoter or artist gets ₹
              {(500 - example).toLocaleString("en-IN")}.
            </p>
          )}
          <PercentField
            label="Cashfree's fee on tickets (%, before GST)"
            hint="Cashfree's own rate (1.95% standard as of Dec 2026). Ticket buyers pay it on top of the ticket price, with Cashfree's 18% GST, so the full ticket money arrives. 0 stops charging it. Check your Cashfree pricing page if your rate changes."
            value={gatewayFee}
            onChange={setGatewayFee}
            step="0.01"
            max={10}
          />
          {gatewayFee.trim() !== "" && Number(gatewayFee) > 0 && (
            <p className="text-[14px] text-[#F4EFE6]/85">
              On ₹500 of tickets the buyer pays ₹{(500 + gatewayFeeFor(500, Number(gatewayFee))).toLocaleString("en-IN")} (fee ₹
              {gatewayFeeFor(500, Number(gatewayFee)).toLocaleString("en-IN")}, {gatewayFeeLabel(Number(gatewayFee))} on top).
            </p>
          )}
          <PercentField
            label="Tip fee (%, GST included)"
            hint="Taken from tips. Any GST is inside this figure, so on a ₹100 tip at 5% the artist gets ₹95."
            value={tipFee}
            onChange={setTipFee}
          />
          <PercentField
            label="Commission on gig fees (%)"
            hint="Our cut of each artist invoice and booking job, kept when we pay the artist. Change it for one job in Money → Job invoices. GST is added on top of it once a GSTIN is set. Invoices already raised keep their rate."
            value={commission}
            onChange={setCommission}
          />
          {Number.isFinite(c) && commission.trim() !== "" && (
            <p className="text-[14px] text-[#F4EFE6]/85">
              On a ₹10,000 gig, the venue pays ₹10,000, we keep ₹{(100 * c).toLocaleString("en-IN")}
              {gstin ? " plus GST" : ""} and the artist gets the rest.
            </p>
          )}

          <fieldset className="space-y-4 rounded-2xl border border-white/10 p-4">
            <legend className="micro px-1 text-[#F4EFE6]/78">Ticket cancellations</legend>
            <p className="text-[14px] text-[#F4EFE6]/85">
              Guests cancel from My tickets. Only tickets bought after you save use new rules. Cashfree&apos;s processing fee is never
              refunded. Get these numbers checked by your lawyer or CA before going live.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Full refund until (hours before)">
                <input className="admin-field" type="number" min={0} step="1" value={policy.full_hours} onChange={(e) => setPolicy((p) => ({ ...p, full_hours: e.target.value }))} />
              </Field>
              <Field label="Late fee after that (%)">
                <input className="admin-field" type="number" min={0} max={100} step="1" value={policy.late_fee_percent} onChange={(e) => setPolicy((p) => ({ ...p, late_fee_percent: e.target.value }))} />
              </Field>
              <Field label="Cancelling closes (hours before)">
                <input className="admin-field" type="number" min={0} step="1" value={policy.close_hours} onChange={(e) => setPolicy((p) => ({ ...p, close_hours: e.target.value }))} />
              </Field>
            </div>
            {(() => {
              const r = cleanCancelPolicy(policy)
              return (
                <p className="text-[14px] text-[#F4EFE6]/85">
                  {r.ok ? `Guests see: "${policyText(r.policy)}"` : r.error}
                </p>
              )
            })()}
          </fieldset>

          <fieldset className="space-y-4 rounded-2xl border border-white/10 p-4">
            <legend className="micro px-1 text-[#F4EFE6]/78">On booking invoices</legend>
            <p className="text-[14px] text-[#F4EFE6]/85">
              Printed on both invoices of every job, one point per line. Jobs already made keep the wording they have. Get it checked by your
              lawyer before sending invoices. Empty goes back to the standard wording.
            </p>
            <PercentField
              label="Platform fee for paying online (%)"
              hint="The client pays this on top of the invoice when they pay by UPI, card or netbanking. It's ours, and Cashfree's own fee comes out of it. GST is added to it once a GSTIN is set. Bank transfers have nothing added."
              value={jobPlatform}
              onChange={setJobPlatform}
            />
            <Field label="Terms and conditions">
              <textarea className="admin-field min-h-[220px] resize-y" value={jobTerms} onChange={(e) => setJobTerms(e.target.value)} maxLength={8000} />
            </Field>
            <Field label="Cancellation policy">
              <textarea className="admin-field min-h-[200px] resize-y" value={jobCancellation} onChange={(e) => setJobCancellation(e.target.value)} maxLength={8000} />
            </Field>
          </fieldset>

          <Field label="Company name" hint="Shown to venues (who they pay) and artists (who pays them).">
            <input className="admin-field" value={company} onChange={(e) => setCompany(e.target.value)} required />
          </Field>

          <fieldset className="space-y-4 rounded-2xl border border-white/10 p-4">
            <legend className="micro px-1 text-[#F4EFE6]/78">Account venues pay into</legend>
            <Field label="Account name">
              <input className="admin-field" value={account.account_name} onChange={setA("account_name")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Account number">
                <input className="admin-field font-mono" value={account.account_number} onChange={setA("account_number")} inputMode="numeric" />
              </Field>
              <Field label="IFSC">
                <input className="admin-field font-mono uppercase" value={account.ifsc} onChange={setA("ifsc")} maxLength={11} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bank">
                <input className="admin-field" value={account.bank_name} onChange={setA("bank_name")} />
              </Field>
              <Field label="UPI ID (optional)">
                <input className="admin-field font-mono" value={account.upi_id} onChange={setA("upi_id")} />
              </Field>
            </div>
          </fieldset>

          <Field
            label="Muse-ing GSTIN"
            hint={`Once set, ${data?.gst_percent ?? 18}% GST is added on top of what Muse-ing charges: venue portal subscriptions and commission on gig fees. It's counted inside the tip fee. Leave empty while Muse-ing isn't GST-registered.`}
          >
            <input
              className="admin-field font-mono uppercase tracking-wider"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase().replace(/\s+/g, ""))}
              placeholder="29ABCDE1234F1Z5"
              maxLength={15}
            />
          </Field>
          {saveError && <ErrorNote>{saveError}</ErrorNote>}
          <Button size="sm" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      )}
      <ArtistMessages />
      <EnquiryLogins />
    </div>
  )
}
