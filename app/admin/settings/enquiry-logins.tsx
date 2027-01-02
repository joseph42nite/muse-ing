"use client"

import type React from "react"
import { useState } from "react"
import { useAdminData, shortDate } from "../use-admin-data"
import { adminWrite, ErrorNote, Field } from "../admin-form"
import { Button } from "@/components/button"

interface Login {
  id: string
  name: string
  email: string
  created_at: string
}

const EMPTY = { name: "", email: "", password: "" }

/**
 * Logins for someone who follows up booking enquiries: Today, Enquiries, job invoices and the calendar, without our
 * commission, artists' details or settings. They sign in at the admin sign-in like an admin.
 */
export function EnquiryLogins() {
  const { data, error, loading, reload } = useAdminData<Login[]>("/api/admin/enquiry-logins")
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }))

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setFormError(null)
    try {
      await adminWrite("/api/admin/enquiry-logins", "POST", f)
      setNotice(`${f.name} can now sign in with ${f.email.trim().toLowerCase()} at the admin sign-in and will see Today, Enquiries, Invoices and the calendar.`)
      setF(EMPTY)
      void reload()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (l: Login) => {
    if (!window.confirm(`Remove ${l.name}'s login? They'll be signed out and can't sign in again.`)) return
    try {
      await adminWrite(`/api/admin/enquiry-logins/${encodeURIComponent(l.id)}`, "DELETE")
      setNotice(`${l.name}'s login was removed.`)
      void reload()
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Couldn't remove the login.")
    }
  }

  return (
    <section className="admin-panel max-w-3xl space-y-5 p-6">
      <div>
        <h2 className="text-lg text-[#F4EFE6]">Enquiries-only logins</h2>
        <p className="text-[14px] text-[#F4EFE6]/78">
          For someone who follows up booking enquiries. They sign in at the admin sign-in and see Today (who to call), Enquiries, the invoices of
          converted enquiries and every artist&apos;s calendar. They can make and download invoices, but never see our commission or what the
          artist gets, and can&apos;t record payments.
        </p>
      </div>
      {notice && <p className="rounded-xl border border-white/10 px-3 py-2 text-[15px]">{notice}</p>}
      {error && <ErrorNote>Couldn&apos;t load the logins: {error}</ErrorNote>}
      {loading && !data ? (
        <p className="micro text-[#F4EFE6]/78">Loading…</p>
      ) : data && data.length > 0 ? (
        <ul className="divide-y divide-white/10 rounded-2xl border border-white/10">
          {data.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <div className="font-medium">{l.name}</div>
                <div className="text-[14px] text-[#F4EFE6]/85">
                  {l.email} · added {shortDate(l.created_at)}
                </div>
              </div>
              <Button variant="secondary" size="sm" type="button" onClick={() => void remove(l)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-[#F4EFE6]/78">No Enquiries-only logins yet.</p>
      )}
      <form onSubmit={add} className="space-y-4 rounded-2xl border border-white/10 p-4">
        <p className="micro text-[#F4EFE6]/78">Add a login</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input className="admin-field" value={f.name} onChange={set("name")} required />
          </Field>
          <Field label="Email" hint="What they sign in with">
            <input className="admin-field" type="email" value={f.email} onChange={set("email")} required autoComplete="off" />
          </Field>
        </div>
        <Field label="Password" hint="At least 8 characters. Share it with them yourself.">
          <input className="admin-field" type="password" value={f.password} onChange={set("password")} required minLength={8} autoComplete="new-password" />
        </Field>
        {formError && <ErrorNote>{formError}</ErrorNote>}
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? "Adding…" : "Add login"}
        </Button>
      </form>
    </section>
  )
}
