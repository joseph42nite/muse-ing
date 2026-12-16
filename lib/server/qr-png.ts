// A QR code as a PNG (for email, where SVG and data: images often don't show). Black on white, with the
// four-module quiet zone scanners need.
import zlib from "node:zlib"
import { qrMatrix } from "../qr"

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** `scale` pixels per module. */
export function qrPng(text: string, scale = 8): Buffer {
  const m = qrMatrix(text)
  const quiet = 4
  const modules = m.length + quiet * 2
  const size = modules * scale
  const raw = Buffer.alloc((size + 1) * size, 255) // 8-bit greyscale, one filter byte per row
  for (let y = 0; y < size; y++) {
    const row = y * (size + 1)
    raw[row] = 0
    const my = Math.floor(y / scale) - quiet
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - quiet
      if (my >= 0 && mx >= 0 && my < m.length && mx < m.length && m[my][mx]) raw[row + 1 + x] = 0
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}
