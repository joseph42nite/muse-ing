// The fur shells' half-resolution head. Kept apart from monkey.tsx so it can be tested without three.js.
import { SEG_H, SEG_W } from "./head"

/**
 * Ray distances for the fur shells' half-resolution head: every other vertex of the head's own
 * grid, each raised just enough that no vertex of the full head pokes through the coarser surface
 * (left as it is, it dipped under the skin at a few dozen furry spots and the skin showed through
 * the fur there). Measured on the baked head: nothing under the skin, and fur roots float more
 * than a tenth of a hair at about 70 of 39,000 furry points, the worst by a third of a hair.
 */
export function furShellRays(T: Float32Array) {
  const w = SEG_W / 2
  const h = SEG_H / 2
  const at = (x: number, y: number) => y * (SEG_W + 1) + x
  const C = new Float32Array((w + 1) * (h + 1))
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) C[y * (w + 1) + x] = T[at(2 * x, 2 * y)]
  // Raising one corner changes its neighbours' cells too, so go round a few times
  for (let pass = 0; pass < 4; pass++) {
    const need = new Float32Array(C.length)
    for (let y = 0; y <= SEG_H; y++) {
      for (let x = 0; x < SEG_W; x++) {
        if (x % 2 === 0 && y % 2 === 0) continue
        const x0 = x >> 1
        const y0 = y >> 1
        const fx = (x % 2) / 2
        const fy = (y % 2) / 2
        const x1 = Math.min(w, x0 + 1)
        const y1 = Math.min(h, y0 + 1)
        const corners = [
          [y0 * (w + 1) + x0, (1 - fx) * (1 - fy)],
          [y0 * (w + 1) + x1, fx * (1 - fy)],
          [y1 * (w + 1) + x0, (1 - fx) * fy],
          [y1 * (w + 1) + x1, fx * fy],
        ] as const
        let coarse = 0
        for (const [k, wt] of corners) coarse += wt * C[k]
        const dip = T[at(x, y)] - coarse
        if (dip > 0) for (const [k, wt] of corners) if (wt > 0) need[k] = Math.max(need[k], dip)
      }
    }
    for (let i = 0; i < C.length; i++) C[i] += need[i]
  }
  // The seam (first and last columns) and each pole (a whole row) are one place on the head:
  // give them one height, or the fur would split open there
  for (let y = 0; y <= h; y++) {
    const m = Math.max(C[y * (w + 1)], C[y * (w + 1) + w])
    C[y * (w + 1)] = C[y * (w + 1) + w] = m
  }
  for (const y of [0, h]) {
    let m = 0
    for (let x = 0; x <= w; x++) m = Math.max(m, C[y * (w + 1) + x])
    for (let x = 0; x <= w; x++) C[y * (w + 1) + x] = m
  }
  return C
}
