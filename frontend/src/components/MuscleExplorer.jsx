import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { searchWithBrands } from '../lib/brand-search.js'
import { allExercises, byEquipment, togglePick } from '../lib/exercises.ts'
import { activeProfile, exAvailable } from '../lib/equipment.js'
import { bestWeightFor } from '../lib/history.ts'
import { fmtNum, exCount, exerciseNameText, capFirst } from '../lib/format.ts'
import { MUSCLES, MUSCLE_NAME, ZONES, musclesOf, zoneOf } from '../lib/muscles.ts'
import { matchesTerms, toggleTerm, termsWeight } from '../lib/muscle-filter.js'
import { MINOR } from '../lib/session-builder.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import BodyMap from './BodyMap.jsx'
import { Thumb } from './Media.jsx'
import Icon from './Icon.jsx'
import ExerciseViewToggle from './ExerciseViewToggle.jsx'
import { Button, Segmented } from './ui.jsx'
import { useRevealActiveChip } from '../lib/use-sheet-keyboard.js'
import { useAutoMore } from '../lib/use-auto-more.js'
import { favIds, isFav, sortFavouritesFirst } from '../lib/favourites.js'

const FAV = '☆'
const ZONE_MUSCLES = Object.values(ZONES).flat()

// One explorer for the Library and every catalogue picker. Supplying `onPick` turns
// a result into a selection; without it the explorer behaves like the normal Library.
export default function MuscleExplorer({ onPick, onDetail, onPlan, onBuild, pickIcon = 'plus', initial = null }) {
  const S = useStore(s => s.S)
  // The filter (#885, #900, lib/muscle-filter.js): one muscle or several, AND by default.
  const [terms, setTerms] = useState(() => (initial ? [initial] : []))
  const [match, setMatch] = useState('all')
  // The zone (a catalogue body part) narrows the muscle chips to its own; on its own, with no
  // muscle picked, it lists the zone's exercises the way the Library's body-part chips do.
  const [zone, setZone] = useState(() => (initial ? zoneOf(initial) : ''))
  const [q, setQ] = useState('')
  // '' (both), 'primary', 'secondary' for the picked muscles, or FAV.
  const [role, setRole] = useState('')
  const [eq, setEq] = useState([])   // several picks, as in the Library
  const [shown, setShown] = useState(40)
  const [showAll, setShowAll] = useState(false)   // ignore the active equipment profile for this session
  const moreRef = useAutoMore(() => setShown(s => s + 40))
  // A muscle tapped on the map picks its zone and its chip, either of which can be off the strip.
  const zoneRow = useRef(null), muscleRow = useRef(null)
  useRevealActiveChip(zoneRow, zone)
  useRevealActiveChip(muscleRow, terms.at(-1))
  // Same rule as the Library and the picker: the active equipment profile narrows the catalogue
  // (and the per-muscle counts) unless the user asks for everything.
  const profile = activeProfile(S)
  const catalog = useMemo(() => {
    const all = allExercises(S)
    return (profile && !showAll) ? all.filter(e => exAvailable(S, e)) : all
  }, [S.customEx, S.equipFilterOn, S.activeEquipId, S.equipProfiles, showAll])
  // One pass over the catalogue: asking musclesOf again for each of the muscles (5,632 exercises
  // times every muscle) was a 450 ms freeze when the page opened, 1.8 s on a slow phone (QA 1.4.5).
  const counts = useMemo(() => {
    const n = Object.fromEntries(MUSCLES.map(m => [m, 0]))
    for (const e of catalog) {
      const hit = musclesOf(e)
      for (const m in hit) if (hit[m] && m in n) n[m]++
    }
    return n
  }, [catalog])
  const reset = () => { setEq([]); setShown(40) }
  // A picked muscle opens its zone, so the muscle row keeps only the muscles next to it.
  const pick = muscle => {
    if (!terms.includes(muscle)) setZone(zoneOf(muscle))
    setTerms(cur => toggleTerm(cur, muscle)); reset()
  }
  // A zone keeps only its own picked muscles; "All" keeps every one, to combine zones. A zone with
  // one muscle (Lower arms) picks it: the chip row would offer nothing else.
  const pickZone = z => {
    const own = ZONES[z] || ZONE_MUSCLES
    setZone(z); setTerms(cur => own.length === 1 ? own : cur.filter(m => own.includes(m))); reset()
  }
  const clearAll = () => { setTerms([]); setZone(''); reset() }
  const selected = terms.length > 0
  const targeted = useMemo(() => {
    if (!terms.length) return zone ? catalog.filter(e => e.bp === zone) : []
    const hits = catalog.filter(e => matchesTerms(musclesOf(e), terms, match))
    // One muscle keeps the catalogue's order; several rank by the most-worked of them.
    if (terms.length === 1) return hits
    return hits.map((e, i) => [e, termsWeight(musclesOf(e), terms), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0])
  }, [catalog, terms, match, zone])
  // The picker's Favourites chip (#669), here for the chosen muscle or zone: '☆' in place of a role.
  const isPrimary = e => { const w = musclesOf(e); return terms.some(m => w[m] === 1) }
  const primaries = targeted.filter(isPrimary).length
  const favOn = role === FAV
  const roleOn = selected || favOn ? role : ''   // a zone alone has no main or helper muscle
  const favHere = targeted.filter(e => isFav(S, e.id)).length
  const base = searchWithBrands(targeted.filter(e => favOn ? isFav(S, e.id)
    : roleOn === 'primary' ? isPrimary(e) : roleOn === 'secondary' ? !isPrimary(e) : true), S, q)
  const { opts: eqOpts, on: eqOn, list: byEq } = byEquipment(base, eq)
  // Favourites float to the top of whatever the filters left (issue #6), the rest keeps its order.
  const exercises = sortFavouritesFirst(byEq, S)
  const choose = ex => onPick ? onPick(ex) : onDetail(ex)
  const roleChip = (value, label, n) => <button className={'chip nocap' + (roleOn === value ? ' on' : '')}
    onClick={() => { setRole(value); if (!value) setEq([]); setShown(40) }}>{label}{n != null && <> <span className="dim">{fmtNum(n)}</span></>}</button>
  // Under a zone the row names the exercise's target; once a muscle is picked, the part that
  // muscle plays, and a helper row names the exercise's main muscle.
  const rowRole = e => {
    const target = capFirst(t(MUSCLE_NAME[e.tg] || e.tg || e.bp))
    if (!selected) return target
    return isPrimary(e) ? t('Main muscle') : `${t('Helper muscle')} · ${t('Main: {0}', target)}`
  }
  // The live count and the × of the Library's search (#338): the count while a search or a
  // filter narrows the muscle's list, the × while there is text.
  const narrowed = !!(q.trim() || roleOn || eqOn.length || terms.length > 1)

  return <>
    {profile && <div className="small dim row" style={{ margin: '-4px 2px 10px', gap: 6, alignItems: 'center' }}>
      <Icon name="kettlebell" style={{ fontSize: 'var(--fs-footnote)' }} />
      {showAll ? t('Showing all equipment') : t('Showing what you have in "{0}"', profile.name)}
      <button className="chip nocap" style={{ marginInlineStart: 'auto', padding: '3px 10px', fontSize: 'var(--fs-caption)' }} onClick={() => { setShowAll(v => !v); setEq([]); setShown(40) }}>
        {showAll ? t('Filter by "{0}"', profile.name) : t('Show all equipment')}
      </button>
    </div>}
    <div className="card">
      <BodyMap className="tappable" body={S.body} selected={terms} onMuscle={pick} />
      <div ref={zoneRow} className="chips tabs" style={{ marginTop: 10 }} role="group" aria-label={t('Body part')}>
        {['', ...Object.keys(ZONES)].map(z => <button key={z} className={'chip nocap' + (zone === z ? ' on' : '')}
          aria-pressed={zone === z} onClick={() => pickZone(z)}>{z ? capFirst(t(z)) : t('All')}</button>)}
      </div>
      <div ref={muscleRow} className="chips" style={{ marginTop: 8 }}>
        {(ZONES[zone] || ZONE_MUSCLES).map(m => <button key={m} className={'chip' + (terms.includes(m) ? ' on' : '')}
          aria-pressed={terms.includes(m)} onClick={() => pick(m)}>
          {capFirst(t(MUSCLE_NAME[m]))} <span className="dim">{counts[m]}</span>
        </button>)}
      </div>
      {terms.length > 1 && <div style={{ marginTop: 10 }}>
        <Segmented value={match} onChange={v => { setMatch(v); setShown(40) }}
          options={[{ value: 'all', label: t('All of them') }, { value: 'any', label: t('Any of them') }]} />
      </div>}
      {/* Tap muscles, get a session (components/SessionBuilder.jsx), on the Library's explorer only. */}
      {onBuild && (selected || zone) && <Button variant="primary" icon="sparkles" className="mx-build" onClick={() => onBuild(selected ? terms : ZONES[zone].filter(m => !MINOR.has(m)))} data-build-session>
        {t('Build a session')}</Button>}
    </div>

    {!selected && !zone && onPick && <div className="empty"><div className="ico"><Icon name="figureStrength" /></div>{t('Choose a muscle to see exercises that train it.')}</div>}

    {(selected || zone) && <>
      <div className="row between" style={{ margin: '2px 0 10px' }}>
        <h4 className="sec" style={{ margin: 0 }}>{t('Exercises for {0}', selected ? terms.map(m => t(MUSCLE_NAME[m])).join(match === 'all' ? ' + ' : ' / ') : capFirst(t(zone)))}</h4>
        <Button size="sm" variant="ghost" onClick={clearAll}>{t('Clear selection')}</Button>
      </div>
      <div className="search-row" style={{ marginBottom: 10 }}><div className={'search' + (narrowed ? ' has-count' : '') + (q ? ' has-clear' : '')}><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
        <input className="input" placeholder={t('Search…')} value={q} onChange={e => { setQ(e.target.value); setShown(40) }} />
        {narrowed && <span className="search-count" role="status" aria-label={exCount(exercises.length)}>{fmtNum(exercises.length)}</span>}
        {q && <button className="clear" onClick={() => { setQ(''); setShown(40) }} aria-label={t('Clear')}><Icon name="xmark" /></button>}
      </div><ExerciseViewToggle /></div>
      {/* Changing the role keeps the equipment filter (issue #71, same rule as Library): the
          eqOn fallback above drops it only for this view if the role has nothing under it,
          without forgetting the choice. "All" clears it, since it spans both roles. */}
      {(selected || favIds(S).length > 0) && <div className="chips" style={{ marginBottom: eqOpts.length > 1 ? 8 : 12 }}>
        {favIds(S).length > 0 && <button className={'chip' + (favOn ? ' on' : '')} onClick={() => { setRole(FAV); setEq([]); setShown(40) }}><Icon name="starFill" className="fav-star" />{t('Favourites')} ({favHere})</button>}
        {roleChip('', t('All'))}
        {selected && roleChip('primary', t('Main muscle'), primaries)}
        {selected && roleChip('secondary', t('Helper muscle'), targeted.length - primaries)}
      </div>}
      {eqOpts.length > 1 && <div className="chips" style={{ marginBottom: 12 }}>
        <button className={'chip nocap' + (!eqOn.length ? ' on' : '')} aria-pressed={!eqOn.length} onClick={() => { setEq([]); setShown(40) }}>{t('Any equipment')}</button>
        {eqOpts.map(x => <button key={x} className={'chip' + (eqOn.includes(x) ? ' on' : '')} aria-pressed={eqOn.includes(x)} onClick={() => { setEq(e => togglePick(e, x)); setShown(40) }}>{capFirst(t(x))}</button>)}
      </div>}
      <div className={'list' + (S.exerciseView === 'cards' ? ' ex-grid' : '')}>
        {exercises.slice(0, shown).map(e => {
          const best = bestWeightFor(S, e.id)
          // The name is the row's button, stretched over it; Plan is its sibling (card dismiss pass).
          return <div key={e.id} className="item tap-host">
            <Thumb ex={e} />
            <button type="button" className="grow item-open tap-main" onClick={() => choose(e)}><span className={`tt ${exerciseNameClass(e)}`}>{isFav(S, e.id) && <Icon name="starFill" className="fav-star" />}{exerciseNameFor(e)}</span><span className="ss">{rowRole(e)} · <span className="capitalize">{t(e.eq)}</span></span></button>
            {onPick ? <Icon name={pickIcon} className="chev" /> : <>
              {best > 0 && <span className="tag acc">{fmtNum(best)}</span>}
              <Button size="sm" variant="tinted" icon="plus" aria-label={nameIn(exerciseNameText(e), t('Plan'))} onClick={() => onPlan(e)}>{t('Plan')}</Button>
            </>}
          </div>
        })}
        {exercises.length === 0 && <div className="empty"><div className="ico"><Icon name="magnifier" /></div>{t('No match')}</div>}
      </div>
      {exercises.length > shown && <><div style={{ height: 10 }} /><Button ref={moreRef} onClick={() => setShown(s => s + 40)}>{t('Show more')}</Button></>}
    </>}
  </>
}
