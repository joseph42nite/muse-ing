import { qrMatrix } from "@/lib/qr"

const QUIET = 4 // modules of white a scanner needs around the code

/** A QR code drawn as SVG, black on white. Works in server and client components. */
export function QrSvg({ text, size = 240, className, label }: { text: string; size?: number; className?: string; label?: string }) {
  const m = qrMatrix(text)
  const n = m.length + QUIET * 2
  const path = m.flatMap((row, y) => row.map((on, x) => (on ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ""))).join("")
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label ?? "QR code"}
      className={className}
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
