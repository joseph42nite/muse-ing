"use client"

import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Minus, Plus } from "lucide-react"
import { QrSvg } from "./qr-svg"
import type { Guest } from "./guest-list"

// The panels that open inside the guest list: add a guest, show a payment QR, and record money taken by hand.

export interface DoorTicketType {
  id: string
  name: string
  price: number
  admits?: number
  /** How many are left; null: no limit. */
  left: number | null
}
type Fetcher = typeof fetch

export const inr = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`

const FIELD =
  "w-full rounded-xl border border-white/20 bg-white/[0.04] px-3.5 py-2.5 text-[16px] text-[#F4EFE6] placeholder:text-[#F4EFE6]/60 focus:border-[#F4EFE6]/60 focus:outline-none"
const MAIN = "rounded-full bg-[#F4EFE6] px-5 py-2.5 text-[16px] font-medium text-[#14100a] hover:bg-white disabled:opacity-50"
const PLAIN = "rounded-full border border-white/25 px-5 py-2.5 text-[16px] text-[#F4EFE6] hover:border-[#F4EFE6]/60 disabled:opacity-50"

async function send(fetcher: Fetcher, url: string, method: string, body: unknown) {
  const res = await fetcher(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
  const data = await res?.json().catch(() => null)
  return res?.ok && data ? { data, error: null } : { data: null, error: (data?.error as string) ?? "Couldn't save that. Check the connection and try again." }
}

const Panel = ({ label, children }: { label: string; children: ReactNode }) => (
  <section aria-label={label} className="w-full space-y-4 rounded-2xl border border-white/15 bg-white/[0.04] p-4">
    {children}
  </section>
)
const Problem = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-[15px] text-[#ff9a9a]">
    {children}
  </p>
)

/** Adds a walk-in. They go on the list as not paid, and the list then offers the QR or paid by hand. */
export function AddGuest({
  eventId,
  types,
  fetcher,
  onAdded,
  onClose,
}: {
  eventId: string
  types: DoorTicketType[]
  fetcher: Fetcher
  onAdded: (g: Guest) => void
  onClose: () => void
}) {
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  // One ticket to start with when there's only one kind to choose.
  const [qty, setQty] = useState<Record<string, number>>(types.length === 1 && types[0].left !== 0 ? { [types[0].id]: 1 } : {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = types.reduce((s, t) => s + t.price * (qty[t.id] ?? 0), 0)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const r = await send(fetcher, "/api/venue/guests", "POST", { event_id: eventId, name, phone, email, tickets: qty })
    setBusy(false)
    if (r.data) onAdded(r.data.guest)
    else setError(r.error)
  }

  return (
    <Panel label="Add a guest">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-[15px]">
            <span>Name</span>
            <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
          </label>
          <label className="space-y-1.5 text-[15px]">
            <span>Phone number</span>
            <input className={FIELD} value={phone} onChange={(e) => setPhone(e.target.value)} required type="tel" autoComplete="off" />
          </label>
          <label className="space-y-1.5 text-[15px] sm:col-span-2">
            <span>Email (optional, to send their ticket)</span>
            <input className={FIELD} value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="off" />
          </label>
        </div>
        <ul className="space-y-3">
          {types.map((t) => {
            const n = qty[t.id] ?? 0
            const step = (by: number) => setQty((q) => ({ ...q, [t.id]: Math.max(0, n + by) }))
            return (
              <li key={t.id} className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[16px]">
                    {t.name} · {inr(t.price)}
                  </p>
                  <p className="text-[14px] text-[#F4EFE6]/80">
                    {[t.admits && t.admits > 1 ? `Lets in ${t.admits}` : "", t.left == null ? "" : t.left === 0 ? "Sold out" : `${t.left} left`]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" aria-label={`One less ${t.name}`} disabled={n === 0} onClick={() => step(-1)} className="rounded-full border border-white/25 p-2.5 disabled:opacity-40">
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-6 text-center text-[18px] tabular-nums">{n}</span>
                  <button type="button" aria-label={`One more ${t.name}`} disabled={t.left != null && n >= t.left} onClick={() => step(1)} className="rounded-full border border-white/25 p-2.5 disabled:opacity-40">
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
        {error && <Problem>{error}</Problem>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || total <= 0} className={MAIN}>
            {busy ? "Adding…" : `Add guest · ${inr(total)}`}
          </button>
          <button type="button" onClick={onClose} className={PLAIN}>
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  )
}

/** The guest scans this with their phone's camera and pays on Cashfree's page. Checks every few seconds until it's paid. */
export function PaymentQr({ guest, fetcher, onPaid, onClose }: { guest: Guest; fetcher: Fetcher; onPaid: (g: Guest) => void; onClose: () => void }) {
  const [qr, setQr] = useState<{ url: string; amount: number; fee: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      const res = await fetcher(`/api/venue/guests/payment?booking_id=${encodeURIComponent(guest.id)}`, { cache: "no-store" }).catch(() => null)
      const body = await res?.json().catch(() => null)
      if (stopped) return
      if (body?.guest?.paid) return onPaid(body.guest)
      if (body?.status === "failed" || body?.status === "cancelled") {
        setQr(null)
        return setError("This QR has run out. Make a new one.")
      }
      timer = setTimeout(check, 4000)
    }
    // A moment later, so React's double run in development doesn't make two orders.
    timer = setTimeout(async () => {
      const r = await send(fetcher, "/api/venue/guests/payment", "POST", { booking_id: guest.id })
      if (stopped) return
      if (!r.data) return setError(r.error)
      if (r.data.paid) return onPaid(r.data.guest)
      setQr(r.data)
      timer = setTimeout(check, 4000)
    }, 0)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onPaid is new on each render of the list; one QR per guest and attempt
  }, [guest.id, fetcher, attempt])

  return (
    <Panel label={`Payment QR for ${guest.name}`}>
      {qr ? (
        <div className="flex flex-col items-center text-center">
          <p className="text-[28px] font-semibold tabular-nums">{inr(qr.amount)}</p>
          {qr.fee > 0 && (
            <p className="text-[15px] text-[#F4EFE6]/80">
              {inr(guest.total_amount)} + {inr(qr.fee)} payment fee
            </p>
          )}
          <div className="mt-3 rounded-2xl bg-white p-2">
            <QrSvg text={qr.url} size={248} label={`Payment QR for ${guest.name}`} />
          </div>
          <p className="mt-3 max-w-xs text-[16px]">Ask {guest.name} to scan this with their phone camera. It opens a page to pay by UPI or card.</p>
          <p role="status" className="mt-2 text-[15px] text-[#F4EFE6]/80">
            Waiting for the payment. This changes to Paid by itself.
          </p>
        </div>
      ) : error ? (
        <Problem>{error}</Problem>
      ) : (
        <p className="text-[16px]">Making the QR…</p>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {error && (
          <button
            type="button"
            className={MAIN}
            onClick={() => {
              setError(null)
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
        )}
        <button type="button" onClick={onClose} className={PLAIN}>
          Close
        </button>
      </div>
    </Panel>
  )
}

export const METHOD_LABEL = { cash: "Cash", upi: "UPI", bank: "Bank transfer" } as const

/** Records money the guest paid without the QR: how, who got it, and a reference to find it by. */
export function MarkPaid({
  guest,
  company,
  fetcher,
  onPaid,
  onClose,
}: {
  guest: Guest
  company: string
  fetcher: Fetcher
  onPaid: (g: Guest) => void
  onClose: () => void
}) {
  const [method, setMethod] = useState<keyof typeof METHOD_LABEL | null>(null)
  const [paidTo, setPaidTo] = useState<"venue" | "company" | null>(null)
  const [ref, setRef] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    const r = await send(fetcher, "/api/venue/guests", "PATCH", { booking_id: guest.id, paid: true, method, paid_to: paidTo, ref })
    setBusy(false)
    if (r.data) onPaid(r.data.guest)
    else setError(r.error)
  }
  const choice = (on: boolean, label: string, pick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={pick}
      className={`rounded-full border px-4 py-2 text-[16px] ${on ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#14100a]" : "border-white/25 hover:border-[#F4EFE6]/60"}`}
    >
      {label}
    </button>
  )

  return (
    <Panel label={`Mark ${guest.name} paid`}>
      <p className="text-[18px] font-medium">{guest.name} paid {inr(guest.total_amount)}</p>
      <div className="space-y-2">
        <p className="text-[15px]">How did they pay?</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(METHOD_LABEL) as (keyof typeof METHOD_LABEL)[]).map((m) => choice(method === m, METHOD_LABEL[m], () => setMethod(m)))}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-[15px]">Who received the money?</p>
        <div className="flex flex-wrap gap-2">
          {choice(paidTo === "venue", "The venue", () => setPaidTo("venue"))}
          {choice(paidTo === "company", company, () => setPaidTo("company"))}
        </div>
      </div>
      {method && method !== "cash" && (
        <label className="block space-y-1.5 text-[15px]">
          <span>Payment reference (optional)</span>
          <input className={FIELD} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={80} autoComplete="off" />
          <span className="block text-[14px] text-[#F4EFE6]/80">Check the money is in the account, not only on the guest&apos;s screen.</span>
        </label>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={save} disabled={busy || !method || !paidTo} className={MAIN}>
          {busy ? "Saving…" : "Save as paid"}
        </button>
        <button type="button" onClick={onClose} className={PLAIN}>
          Cancel
        </button>
      </div>
    </Panel>
  )
}
