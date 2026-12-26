// 12019 dumbbell glute focused single leg romanian deadlift on bench.
// Poses and tempo from the motion spec (.reanimate/instagram/spec.md, not committed):
// one rep is 0.3 s at the top, 1.6 s down, 0.4 s at the bottom, 1.0 s up. Three reps:
// the exercise with the glute lit, the mistake (knee kept straight, red), the fix (green).
const REP = [0.3, 1.6, 0.4, 1.0]
const T = REP.reduce((a, b) => a + b)
const TOP = { shin: 2, knee: 6, torso: 6, arm: 8 }
const GOOD = { shin: 6, knee: 62, torso: 62, arm: 0 }
const BAD = { shin: 3, knee: 14, torso: 82, arm: -2 }
const RED = 0xff3b30, GREEN = 0x34c759, ORANGE = 0xff6a1a

const smooth = x => x * x * x * (x * (x * 6 - 15) + 10)
// Depth of the rep, 0 standing to 1 at the bottom.
function depth(t) {
  const [a, b, c] = REP
  if (t < a) return 0
  if (t < a + b) return smooth((t - a) / b)
  if (t < a + b + c) return 1
  return 1 - smooth((t - a - b - c) / REP[3])
}
const mix = (p, q, k) => Object.fromEntries(Object.keys(p).map(n => [n, p[n] + (q[n] - p[n]) * k]))
// Fades in over the first 0.35 s of a rep and out over the last 0.35 s.
const env = t => Math.min(1, t / 0.35, (T - t) / 0.35)

export default {
  duration: 3 * T,
  // The list picture: the bottom of the first rep, before any cue is drawn.
  stillAt: 2.1,
  bench: { x0: -1.6, x1: -0.62, z: -0.1, top: 0.45 },
  rearAnkle: { x: -0.6, y: 0.53 },
  rearFootDir: { x: -0.96, y: -0.28 },
  at(time) {
    const rep = Math.min(2, Math.floor(time / T))
    const t = time - rep * T
    const d = depth(t)
    const pose = mix(TOP, rep === 1 ? BAD : GOOD, d)
    const e = Math.max(0, env(t))
    let fx
    if (rep === 0) fx = { glute: 0.15 + 0.6 * d, gluteColor: ORANGE }
    else if (rep === 1) fx = {
      color: RED, badge: e, badgeKind: 'bad', lineOpacity: e * 0.95,
      hamstring: 0.15 + 0.6 * d, hamstringColor: RED,
      // The front leg stays almost straight: hip, knee and ankle on one line, torso dropped low.
      lines: P => [[P.neckBase, P.hip], [P.hip, P.knee], [P.knee, P.ankle]],
    }
    else fx = {
      color: GREEN, badge: e, badgeKind: 'good', lineOpacity: e * 0.95,
      glute: 0.2 + 0.7 * d, gluteColor: ORANGE,
      // Back flat, knee bent, shin vertical: the line through shoulder, hip, knee and ankle,
      // plus a plumb line through the ankle that the shin stays on.
      lines: P => [[P.neckBase, P.hip], [P.hip, P.knee], [P.knee, P.ankle], [{ x: P.ankle.x, y: 0.02 }, { x: P.ankle.x, y: P.knee.y + 0.2 }]],
    }
    return { pose, fx }
  },
  camera(time) {
    // Side view, drifting a few degrees and back over the loop.
    const phi = (8 + 6 * Math.sin((2 * Math.PI * time) / (3 * T))) * Math.PI / 180
    const at = { x: -0.18, y: 0.8, z: 0 }
    const R = 3.9
    return { at, pos: { x: at.x + R * Math.sin(phi), y: at.y + 0.18, z: R * Math.cos(phi) } }
  },
}
