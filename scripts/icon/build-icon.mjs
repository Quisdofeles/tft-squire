// Builds the app icon from the brand vectors (dev only, run by hand when the icon changes):
//
//   node scripts/icon/build-icon.mjs --preview <folder>   preview sheet only (writes nothing in the repo)
//   node scripts/icon/build-icon.mjs --write              writes the icon files below
//
// The icon is one of the app's glass cards with the full brand mark inside (round 6):
// - The tile uses the card recipe from src/renderer/src/styles/tokens.css, read from that file so
//   the two never drift apart: the fill is --glass-bg composited over the app's base
//   (--c-void; an icon can't blur what's behind it, so the glass is faked with its solid result),
//   the border is --line of --glass-border, and the corners are --r-card on a CARD_REM-sized card.
//   No other effects.
// - The mark is assets/brand/Icon.svg (the shaded helmet, the cream brush-stroke ring and the red
//   cherry blossoms), at every size.
// Each size is drawn on its own so the border stays one real pixel wide.
//
// Writes (--write):
//   build/icon.ico             installer, desktop / Start menu shortcuts, taskbar, File Explorer
//                              (electron-builder.yml win.icon); every size Windows asks for
//   build/icon.png             1024 px
//   assets/brand/app-icon.ico  the window icon (src/main/index.ts; assets/ ships with the app)
//   assets/brand/App_Icon.svg  the composed vector (at 256 px)
// The .ico stores 256 px as PNG and every smaller size as a plain 32-bit bitmap: Microsoft's
// format guidance, and some parts of Windows can't read small PNG icons.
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
/** The icon is drawn as a card this many rem wide (the corner radius comes out the same shape). */
const CARD_REM = 4
/** Space around the mark inside the tile (share of the tile). */
const MARK_PAD = 0.1

// ---- The card recipe, read from tokens.css ----
const tokens = readFileSync(join(root, 'src/renderer/src/styles/tokens.css'), 'utf8')
const token = (name) => {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)
  if (!m) throw new Error(`tokens.css has no ${name}`)
  return m[1].trim()
}
const rgba = (v) => {
  const resolved = v.replace(/var\((--[\w-]+)\)/g, (_, n) => token(n))
  const hex = /^#([0-9a-f]{6})$/i.exec(resolved)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1)
  const m = /rgba?\(([^)]+)\)/.exec(resolved)
  if (!m) throw new Error(`Can't read a color from "${v}"`)
  const p = m[1].split(',').map((x) => parseFloat(x))
  return [p[0], p[1], p[2], p[3] ?? 1]
}
const over = (top, base) => top.slice(0, 3).map((c, i) => Math.round(c * top[3] + base[i] * (1 - top[3])))
const toHex = (c) => '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('')
const rem = (v) => parseFloat(v) // tokens are in rem

const fill = toHex(over(rgba(token('--glass-bg')), rgba(token('--c-void'))))
const border = rgba(token('--glass-border'))
const radiusShare = rem(token('--r-card')) / CARD_REM
const lineSharePx = parseFloat(token('--line')) // px

const markSrc = readFileSync(join(brand, 'Icon.svg'), 'utf8')
const mark = {
  viewBox: /viewBox="([^"]+)"/.exec(markSrc)[1],
  body: markSrc.slice(markSrc.indexOf('>', markSrc.indexOf('<svg')) + 1, markSrc.lastIndexOf('</svg>'))
}

/** The icon at `size` px: the tile edge to edge, a 1 px border inside its edge, the mark centered. */
function iconSvg(size) {
  const r = size * radiusShare
  const line = Math.max(lineSharePx, size / 256) // 1 px, a little more at 256+ so it still reads
  const pad = size * MARK_PAD
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect x="0" y="0" width="${size}" height="${size}" rx="${r}" fill="${fill}"/>
  <rect x="${line / 2}" y="${line / 2}" width="${size - line}" height="${size - line}" rx="${r - line / 2}" fill="none" stroke="rgb(${border.slice(0, 3).join(',')})" stroke-opacity="${border[3]}" stroke-width="${line}"/>
  <svg x="${pad}" y="${pad}" width="${size - pad * 2}" height="${size - pad * 2}" viewBox="${mark.viewBox}">${mark.body}</svg>
</svg>`
}

const render = (size) => sharp(Buffer.from(iconSvg(size)), { density: 72 * 4 }).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer()

/** A 32-bit BMP icon entry (BITMAPINFOHEADER + bottom-up BGRA rows + the AND mask). */
async function bmpEntry(size) {
  const { data } = await sharp(await render(size)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // colour rows + mask rows
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4
      const d = ((size - 1 - y) * size + x) * 4
      pixels[d] = data[s + 2]
      pixels[d + 1] = data[s + 1]
      pixels[d + 2] = data[s]
      pixels[d + 3] = data[s + 3]
    }
  const maskRow = Math.ceil(size / 32) * 4
  const mask = Buffer.alloc(maskRow * size) // all 0: the alpha channel decides
  return Buffer.concat([header, pixels, mask])
}

/** A .ico: 256 px as PNG, the rest as bitmaps. */
async function ico(sizes) {
  const images = []
  for (const size of sizes) images.push({ size, data: size >= 256 ? await render(size) : await bmpEntry(size) })
  const head = Buffer.alloc(6 + images.length * 16)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16
    head.writeUInt8(size >= 256 ? 0 : size, e)
    head.writeUInt8(size >= 256 ? 0 : size, e + 1)
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(data.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...images.map((i) => i.data)])
}

console.log(`Card recipe from tokens.css: fill ${fill}, border rgba(${border.join(', ')}), radius ${(radiusShare * 100).toFixed(1)}%`)

if (write) {
  const icoFile = await ico(ICO_SIZES)
  writeFileSync(join(root, 'build/icon.ico'), icoFile)
  writeFileSync(join(brand, 'app-icon.ico'), icoFile)
  writeFileSync(join(root, 'build/icon.png'), await render(1024))
  writeFileSync(join(brand, 'App_Icon.svg'), iconSvg(256))
  console.log(`icon.ico: ${ICO_SIZES.join(', ')} px`)
}

if (preview) {
  mkdirSync(preview, { recursive: true })
  const pad = 28
  const colW = PREVIEW_SIZES.map((s) => Math.max(s, 40) + pad)
  const W = colW.reduce((a, b) => a + b, 0) + pad * 2
  const rowH = 256 + 2 * pad
  const backgrounds = ['#202020', '#f3f3f3']
  const layers = []
  const text = []
  for (const [bi, bg] of backgrounds.entries()) {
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
