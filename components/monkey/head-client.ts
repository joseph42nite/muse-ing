// The monkey's head data: the mesh's ray distances and his painted skin maps. It comes out the
// same on every visit, so it is baked into static files (scripts/bake-head.mjs) that the landing
// downloads; working it out takes several seconds of CPU even across a pool of workers. If the
// baked files cannot be loaded or decoded, it is computed in the browser instead, one slice per
// core, off the main thread. Started as early as possible (experience.tsx) and shared once done.
import { normalFromHeight, paintSkinRows, SEG_H, SEG_W, SKIN_H, SKIN_W, traceHead } from "./head"
import type { HeadTask } from "./head.worker"
import { bakedUrl } from "./head-urls"

/** A skin map: raw RGBA bytes when computed here, a decoded image when loaded from the baked files. */
export type SkinMap = Uint8Array<ArrayBuffer> | ImageBitmap

export interface HeadData {
  /** Ray distance of each head-mesh vertex, in SphereGeometry(1, SEG_W, SEG_H) order. */
  T: Float32Array
  albedo: SkinMap
  normal: SkinMap
  rough: SkinMap
  fur: SkinMap
}

type Painted = ReturnType<typeof paintSkinRows>

let pending: Promise<HeadData> | null = null

/** Splits 0..n into k nearly equal ranges. */
const slices = (n: number, k: number) => Array.from({ length: k }, (_, i) => [Math.floor((n * i) / k), Math.floor((n * (i + 1)) / k)] as const)

function assemble(T: Float32Array, parts: Painted[]): HeadData {
  const N = SKIN_W * SKIN_H
  const height = new Float32Array(N)
  const albedo = new Uint8Array(N * 4)
  const rough = new Uint8Array(N * 4)
  const fur = new Uint8Array(N * 4)
  let at = 0
  for (const p of parts) {
    height.set(p.height, at)
    albedo.set(p.albedo, at * 4)
    rough.set(p.rough, at * 4)
    fur.set(p.fur, at * 4)
    at += p.height.length
  }
  return { T, albedo, normal: normalFromHeight(height), rough, fur }
}

async function inWorkers(): Promise<HeadData> {
  const k = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))
  const pool = Array.from({ length: k }, () => new Worker(new URL("./head.worker.ts", import.meta.url)))
  let nextId = 0
  const run = <R>(w: Worker, job: HeadTask, transfer: Transferable[] = []) =>
    new Promise<R>((resolve, reject) => {
      const id = nextId++
      const onMsg = (e: MessageEvent) => {
        if (e.data?.id !== id) return
        w.removeEventListener("message", onMsg)
        resolve(e.data as R)
      }
      w.addEventListener("message", onMsg)
      w.addEventListener("error", reject, { once: true })
      w.postMessage({ ...job, id }, transfer)
    })
  try {
    const verts = (SEG_W + 1) * (SEG_H + 1)
    const traced = await Promise.all(slices(verts, k).map(([i0, i1], i) => run<{ T: Float32Array }>(pool[i], { kind: "trace", i0, i1 })))
    const T = new Float32Array(verts)
    traced.reduce((at, r) => (T.set(r.T, at), at + r.T.length), 0)
    const parts = await Promise.all(slices(SKIN_H, k).map(([r0, r1], i) => run<Painted>(pool[i], { kind: "paint", T, r0, r1 })))
    return assemble(T, parts)
  } finally {
    pool.forEach((w) => w.terminate())
  }
}

/** On the main thread, for browsers without module workers. */
function inline(): HeadData {
  const T = traceHead(0, (SEG_W + 1) * (SEG_H + 1))
  return assemble(T, [paintSkinRows(T, 0, SKIN_H)])
}

/** Downloads the baked head. The maps are lossless, and decoded untouched so they match the computed ones exactly. */
async function fromBaked(): Promise<HeadData> {
  const get = async (file: string) => {
    const res = await fetch(bakedUrl(file))
    if (!res.ok) throw new Error(`${file}: ${res.status}`)
    return res
  }
  const map = async (file: string) => {
    const bitmap = await createImageBitmap(await (await get(file)).blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" })
    if (bitmap.width !== SKIN_W || bitmap.height !== SKIN_H) throw new Error(`${file}: wrong size`)
    return bitmap
  }
  const [T, albedo, normal, rough, fur] = await Promise.all([
    get("t.bin").then(async (res) => new Float32Array(await res.arrayBuffer())),
    map("albedo.webp"),
    map("normal.webp"),
    map("rough.webp"),
    map("fur.webp"),
  ])
  if (T.length !== (SEG_W + 1) * (SEG_H + 1)) throw new Error("t.bin: wrong size")
  return { T, albedo, normal, rough, fur }
}

const compute = () => (typeof Worker === "undefined" ? Promise.resolve().then(inline) : inWorkers().catch(inline))

/** The head data, loaded once and shared. Safe to call early and often. */
export function loadHead(): Promise<HeadData> {
  pending ??= fromBaked().catch(compute)
  return pending
}
