import type { NamedEngagement } from "@/lib/server/engagement"

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "2-digit" }) : "—"

/** What each engagement number means, in one line, for under a table. */
export const ENGAGEMENT_KEY =
  "Per gig is requests, upvotes, dedications and follows added up, divided by gigs played. Engagement rate is the share of booked guests who requested or upvoted a song; it shows for gigs with a guest list."

/**
 * Engagement by artist or by venue: one row each, most engaging first. `tips` adds the tips column
 * (admin only; venues never see tips).
 */
export function EngagementTable({ rows, first, tips = false, empty }: { rows: NamedEngagement[]; first: string; tips?: boolean; empty: string }) {
  if (!rows.length) return <p className="fine mt-3 text-[13px]!">{empty}</p>
  const num = "py-2.5 pl-3 text-right tabular-nums"
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[640px] text-[13px]">
        <thead>
          <tr className="micro text-left text-[#F4EFE6]/55">
            <th className="py-2 font-normal">{first}</th>
            <th className="py-2 pl-3 text-right font-normal">Gigs</th>
            <th className="py-2 pl-3 text-right font-normal">Requests</th>
            <th className="py-2 pl-3 text-right font-normal">Upvotes</th>
            <th className="py-2 pl-3 text-right font-normal">Dedications</th>
            {tips && <th className="py-2 pl-3 text-right font-normal">Tips</th>}
            <th className="py-2 pl-3 text-right font-normal">Follows</th>
            <th className="py-2 pl-3 text-right font-normal">Per gig</th>
            <th className="py-2 pl-3 text-right font-normal">Rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.07]">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="py-2.5 pr-3">
                <span className="block font-medium">{r.name}</span>
                <span className="block text-[11.5px] text-[#F4EFE6]/50">Last played {day(r.last_gig)}</span>
              </td>
              <td className={num}>{r.gigs}</td>
              <td className={num}>{r.requests}</td>
              <td className={num}>{r.upvotes}</td>
              <td className={num}>{r.dedications}</td>
              {tips && <td className={num}>{r.tips}</td>}
              <td className={num}>{r.follows}</td>
              <td className={`${num} font-semibold`}>{r.per_gig}</td>
              <td className={`${num} ${r.rate === null ? "text-[#F4EFE6]/40" : ""}`}>{r.rate === null ? "—" : `${r.rate}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
