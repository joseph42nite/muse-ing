"use client"

import { useEffect, useState } from "react"
import { adminWrite, Field, FormDialog } from "./admin-form"

export type AccountKind = "artist" | "venue" | "promoter"
export interface EditableAccount {
  id: string
  name: string
  email: string
  phone: string | null
  bio?: string | null
  instagram_handle?: string | null
  [field: string]: unknown
}

const ROUTE: Record<AccountKind, string> = { artist: "artists", venue: "venues", promoter: "promoters" }

interface Extra {
  key: string
  label: string
  type?: "text" | "number" | "url" | "textarea" | "date" | "select"
  options?: { value: string; label: string }[]
  placeholder?: string
  hint?: string
  wide?: boolean
}
/** Extra fields per kind, grouped into titled sections. Keys match PROFILE_FIELDS on the server. */
const SECTIONS: Record<AccountKind, { title: string; fields: Extra[] }[]> = {
  artist: [
    {
      title: "Profile",
      fields: [
        { key: "instagram_handle", label: "Instagram", placeholder: "@handle" },
        { key: "city", label: "City" },
        { key: "category", label: "Category", placeholder: "Bollywood Singer, Kannada Singer", wide: true },
        { key: "instruments", label: "Instruments", wide: true },
        { key: "bio", label: "Bio", type: "textarea", wide: true },
      ],
    },
    {
      title: "Landing page",
      fields: [
        {
          key: "site_listed",
          label: "On the website",
          type: "select",
          options: [
            { value: "", label: "Shown on /artists" },
            { value: "0", label: "Hidden" },
          ],
          hint: "Hidden artists have no public page.",
          wide: true,
        },
        { key: "avatar_url", label: "Photo URL", type: "url", wide: true },
        {
          key: "portfolio_videos",
          label: "Videos",
          type: "textarea",
          wide: true,
          placeholder: "https://www.youtube.com/watch?v=…",
          hint: "One link per line. YouTube videos and Instagram reels/posts play on the page; others show as links.",
        },
        { key: "portfolio_photos", label: "Photos", type: "textarea", wide: true, placeholder: "https://…/photo.jpg", hint: "One image URL per line." },
        { key: "portfolio_link", label: "Portfolio (Google Drive link)", wide: true, placeholder: "https://drive.google.com/…" },
        {
          key: "tech_rider_link",
          label: "Tech rider (Google Drive link)",
          wide: true,
          placeholder: "https://drive.google.com/…",
          hint: "Both links show on the page. In Drive, sharing must be “Anyone with the link”.",
        },
        {
          key: "meta_pixel_id",
          label: "Artist's Meta Pixel ID",
          placeholder: "Digits only",
          hint: "For Meta ads to this artist's page. The page then reports views and enquiries to this Pixel as well as the shared Muse-ing one. It's the Pixel (dataset) ID in Meta Events Manager, not the ad account ID.",
          wide: true,
        },
      ],
    },
    {
      title: "Roster",
      fields: [
        { key: "average_fee", label: "Average fee (₹)", type: "number" },
        { key: "rating", label: "Rating (1–10)", type: "number" },
        { key: "reliability_score", label: "Reliability score", type: "number" },
        { key: "total_performances", label: "Total performances", type: "number" },
        { key: "perf_with_m", label: "Gigs with Muse-ing", type: "number" },
        { key: "last_perf_date", label: "Last performance" },
        { key: "payment_status", label: "Payment status" },
        { key: "amount_paid", label: "Amount paid (₹)", type: "number" },
        { key: "amount_pending", label: "Amount pending (₹)", type: "number" },
        { key: "notes", label: "Notes", type: "textarea", wide: true },
      ],
    },
    {
      title: "Commission",
      fields: [
        { key: "commission_percent", label: "Our commission (%)", type: "number", placeholder: "Default", hint: "Empty uses the default in Settings. A gig can override it." },
        {
          key: "commission_gst",
          label: "GST on our commission",
          type: "select",
          options: [
            { value: "", label: "Auto (once our GSTIN is set)" },
            { value: "1", label: "Yes, add 18%" },
            { value: "0", label: "No GST" },
          ],
        },
      ],
    },
    {
      title: "Bank details",
      fields: [
        { key: "payee_name", label: "Account holder" },
        { key: "bank_name", label: "Bank" },
        { key: "account_number", label: "Account number" },
        { key: "ifsc_code", label: "IFSC" },
        { key: "upi_id", label: "UPI ID", wide: true },
        { key: "bank_details", label: "Bank details as shared", type: "textarea", wide: true },
      ],
    },
  ],
  venue: [
    {
      title: "Venue",
      fields: [
        { key: "city", label: "City" },
        { key: "map_link", label: "Map link", type: "url" },
        { key: "address", label: "Address", type: "textarea", wide: true },
        { key: "poc_name", label: "Contact person" },
        { key: "poc_phone", label: "Contact phone" },
        { key: "social_links", label: "Social links", wide: true },
      ],
    },
    {
      title: "On the booking page",
      fields: [
        {
          key: "portfolio_photos",
          label: "Photos of the venue",
          type: "textarea",
          wide: true,
          placeholder: "https://…/stage.jpg",
          hint: "One image link per line. Shown under the booking form of this venue's gigs.",
        },
        {
          key: "portfolio_videos",
          label: "Videos of the venue",
          type: "textarea",
          wide: true,
          placeholder: "https://www.youtube.com/watch?v=…",
          hint: "One YouTube link per line. They play on the booking page.",
        },
      ],
    },
    {
      title: "Paying invoices online",
      fields: [
        {
          key: "online_fee_percent",
          label: "Online payment fee (%)",
          type: "number",
          placeholder: "0",
          hint: "Added on top when this venue pays an artist's invoice through Cashfree (GST included). Empty or 0 = no fee. Bank transfers never carry it.",
          wide: true,
        },
      ],
    },
    {
      title: "Portal subscription",
      fields: [
        { key: "subscription_amount", label: "Price (₹, before GST)", type: "number", placeholder: "0", hint: "0 or empty = free" },
        {
          key: "subscription_period",
          label: "Billed every",
          type: "select",
          options: [
            { value: "monthly", label: "Month" },
            { value: "quarterly", label: "Quarter" },
            { value: "yearly", label: "Year" },
          ],
        },
        {
          key: "subscription_paid_until",
          label: "Paid until",
          type: "date",
          hint: "The day paid time runs out. Empty: a 7-day grace starts today. Extend it for payments made outside the portal.",
          wide: true,
        },
      ],
    },
  ],
  promoter: [],
}

const extraKeys = (kind: AccountKind) => SECTIONS[kind].flatMap((s) => s.fields.map((f) => f.key))
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v))

/** Create or edit an artist, venue or promoter login. */
export function AccountDialog({
  kind,
  open,
  account,
  companies = [],
  onClose,
  onSaved,
}: {
  kind: AccountKind
  open: boolean
  account?: EditableAccount | null
  /** Venue companies to put a venue under (venues only). */
  companies?: { id: string; name: string }[]
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const venue = kind === "venue"
  // Venues added with only a phone have a stand-in email that isn't worth showing or editing.
  const noEmail = Boolean(account?.no_email)
  const [f, setF] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!open) return
    const base: Record<string, string> = {
      name: str(account?.name),
      email: account?.no_email ? "" : str(account?.email),
      phone: str(account?.phone),
      password: "",
      pin: "",
      company_id: str(account?.company_id),
    }
    for (const k of extraKeys(kind)) base[k] = str(account?.[k])
    setF(base)
  }, [open, account, kind])
  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))

  const save = async () => {
    const body: Record<string, string> = { name: f.name, email: f.email, phone: f.phone }
    for (const k of extraKeys(kind)) body[k] = f[k] ?? ""
    if (f.password) body.password = f.password
    if (venue) {
      body.company_id = f.company_id ?? ""
      if (f.pin) body.pin = f.pin
    }
    if (account) {
      await adminWrite(`/api/admin/accounts/${encodeURIComponent(account.id)}`, "PATCH", body)
      onSaved(
        f.pin
          ? `Saved. ${f.name} signs in with ${f.phone} and the new PIN ${f.pin}. Send it to them on WhatsApp.`
          : f.password
            ? `Saved. ${f.name} has been signed out and must use the new password.`
            : "Saved.",
      )
    } else {
      const r = await adminWrite<{ promoter_code: string | null }>(`/api/admin/${ROUTE[kind]}`, "POST", body)
      onSaved(
        venue && f.pin
          ? `${f.name} can now sign in at the venue login with ${f.phone} and PIN ${f.pin}. Send it to them on WhatsApp.`
          : `${f.name} can now sign in with ${f.email}.` + (r.promoter_code ? ` Promoter code: ${r.promoter_code}.` : ""),
      )
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`${account ? "Edit" : "Add"} ${kind}`}
      description={
        venue
          ? account
            ? "Leave the PIN empty to keep it."
            : "The venue signs in with its phone number and a 4-digit PIN. Send both to them yourself."
          : account
            ? "Leave the password empty to keep it."
            : `Creates a ${kind} login. Share the email and password with them yourself.`
      }
      submitLabel={account ? "Save changes" : `Add ${kind}`}
      onSubmit={save}
    >
      <Field label={kind === "venue" ? "Venue name" : "Name"}>
        <input className="admin-field" value={f.name ?? ""} onChange={set("name")} required />
      </Field>
      {venue ? (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Phone (login)" hint="The venue signs in with this number">
              <input type="tel" className="admin-field" value={f.phone ?? ""} onChange={set("phone")} required={!account || !!account.has_pin} />
            </Field>
            <Field
              label={account?.has_pin ? "New 4-digit PIN" : "4-digit PIN"}
              hint={account?.has_pin ? "Empty keeps the current PIN" : account ? "Set one so they can sign in with their phone" : undefined}
            >
              <input
                className="admin-field tracking-[0.3em]"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                value={f.pin ?? ""}
                onChange={(e) => setF((s) => ({ ...s, pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                placeholder="1234"
                autoComplete="off"
                required={!account}
              />
            </Field>
          </div>
          <Field label="Company" hint="For a company running several venues: it signs in once and switches between them.">
            <select className="admin-field" value={f.company_id ?? ""} onChange={set("company_id")}>
              <option value="">No company</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Email (login)">
            <input type="email" className="admin-field" value={f.email ?? ""} onChange={set("email")} required />
          </Field>
          <Field label="Phone">
            <input type="tel" className="admin-field" value={f.phone ?? ""} onChange={set("phone")} />
          </Field>
        </div>
      )}
      {SECTIONS[kind].map((section) => (
        <div key={section.title} className="space-y-4 border-t border-white/10 pt-4">
          <p className="micro text-[#F4EFE6]/78">{section.title}</p>
          <div className="grid gap-5 sm:grid-cols-2">
            {section.fields.map((x) => (
              <div key={x.key} className={x.wide ? "sm:col-span-2" : undefined}>
                <Field label={x.label} hint={x.hint}>
                  {x.type === "select" ? (
                    <select className="admin-field" value={f[x.key] || x.options?.[0]?.value} onChange={set(x.key)}>
                      {x.options?.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : x.type === "textarea" ? (
                    <textarea
                      className="admin-field min-h-[70px] resize-y"
                      value={f[x.key] ?? ""}
                      onChange={set(x.key)}
                      placeholder={x.placeholder}
                    />
                  ) : (
                    <input
                      type={x.type ?? "text"}
                      step={x.type === "number" ? "any" : undefined}
                      className="admin-field"
                      value={f[x.key] ?? ""}
                      onChange={set(x.key)}
                      placeholder={x.placeholder}
                    />
                  )}
                </Field>
              </div>
            ))}
          </div>
        </div>
      ))}
      {venue ? (
        <div className="space-y-4 border-t border-white/10 pt-4">
          <p className="micro text-[#F4EFE6]/78">Email login (optional)</p>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Email" hint={noEmail ? "None yet" : undefined}>
              <input type="email" className="admin-field" value={f.email ?? ""} onChange={set("email")} />
            </Field>
            <Field label={account ? "New password" : "Password"} hint="Only if they also sign in by email · 8+ characters">
              <input
                type="password"
                className="admin-field"
                value={f.password ?? ""}
                onChange={set("password")}
                autoComplete="new-password"
                minLength={8}
              />
            </Field>
          </div>
        </div>
      ) : (
        <Field label={account ? "New password" : "Password"} hint="At least 8 characters">
          <input
            type="password"
            className="admin-field"
            value={f.password ?? ""}
            onChange={set("password")}
            autoComplete="new-password"
            minLength={8}
            required={!account}
          />
        </Field>
      )}
    </FormDialog>
  )
}
