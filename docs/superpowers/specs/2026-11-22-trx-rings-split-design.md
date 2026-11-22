# TRX and rings split, nine TRX exercises filled in

## Why

`suspension trainer` mixes two kinds of kit: straps (TRX) and gymnastic rings. Someone with a
TRX at home but no rings sees ring pull ups and ring skin the cat as available. Splitting them
makes the equipment profile and the filter honest. The nine TRX exercises listed on
kaizer.app/en/exercises/equipment/trx get a closer look while we are at it, because the user
uses them.

## Goals

- New equipment word `rings`, shown as "Gymnastic rings" / "гімнастичні кільця".
- `suspension trainer` stays as the key, shown as "TRX (suspension straps)" / "TRX (петлі)".
- The 26 ring exercises move to `rings`, picked by the text of their steps, not the name
  (`suspension hamstring runner` contains "ring" but is a strap exercise; `inverted wide to
  narrow row` says "bar or straps" and stays).
- Nobody loses an exercise: a profile that had `suspension trainer` reads as also having
  `rings` until it is saved again (`ACC_V` 2 to 3, the same move as the roller and massage
  ball split in `frontend/src/lib/equipment.js`). Unit test in `equipment.test.js`.
- The nine exercises get 2 to 4 `mistakes` and 2 to 4 `tips` each, in English and Ukrainian.
  Description and steps are fixed only where something is wrong or a key point is missing
  (for example, walking the feet in to make it harder). Such fixes also go into `uk`; the other
  16 languages are listed as stale in the PR, not rewritten.

## Non-goals

- No text, video or images copied from kaizer.app ("All rights reserved"). Their pages are a
  fact check only; everything is written in our own words.
- Nothing added to or changed in `catalogue/media/`. No new exercises, no id changes.
- The other 124 strap and ring exercises keep their texts as they are.

## Approaches considered

- A: mistakes and tips for all 133, light fixes. Most value, most writing.
- B: A plus rewritten descriptions in all 18 languages. Heavy translation load.
- C (picked by the user): only the nine kaizer exercises, plus the split.

## The nine, proposed mapping (builder confirms against the kaizer detail pages)

| kaizer | ours |
|---|---|
| TRX Biceps Curl | 6232 suspender biceps curl or 1070 suspender arm curl |
| TRX Fallout | 1144 suspender standing ab rollout or 1091 suspension rollout |
| TRX Hamstring Curl | 1083 suspension leg curl |
| TRX Lunge | 1129 suspender rear lunge (or 1100 split squat, if foot in strap) |
| TRX Pistol Squat | 1101 suspension single leg squat |
| TRX Push-Ups | 1128 suspender push up |
| TRX Row | 6220 suspender row or 1080 suspension inverted row |
| TRX Triceps Extension | 5876 suspension triceps extension |
| TRX Y Raise | 1107 suspender y lateral raise |

Where two of ours fit, the closer one gets the notes; the other is left alone.

## Touch list

- `scripts/catalogue/validate.mjs`: add `rings` to EQUIPMENT.
- `catalogue/exercises/<id>.json`: 26 equipment changes, nine exercises get notes.
- `catalogue/i18n/uk.json`: notes and any fixed text for the nine.
- `frontend/src/locales/*.js`: the `rings` label in every pack (and the new "TRX (...)" label
  for `suspension trainer`); pt-BR inheritance fingerprint stays green.
- `frontend/src/lib/equipment.js` + test: `ACC_V` 3.
- Regenerate with `node scripts/catalogue/build.mjs` (exercises-data, tips packs, coach
  library); CI checks (`--check`, locales, source strings, tests) pass.
- Check `mcp/` labels and `api/coach` for equipment word lists that need `rings`.

## Left to the builder

Wording of the notes, final pick in the mapping table, any equipment icon if the equipment list
uses one.
