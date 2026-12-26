// The browser half of render.mjs: a glossy mannequin, built from lathe shapes and placed joint by
// joint from a 2D side-view pose, on a dark floor with a soft bloom. window.frame(t) draws one
// frame of the exercise the page was opened with (?ex=<id>, see exercises/).
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

const params = new URLSearchParams(location.search)
const SIZE = +params.get('size') || 720
const { default: choreo } = await import(`./exercises/${params.get('ex')}.js`)

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(SIZE, SIZE)
renderer.setPixelRatio(1)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
document.getElementById('stage').prepend(renderer.domElement)

const BG = 0x1b1f24
const scene = new THREE.Scene()
scene.background = new THREE.Color(BG)
scene.fog = new THREE.Fog(BG, 4.5, 9)
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1c20, 0.7))
const key = new THREE.DirectionalLight(0xffffff, 2.4)
key.position.set(1.5, 4, 3)
key.castShadow = true
key.shadow.mapSize.set(1024, 1024)
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 10 })
key.shadow.radius = 6
scene.add(key)
const rim = new THREE.DirectionalLight(0xa8c0ff, 2.2)
rim.position.set(-3, 2.5, -2)
scene.add(rim)
const fill = new THREE.DirectionalLight(0xffffff, 0.5)
fill.position.set(-1, 1, 4)
scene.add(fill)

const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.95 }))
floor.rotation.x = -Math.PI / 2
floor.receiveShadow = true
scene.add(floor)

// Glossy mannequin skin with a cool rim on the silhouette (a fresnel term added to the light).
const skin = new THREE.MeshPhysicalMaterial({ color: 0xe6e8eb, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 })
skin.onBeforeCompile = sh => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
    'float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);\n' +
    'outgoingLight += vec3(0.55, 0.65, 1.0) * fr * 0.35;\n#include <opaque_fragment>')
}
const shorts = new THREE.MeshPhysicalMaterial({ color: 0x1c1e22, roughness: 0.55, clearcoat: 0.3 })
const BLACK = new THREE.Color(0)
const iron = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.45, metalness: 0.6 })
const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.25, metalness: 1 })
const pad = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.7 })

const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m }
const UP = new THREE.Vector3(0, 1, 0)

// A limb from y=0 (radius r0) to y=len (radius r1), rounded at both ends, with an optional bulge.
function limbGeo(len, r0, r1, bulge = 0, bulgeAt = 0.4) {
  const pts = []
  const N = 24
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, Math.sin(a) * r0)) }
  for (let i = 1; i < N; i++) {
    const s = i / N
    const r = r0 + (r1 - r0) * s + bulge * Math.exp(-((s - bulgeAt) ** 2) / 0.05)
    pts.push(new THREE.Vector2(r, s * len))
  }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, len + Math.sin(a) * r1)) }
  const g = new THREE.LatheGeometry(pts, 32)
  g.translate(0, -len / 2, 0)
  return g
}
const ellipsoid = (rx, ry, rz) => { const g = new THREE.SphereGeometry(1, 32, 20); g.scale(rx, ry, rz); return g }

// A mesh stretched between two points: it is built along y around its middle.
function between(mesh, a, b) {
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize())
}
// A mesh placed in the frame of a body segment: `dir` is its long axis (in the side plane).
function orient(mesh, pos, dir) {
  mesh.position.copy(pos)
  mesh.quaternion.setFromUnitVectors(UP, dir.clone().normalize())
}

const L = { shin: 0.44, thigh: 0.45, torso: 0.5, upper: 0.29, fore: 0.27 }
const HIP_W = 0.1, SHOULDER_W = 0.19
const body = {
  thighs: [0, 1].map(() => shadowed(new THREE.Mesh(limbGeo(L.thigh, 0.052, 0.085, 0.012, 0.6), skin))),
  shins: [0, 1].map(() => shadowed(new THREE.Mesh(limbGeo(L.shin, 0.036, 0.052, 0.016, 0.65), skin))),
  feet: [0, 1].map(() => shadowed(new THREE.Mesh(ellipsoid(0.045, 0.125, 0.04), skin))),
  shortsLegs: [0, 1].map(() => shadowed(new THREE.Mesh(limbGeo(0.16, 0.088, 0.092), shorts))),
  upper: [0, 1].map(() => shadowed(new THREE.Mesh(limbGeo(L.upper, 0.04, 0.052, 0.006), skin))),
  fore: [0, 1].map(() => shadowed(new THREE.Mesh(limbGeo(L.fore, 0.028, 0.04, 0.006, 0.7), skin))),
  hands: [0, 1].map(() => shadowed(new THREE.Mesh(ellipsoid(0.035, 0.06, 0.028), skin))),
  pelvis: shadowed(new THREE.Mesh(ellipsoid(0.13, 0.11, 0.175), shorts)),
  belly: shadowed(new THREE.Mesh(limbGeo(0.22, 0.12, 0.135), skin)),
  chest: shadowed(new THREE.Mesh(ellipsoid(0.13, 0.19, 0.2), skin)),
  neck: shadowed(new THREE.Mesh(limbGeo(0.08, 0.045, 0.045), skin)),
  head: shadowed(new THREE.Mesh(ellipsoid(0.095, 0.12, 0.085), skin)),
  joints: Array.from({ length: 8 }, () => shadowed(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), skin))),
}
body.belly.geometry.scale(0.75, 1, 1.15)
for (const k of Object.keys(body)) for (const m of [body[k]].flat()) scene.add(m)

// Dumbbell: hex heads on a chrome handle, along z.
const dumbbell = new THREE.Group()
for (const s of [-1, 1]) {
  const h = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.075, 6), iron))
  h.rotation.x = Math.PI / 2
  h.position.z = s * 0.1
  dumbbell.add(h)
}
const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.14, 16), chrome)
handle.rotation.x = Math.PI / 2
dumbbell.add(handle)
scene.add(dumbbell)

// Flat bench, the rear foot rests on its near end.
function bench({ x0, x1, z, top }) {
  const g = new THREE.Group()
  const len = x1 - x0
  const p = shadowed(new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.3), pad))
  p.position.set((x0 + x1) / 2, top - 0.035, z)
  g.add(p)
  for (const x of [x0 + 0.12, x1 - 0.12]) {
    const leg = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.05, top - 0.07, 0.05), iron))
    leg.position.set(x, (top - 0.07) / 2, z)
    const foot = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.42), iron))
    foot.position.set(x, 0.02, z)
    g.add(leg, foot)
  }
  scene.add(g)
}
if (choreo.bench) bench(choreo.bench)

// Glowing overlays: muscle patches, the cue lines and a tint light.
const glowMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
const muscles = {}
for (const [name, geo] of Object.entries({ glute: ellipsoid(0.075, 0.09, 0.07), hamstring: ellipsoid(0.05, 0.16, 0.045) })) {
  const m = new THREE.Mesh(geo, glowMat(0xff6a1a))
  m.renderOrder = 2
  scene.add(m)
  muscles[name] = m
}
const lineMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false })
const cueLines = Array.from({ length: 4 }, () => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 8), lineMat(0xffffff))
  m.renderOrder = 3
  scene.add(m)
  return m
})

const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
composer.addPass(new UnrealBloomPass(new THREE.Vector2(SIZE, SIZE), 0.4, 0.45, 0.92))
composer.addPass(new OutputPass())

const v = (x, y, z = 0) => new THREE.Vector3(x, y, z)
const dir2 = deg => ({ x: Math.sin(deg * Math.PI / 180), y: Math.cos(deg * Math.PI / 180) })
// Two-bone IK in the side plane: the knee (or elbow) between a and c, bent towards `bendSign`.
function ik(a, c, l1, l2, bendSign) {
  const dx = c.x - a.x, dy = c.y - a.y
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 1e-4)
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along))
  const ux = dx / d, uy = dy / d
  return { x: a.x + ux * along - uy * h * bendSign, y: a.y + uy * along + ux * h * bendSign }
}

// Pose in the side plane (x forward, y up): the working leg is the near one (+z).
function pose(p) {
  const ankle = { x: 0, y: 0.085 }
  const s = dir2(p.shin)
  const knee = { x: ankle.x + s.x * L.shin, y: ankle.y + s.y * L.shin }
  const th = dir2(p.shin - p.knee)
  const hip = { x: knee.x + th.x * L.thigh, y: knee.y + th.y * L.thigh }
  const t = dir2(p.torso)
  const neckBase = { x: hip.x + t.x * L.torso, y: hip.y + t.y * L.torso }
  const shoulder = { x: hip.x + t.x * (L.torso - 0.06), y: hip.y + t.y * (L.torso - 0.06) }
  const rearAnkle = choreo.rearAnkle
  const rearKnee = ik(hip, rearAnkle, L.thigh, L.shin, 1)
  const arm = dir2(180 - p.arm)
  const elbow = { x: shoulder.x + arm.x * L.upper, y: shoulder.y + arm.y * L.upper }
  const wrist = { x: elbow.x + arm.x * L.fore, y: elbow.y + arm.y * L.fore }
  return { ankle, knee, hip, neckBase, shoulder, rearAnkle, rearKnee, elbow, wrist, t }
}

function place(P, p) {
  const z = [HIP_W, -HIP_W]
  const legs = [[P.hip, P.knee, P.ankle], [P.hip, P.rearKnee, P.rearAnkle]]
  legs.forEach(([h, k, a], i) => {
    const H = v(h.x, h.y, z[i]), K = v(k.x, k.y, z[i]), A = v(a.x, a.y, z[i])
    between(body.thighs[i], K, H)
    between(body.shins[i], A, K)
    const top = H.clone().lerp(K, 0.18)
    between(body.shortsLegs[i], top.clone().lerp(K, 0.25), H.clone().lerp(K, -0.1))
    body.joints[i].position.copy(K); body.joints[i].scale.setScalar(0.054)
    body.joints[2 + i].position.copy(A); body.joints[2 + i].scale.setScalar(0.04)
  })
  // Front foot flat on the floor, rear foot laces down on the bench.
  const ff = body.feet[0]
  ff.position.set(P.ankle.x + 0.06, 0.045, HIP_W)
  ff.quaternion.setFromUnitVectors(UP, v(1, 0, 0))
  const rf = body.feet[1]
  const rd = choreo.rearFootDir
  rf.position.set(P.rearAnkle.x + rd.x * 0.09, P.rearAnkle.y + rd.y * 0.09, -HIP_W)
  rf.quaternion.setFromUnitVectors(UP, v(rd.x, rd.y, 0))

  const t = v(P.t.x, P.t.y, 0)
  const back = v(-P.t.y, P.t.x, 0) // posterior of the torso
  const hip = v(P.hip.x, P.hip.y, 0)
  orient(body.pelvis, hip.clone().addScaledVector(t, 0.02), t)
  orient(body.belly, hip.clone().addScaledVector(t, 0.17), t)
  orient(body.chest, hip.clone().addScaledVector(t, 0.36).addScaledVector(back, 0.01), t)
  const nb = v(P.neckBase.x, P.neckBase.y, 0)
  const look = dir2(Math.max(0, p.torso - 18))
  const nd = v(look.x * 0.6 + P.t.x * 0.4, look.y * 0.6 + P.t.y * 0.4, 0).normalize()
  orient(body.neck, nb.clone().addScaledVector(nd, 0.02), nd)
  orient(body.head, nb.clone().addScaledVector(nd, 0.15), nd.clone().applyAxisAngle(v(0, 0, 1), 0.15))

  const sz = [SHOULDER_W, -SHOULDER_W]
  ;[0, 1].forEach(i => {
    const S = v(P.shoulder.x, P.shoulder.y, sz[i]), E = v(P.elbow.x, P.elbow.y, sz[i] * 0.95), W = v(P.wrist.x, P.wrist.y, sz[i] * 0.9)
    between(body.upper[i], E, S)
    between(body.fore[i], W, E)
    const d = W.clone().sub(E).normalize()
    orient(body.hands[i], W.clone().addScaledVector(d, 0.06), d)
    body.joints[4 + i].position.copy(S); body.joints[4 + i].scale.setScalar(0.055)
    body.joints[6 + i].position.copy(E); body.joints[6 + i].scale.setScalar(0.04)
  })
  // The dumbbell sits in the far hand (the rear leg's side).
  const W = v(P.wrist.x, P.wrist.y, -SHOULDER_W * 0.9)
  dumbbell.position.copy(W).addScaledVector(v(P.wrist.x - P.elbow.x, P.wrist.y - P.elbow.y, 0).normalize(), 0.065)

  // Muscle patches on the working side.
  const th = v(P.knee.x - P.hip.x, P.knee.y - P.hip.y, 0).normalize()
  const thBack = v(th.y, -th.x, 0)
  orient(muscles.glute, hip.clone().addScaledVector(back, 0.075).addScaledVector(t, -0.03).setZ(HIP_W * 0.85), t)
  orient(muscles.hamstring, hip.clone().addScaledVector(th, 0.24).addScaledVector(thBack, 0.04).setZ(HIP_W + 0.035), th)
}

function setCue(fx, P) {
  muscles.glute.material.opacity = fx.glute ?? 0
  muscles.glute.material.color.set(fx.gluteColor ?? 0xff6a1a)
  muscles.hamstring.material.opacity = fx.hamstring ?? 0
  muscles.hamstring.material.color.set(fx.hamstringColor ?? 0xff3b30)
  const segs = fx.lines ? fx.lines(P) : []
  cueLines.forEach((m, i) => {
    const s = segs[i]
    m.visible = !!s && fx.lineOpacity > 0
    if (!m.visible) return
    const a = v(s[0].x, s[0].y, HIP_W), b = v(s[1].x, s[1].y, HIP_W)
    between(m, a, b)
    m.scale.set(1, a.distanceTo(b), 1)
    m.material.color.set(fx.color)
    m.material.opacity = fx.lineOpacity
  })
  // The whole figure takes the cue's colour, as the line fades in.
  skin.emissive.copy(BLACK).lerp(new THREE.Color(fx.color ?? 0), (fx.lineOpacity ?? 0) * 0.55)
  shorts.emissive.copy(BLACK).lerp(new THREE.Color(fx.color ?? 0), (fx.lineOpacity ?? 0) * 0.25)
  const badge = document.getElementById('badge')
  badge.style.opacity = fx.badge ?? 0
  badge.dataset.kind = fx.badgeKind || ''
}

window.frame = t => {
  const st = choreo.at(t)
  const P = pose(st.pose)
  place(P, st.pose)
  setCue(st.fx, P)
  const c = choreo.camera(t)
  camera.position.set(c.pos.x, c.pos.y, c.pos.z)
  camera.lookAt(c.at.x, c.at.y, c.at.z)
  composer.render()
}
window.duration = choreo.duration
window.stillAt = choreo.stillAt
window.ready = true
