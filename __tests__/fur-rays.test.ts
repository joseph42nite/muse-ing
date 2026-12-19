/**
 * @jest-environment node
 */
import { describe, it, expect } from "@jest/globals"
import fs from "fs"
import path from "path"
import { furShellRays } from "@/components/monkey/fur-rays"
import { SEG_H, SEG_W } from "@/components/monkey/head"

// The baked head's ray distances, as the landing downloads them
const buf = fs.readFileSync(path.join(__dirname, "../public/muse/head/t.bin"))
const T = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))
const w = SEG_W / 2
const h = SEG_H / 2

describe("furShellRays", () => {
  const C = furShellRays(T)

  it("keeps the fur's coarse head outside the full head everywhere", () => {
    let worst = 0
    for (let y = 0; y <= SEG_H; y++) {
      for (let x = 0; x <= SEG_W; x++) {
        const x0 = Math.min(w - 1, x >> 1)
        const y0 = Math.min(h - 1, y >> 1)
        const fx = x / 2 - x0
        const fy = y / 2 - y0
        const c =
          (1 - fx) * (1 - fy) * C[y0 * (w + 1) + x0] +
          fx * (1 - fy) * C[y0 * (w + 1) + x0 + 1] +
          (1 - fx) * fy * C[(y0 + 1) * (w + 1) + x0] +
          fx * fy * C[(y0 + 1) * (w + 1) + x0 + 1]
        worst = Math.max(worst, T[y * (SEG_W + 1) + x] - c)
      }
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it("lifts it only slightly where there is fur", async () => {
    const sharp = require("sharp")
    const { data, info } = await sharp(path.join(__dirname, "../public/muse/head/fur.webp")).raw().ensureAlpha().toBuffer({ resolveWithObject: true })
    // Row 0 of the map is v = 0, the bottom of the sphere's grid
    const fur = (x: number, y: number) => {
      const o = (Math.round((1 - y / SEG_H) * (info.height - 1)) * info.width + Math.round((x / SEG_W) * (info.width - 1))) * 4
      return { density: data[o] / 255, length: 0.065 * (0.25 + data[o + 1] / 255) }
    }
    let furry = 0
    let floating = 0
    let worst = 0
    for (let y = 1; y < SEG_H; y++) {
      for (let x = 0; x < SEG_W; x++) {
        const { density, length } = fur(x, y)
        if (density < 0.03) continue
        furry++
        const x0 = x >> 1
        const y0 = y >> 1
        const fx = x / 2 - x0
        const fy = y / 2 - y0
        const at = (i: number, j: number) => C[Math.min(h, j) * (w + 1) + Math.min(w, i)]
        const c = (1 - fx) * (1 - fy) * at(x0, y0) + fx * (1 - fy) * at(x0 + 1, y0) + (1 - fx) * fy * at(x0, y0 + 1) + fx * fy * at(x0 + 1, y0 + 1)
        const lift = (c - T[y * (SEG_W + 1) + x]) / length
        worst = Math.max(worst, lift)
        if (lift > 0.1) floating++
      }
    }
    // Roots float more than a tenth of a hair at well under 1% of furry points, never by half a hair
    expect(floating / furry).toBeLessThan(0.005)
    expect(worst).toBeLessThan(0.5)
  })

  it("gives the seam and the poles one height each", () => {
    for (let y = 0; y <= h; y++) expect(C[y * (w + 1)]).toBe(C[y * (w + 1) + w])
    for (const y of [0, h]) expect(new Set(C.slice(y * (w + 1), (y + 1) * (w + 1))).size).toBe(1)
  })
})
