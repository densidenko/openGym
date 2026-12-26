#!/usr/bin/env node
// Renders one of openGym's own exercise animations into catalogue/media-own:
//
//   cd scripts/media/own-animation && npm install && npx playwright install chromium
//   node render.mjs 12019                      clip/<id>.mp4, clip/<id>.webp, still/<id>.webp
//   node render.mjs 12019 --frames 0,2.6,6     only those moments, as PNGs in --tmp (a preview)
//
// The scene (scene.js) is a three.js mannequin; exercises/<id>.js holds the poses, tempo and cues.
// Output is square, --px pixels (360 by default, rendered at 2x and scaled down), --fps 30.
// These files are ours (AGPL), unlike catalogue/media; see catalogue/media-own/NOTICE.md.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def }
const id = args.find(a => /^\d{4,5}$/.test(a))
if (!id || !fs.existsSync(path.join(HERE, 'exercises', id + '.js'))) {
  console.error('usage: node render.mjs <id> [--px 360] [--fps 30] [--frames t1,t2] [--tmp dir]')
  process.exit(1)
}
const PX = +opt('px', 360), FPS = +opt('fps', 30), SIZE = PX * 2
const tmp = opt('tmp', fs.mkdtempSync(path.join(os.tmpdir(), 'own-anim-')))
fs.mkdirSync(tmp, { recursive: true })

const types = { '.js': 'text/javascript', '.html': 'text/html' }
const server = http.createServer((req, res) => {
  const file = path.join(HERE, decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!file.startsWith(HERE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end() }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
  res.end(fs.readFileSync(file))
}).listen(0)
const port = server.address().port

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } })
page.on('pageerror', e => { console.error(e); process.exit(1) })
page.on('console', m => m.type() === 'error' && console.error(m.text()))
await page.goto(`http://localhost:${port}/index.html?ex=${id}&size=${SIZE}`)
await page.waitForFunction(() => window.ready, null, { timeout: 60000 })
const duration = await page.evaluate(() => window.duration)

const shoot = async (t, file) => {
  await page.evaluate(t => window.frame(t), t)
  await page.locator('#stage').screenshot({ path: file })
}

const only = opt('frames')
if (only) {
  for (const t of only.split(',').map(Number)) await shoot(t, path.join(tmp, `t${t}.png`))
  console.log(`preview frames in ${tmp}`)
} else {
  const n = Math.round(duration * FPS)
  for (let i = 0; i < n; i++) {
    await shoot(i / FPS, path.join(tmp, `f${String(i).padStart(4, '0')}.png`))
    if (i % 30 === 0) process.stdout.write(`\rframe ${i}/${n}`)
  }
  console.log(`\rrendered ${n} frames (${duration.toFixed(1)} s at ${FPS} fps)`)
  const out = path.join(ROOT, 'catalogue/media-own')
  fs.mkdirSync(path.join(out, 'clip'), { recursive: true })
  fs.mkdirSync(path.join(out, 'still'), { recursive: true })
  const scale = `scale=${PX}:${PX}:flags=lanczos`
  const ff = (...a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a], { stdio: 'inherit' })
  ff('-framerate', String(FPS), '-i', path.join(tmp, 'f%04d.png'), '-vf', scale,
    '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-tune', 'animation', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-an', path.join(out, 'clip', id + '.mp4'))
  // Animated WebP for the Android release (VITE_CLIP_EXT=webp): every other frame, 15 fps.
  const small = path.join(tmp, 'small')
  fs.mkdirSync(small, { recursive: true })
  ff('-i', path.join(tmp, 'f%04d.png'), '-vf', `select='not(mod(n\\,2))',${scale}`, '-fps_mode', 'vfr', path.join(small, 's%04d.png'))
  const smallFrames = fs.readdirSync(small).sort().map(f => path.join(small, f))
  execFileSync('img2webp', ['-loop', '0', '-lossy', '-q', '50', '-m', '6', '-d', String(Math.round(2000 / FPS)), ...smallFrames, '-o', path.join(out, 'clip', id + '.webp')])
  // The still: the bottom of the correct rep (the exercise file names the moment).
  const stillAt = (await page.evaluate(() => window.stillAt)) ?? duration / 2
  const stillPng = path.join(tmp, 'still.png')
  // A plain figure, like every licensed still: no muscle panel, no badge.
  await page.evaluate(() => { for (const id of ['muscle', 'badge']) document.getElementById(id).style.display = 'none' })
  await shoot(stillAt, stillPng)
  execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', '-resize', String(PX), String(PX), stillPng, '-o', path.join(out, 'still', id + '.webp')])
  for (const f of [`clip/${id}.mp4`, `clip/${id}.webp`, `still/${id}.webp`])
    console.log(`${f}: ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(0)} KB`)
}
await browser.close()
server.close()
