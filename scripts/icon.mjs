import fs from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
const source = fs.readFileSync('public/roundtable.svg')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const icons = sizes.map(width => new Resvg(source, { fitTo: { mode: 'width', value: width } }).render().asPng())
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let start = header.length
icons.forEach((img, i) => {
  const offset = 6 + i * 16
  header[offset] = header[offset + 1] = sizes[i] % 256
  header.writeUInt16LE(1, offset + 4)
  header.writeUInt16LE(32, offset + 6)
  header.writeUInt32LE(img.length, offset + 8)
  header.writeUInt32LE(start, offset + 12)
  start += img.length
})
fs.writeFileSync('electron/roundtable.png', icons.at(-1))
export const ico = Buffer.concat([header, ...icons])
