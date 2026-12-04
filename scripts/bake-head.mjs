#!/usr/bin/env node
// Bakes the monkey's head for the landing page.
//
// His head (the mesh's ray distances and four 2048x1024 skin maps) is plain math that comes out
// the same on every visit, and takes several seconds of CPU to work out. So it is worked out
// once here and saved as static files the landing downloads instead:
//
//   public/muse/head/t.bin                           mesh ray distances (Float32, little-endian)
//   public/muse/head/{albedo,normal,rough,fur}.webp  skin maps, lossless
//   components/monkey/head-baked.json                which sculpt was baked, and a cache-busting version
//
// Usage:
//   npm run bake:head              re-bake after changing components/monkey/head.ts
//   node scripts/bake-head.mjs --check   fail if the baked files are missing or out of date (runs before every build)
//
// "Out of date" is judged by head.ts alone. It also uses clamp, clamp01, lerp and smooth from
// store.ts; re-bake by hand in the unlikely event those change.
import { Buffer } from "node:buffer"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const srcDir = join(root, "components/monkey")
const outDir = join(root, "public/muse/head")
const manifestPath = join(srcDir, "head-baked.json")
const MAPS = ["albedo", "normal", "rough", "fur"]
const FILES = ["t.bin", ...MAPS.map((m) => `${m}.webp`)]

const sha = (...bufs) => bufs.reduce((h, b) => h.update(b), createHash("sha256")).digest("hex")
const sourceHash = () => sha(readFileSync(join(srcDir, "head.ts")))

if (process.argv.includes("--check")) {
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : null
  const missing = FILES.filter((f) => !existsSync(join(outDir, f)))
  if (!manifest || missing.length || manifest.source !== sourceHash()) {
    console.error(
      missing.length
        ? `Baked head files are missing (${missing.join(", ")}).`
        : "components/monkey/head.ts has changed since the monkey's head was baked."
    )
    console.error("Run: npm run bake:head")
    process.exit(1)
  }
  process.exit(0)
}

const require = createRequire(import.meta.url)
const ts = require("typescript")
let sharp
try {
  sharp = require("sharp")
} catch {
  console.error("Baking needs the `sharp` image library (installed alongside Next.js). Run `npm install` and try again.")
  process.exit(1)
}

// head.ts and store.ts are dependency-free TypeScript: strip the types and load them as they are
const tmp = mkdtempSync(join(tmpdir(), "muse-head-"))
for (const name of ["head", "store"]) {
  const out = ts.transpileModule(readFileSync(join(srcDir, `${name}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  writeFileSync(join(tmp, `${name}.js`), out.outputText)
}
writeFileSync(join(tmp, "package.json"), '{"type":"commonjs"}')
const head = require(join(tmp, "head.js"))
rmSync(tmp, { recursive: true, force: true })

const { SEG_W, SEG_H, SKIN_W: W, SKIN_H: H } = head
const started = Date.now()
console.log("Sculpting the head...")
const T = head.traceHead(0, (SEG_W + 1) * (SEG_H + 1))
console.log("Painting the skin...")
const painted = head.paintSkinRows(T, 0, H)
const rgba = { albedo: painted.albedo, rough: painted.rough, fur: painted.fur, normal: head.normalFromHeight(painted.height) }

mkdirSync(outDir, { recursive: true })
const tBin = Buffer.from(T.buffer, T.byteOffset, T.byteLength)
writeFileSync(join(outDir, "t.bin"), tBin)
const written = [tBin]

for (const name of MAPS) {
  // Every map is opaque, so the alpha channel is dropped. The top row of the image is row 0 of the data.
  const rgb = Buffer.alloc(W * H * 3)
  for (let i = 0; i < W * H; i++) {
    rgb[i * 3] = rgba[name][i * 4]
    rgb[i * 3 + 1] = rgba[name][i * 4 + 1]
    rgb[i * 3 + 2] = rgba[name][i * 4 + 2]
  }
  const file = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toBuffer()
  // The skin has to come back bit for bit, or he would look different from the computed one
  const back = await sharp(file).removeAlpha().raw().toBuffer()
  if (!back.equals(rgb)) throw new Error(`${name}.webp did not survive encoding losslessly`)
  writeFileSync(join(outDir, `${name}.webp`), file)
  written.push(file)
  console.log(`  ${name}.webp ${(file.length / 1024).toFixed(0)} KB`)
}

const manifest = { source: sourceHash(), version: sha(...written).slice(0, 12) }
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n")
const total = written.reduce((n, b) => n + b.length, 0)
console.log(`Baked version ${manifest.version}: ${(total / 1024 / 1024).toFixed(2)} MB in ${((Date.now() - started) / 1000).toFixed(0)}s`)
