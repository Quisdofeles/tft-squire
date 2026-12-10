// Builds the app icon from the brand vectors (dev only, run by hand when the icon changes):
//
//   node scripts/icon/build-icon.mjs --preview <folder>   preview sheet only (writes nothing in the repo)
//   node scripts/icon/build-icon.mjs --write              writes the icon files below
//
// The icon: a rounded square tile of dark glass (near-black fill, lighter at the top, a soft inner
// depth and shadow, a faint paper edge highlight) with the brand mark inside: assets/brand/Icon.svg
// (the shaded helmet, the cream brush-stroke ring and the red cherry blossoms), at every size
// (the owner's choice, round 5: no simplified small version).
//
// Writes (--write):
//   build/icon.ico             installer, desktop / Start menu shortcuts, taskbar, File Explorer
//                              (electron-builder.yml win.icon); every size Windows asks for
//   build/icon.png             1024 px
//   assets/brand/app-icon.ico  the window icon (src/main/index.ts; assets/ ships with the app)
//   assets/brand/App_Icon.svg  the composed vector
// --preview: icon-<size>.png and preview-sheet.png (every size at 1:1 on dark and light).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

const root = resolve(import.meta.dirname, '../..')
const brand = join(root, 'assets/brand')
const arg = (name) => process.argv.indexOf(name)
const preview = arg('--preview') > 0 ? resolve(process.argv[arg('--preview') + 1]) : null
const write = arg('--write') > 0
if (!preview && !write) throw new Error('Pass --preview <folder> or --write')

/** Sizes in the .ico (Windows picks the closest for each place it shows the icon). */
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const PREVIEW_SIZES = [16, 24, 32, 48, 64, 128, 256]

/** An SVG file's inner markup and viewBox, to nest it inside the tile. */
function inner(file) {
  const src = readFileSync(join(brand, file), 'utf8')
  const viewBox = /viewBox="([^"]+)"/.exec(src)[1]
  const body = src.slice(src.indexOf('>', src.indexOf('<svg')) + 1, src.lastIndexOf('</svg>'))
  return { viewBox, body }
}

/** The tile, 1024 units: `inset` = margin around it, the mark fills `box`. */
function tileSvg({ mark, box, inset, radius }) {
  const s = 1024 - inset * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1d1b19"/>
      <stop offset="0.55" stop-color="#0c0b0a"/>
      <stop offset="1" stop-color="#050505"/>
    </linearGradient>
    <radialGradient id="depth" cx="0.5" cy="0.46" r="0.62">
      <stop offset="0" stop-color="#e8dcc8" stop-opacity="0.07"/>
      <stop offset="0.7" stop-color="#e8dcc8" stop-opacity="0.015"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e8dcc8" stop-opacity="0.55"/>
      <stop offset="0.35" stop-color="#e8dcc8" stop-opacity="0.14"/>
      <stop offset="0.8" stop-color="#e8dcc8" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#e8dcc8" stop-opacity="0.22"/>
    </linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.07"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="tile"><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${radius}"/></clipPath>
    <filter id="inner" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${s * 0.03}"/></filter>
  </defs>
  <rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${radius}" fill="url(#fill)"/>
  <g clip-path="url(#tile)">
    <rect x="${inset}" y="${inset}" width="${s}" height="${s}" fill="url(#depth)"/>
    <rect x="${inset}" y="${inset}" width="${s}" height="${s * 0.5}" fill="url(#sheen)"/>
    <rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${radius}" fill="none" stroke="#000000" stroke-opacity="0.85" stroke-width="${s * 0.06}" filter="url(#inner)"/>
  </g>
  <rect x="${inset + 3}" y="${inset + 3}" width="${s - 6}" height="${s - 6}" rx="${radius - 3}" fill="none" stroke="url(#edge)" stroke-width="6"/>
  <svg x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" viewBox="${mark.viewBox}">${mark.body}</svg>
</svg>`
}

const icon = tileSvg({ mark: inner('Icon.svg'), box: { x: 92, y: 92, w: 840, h: 840 }, inset: 24, radius: 210 })

const render = (size) => sharp(Buffer.from(icon), { density: 300 }).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer()

/** A .ico holding PNG images (supported since Windows Vista). */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ size, png }, i) => {
    const e = 6 + i * 16
    head.writeUInt8(size >= 256 ? 0 : size, e)
    head.writeUInt8(size >= 256 ? 0 : size, e + 1)
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(png.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...images.map((i) => i.png)])
}

if (write) {
  const images = []
  for (const size of ICO_SIZES) images.push({ size, png: await render(size) })
  const icoFile = ico(images)
  writeFileSync(join(root, 'build/icon.ico'), icoFile)
  writeFileSync(join(brand, 'app-icon.ico'), icoFile)
  writeFileSync(join(root, 'build/icon.png'), await render(1024))
  writeFileSync(join(brand, 'App_Icon.svg'), icon)
  console.log(`icon.ico: ${ICO_SIZES.join(', ')} px`)
}

if (preview) {
  mkdirSync(preview, { recursive: true })
  const pad = 28
  const colW = PREVIEW_SIZES.map((s) => Math.max(s, 40) + pad)
  const W = colW.reduce((a, b) => a + b, 0) + pad * 2
  const rowH = 256 + 2 * pad
  const layers = []
  const text = []
  for (const [bi, bg] of ['#1b1b1b', '#f3f3f3'].entries()) {
    const y = bi * rowH
    layers.push({ input: { create: { width: W, height: rowH, channels: 4, background: bg } }, left: 0, top: y })
    let x = pad
    for (const [ci, size] of PREVIEW_SIZES.entries()) {
      const png = await render(size)
      if (!bi) writeFileSync(join(preview, `icon-${size}.png`), png)
      layers.push({ input: png, left: x, top: y + pad + Math.round((256 - size) / 2) })
      text.push(`<text x="${x}" y="${y + 20}" font-family="Segoe UI, sans-serif" font-size="14" fill="${bi ? '#555' : '#999'}">${size}px</text>`)
      x += colW[ci]
    }
  }
  layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${rowH * 2}">${text.join('')}</svg>`), left: 0, top: 0 })
  await sharp({ create: { width: W, height: rowH * 2, channels: 4, background: '#808080' } }).composite(layers).png().toFile(join(preview, 'preview-sheet.png'))
  console.log(`Preview: ${preview}`)
}
