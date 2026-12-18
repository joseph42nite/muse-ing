"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Check, RotateCcw } from "lucide-react"
import { Button } from "@/components/button"
import { AdminTable, PageHeader, StatusBadge, type Column } from "../admin-table"
import { dateTime, useAdminData } from "../use-admin-data"

interface FeedbackRow {
  id: string
  role: string
  name: string
  email: string
  phone: string | null
  kind: "complaint" | "suggestion"
  message: string
  page: string | null
  status: "open" | "resolved"
  resolved_at: string | null
  created_at: string
}

export default function FeedbackPage() {
  const { data, error, loading, reload } = useAdminData<FeedbackRow[]>("/api/admin/feedback")
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const setStatus = async (row: FeedbackRow, status: FeedbackRow["status"]) => {
    setBusy(row.id)
    setActionError(null)
    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
      if (res.status === 401 || res.status === 403) {
        window.location.href = "/login"
        return
      }
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`)
      await reload()
      // The menu badge is counted in the layout; refresh it too.
      router.refresh()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const columns: Column<FeedbackRow>[] = [
    { header: "Received", cell: (f) => <span className="whitespace-nowrap text-[15px] text-muted-foreground">{dateTime(f.created_at)}</span> },
    {
      header: "From",
      cell: (f) => (
        <div>
          <div className="font-medium">{f.name}</div>
          <div className="micro mt-0.5 text-[9px]! text-[#F4EFE6]/78">{f.role}</div>
          <a className="text-[14px] text-primary underline" href={`mailto:${f.email}`}>
            {f.email}
          </a>
          {f.phone && <div className="text-[14px] text-muted-foreground">{f.phone}</div>}
        </div>
      ),
    },
    {
      header: "Type",
      cell: (f) => (
        <span
          className={
            f.kind === "complaint"
              ? "micro inline-flex h-6 items-center rounded-full border border-[#D92323]/50 px-2.5 text-[9px]! text-[#ff7a7a]"
              : "micro inline-flex h-6 items-center rounded-full border border-[#F4EFE6]/30 px-2.5 text-[9px]! text-[#F4EFE6]/80"
          }
        >
          {f.kind}
        </span>
      ),
    },
    {
      header: "Message",
      cell: (f) => (
        <div className="min-w-64 max-w-lg">
          <p className="whitespace-pre-wrap break-words text-[15px]">{f.message}</p>
          {f.page && <p className="mt-1 text-[14px] text-muted-foreground">Sent from {f.page}</p>}
        </div>
      ),
    },
    {
      header: "Status",
      cell: (f) => <StatusBadge status={f.status} />,
    },
    {
      header: "Actions",
      className: "text-right",
      cell: (f) => (
        <div className="flex justify-end">
          {f.status === "open" ? (
            <Button size="sm" disabled={busy === f.id} onClick={() => setStatus(f, "resolved")}>
              <Check className="h-3.5 w-3.5" />
              Mark resolved
            </Button>
          ) : (
            <Button variant="secondary" size="sm" disabled={busy === f.id} onClick={() => setStatus(f, "open")}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen
            </Button>
          )}
        </div>
      ),
    },
  ]

  const open = data?.filter((f) => f.status === "open").length ?? 0

  return (
    <div className="space-y-6">
      <PageHeader
        title="Complaints & suggestions"
        subtitle="Sent by artists, venues and promoters from the bottom of their menu. Reply by email or phone, then mark it resolved."
      />
      {actionError && (
        <p role="alert" className="text-[15px] text-[#ff7a7a]">
          Couldn&apos;t save: {actionError}
        </p>
      )}
      <AdminTable
        title="All messages"
        description={data ? `${open} open · ${data.length} in all` : undefined}
        columns={columns}
        rows={data}
        loading={loading}
        error={error}
        empty="Nothing yet. Messages sent from the artist, venue and promoter menus land here."
      />
    </div>
  )
}
