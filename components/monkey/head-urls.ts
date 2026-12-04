// Where the monkey's baked head lives (written by scripts/bake-head.mjs). Kept apart from
// head-client.ts so the server-rendered page can preload the files without pulling in the workers.
import baked from "./head-baked.json"

/** The version in the URL changes with every bake, so the files can be cached for good. */
export const bakedUrl = (file: string) => `/muse/head/${file}?v=${baked.version}`

export const BAKED_HEAD_URLS = ["t.bin", "albedo.webp", "normal.webp", "rough.webp", "fur.webp"].map(bakedUrl)
