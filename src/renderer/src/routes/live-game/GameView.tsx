import { useMemo } from 'react'
import { AugmentTile, ChampionArt, HexBoard, ItemIcon, StarPill, TraitChip, useHoverStars } from '../../components/game'
import { useTextTip } from '../../components/tooltip'
import { assetUrl } from '../../lib/assets'
import { computeTraits } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import type { LiveBenchSlot, LiveGame, LiveRead, LiveReads, LiveTrackedMark, LiveTrackedPlayer, LiveTrackedUnit, LiveTraitCheck } from '../../types/live'

// The Live game's match view (the owner's list, CLAUDE.md "What the Live game viewer must
// track"): my board, bench and shop in one card as the engine's tracker keeps them
// (engine/squire_engine/tracker.py: the board changes only in planning, the bench in planning and
// combat, each unit once it's been read the same way twice), my numbers, augments, item bench and
// traits beside it, and the other players (name, health, level) under it. Nothing here is user
// data; it's only what was read from the game.

const ROWS = 4
const COLS = 7
const BENCH = 9
const SHOP = 5
const MINION_ICON = 'set-19/minion.png'

const PHASE_LABEL: Record<LiveGame['phase'], string> = {
  planning: 'Planning',
  combat: 'Combat',
  carousel: 'Carousel',
  choice: 'Choosing',
  unknown: 'Waiting for a round'
}

const MODE_LABEL: Record<string, string> = { ranked: 'Ranked', doubleup: 'Double Up', tockers: "Tocker's Trials" }

/** "Ranked · 3-2 · Planning" for the page header. */
export function gameSummary(game: LiveGame | undefined): string | null {
  if (!game) return null
  return [game.mode ? MODE_LABEL[game.mode] : null, game.round, PHASE_LABEL[game.phase]].filter(Boolean).join(' · ')
}

export function GameView({ reads, game, dev = false }: { reads: LiveReads; game: LiveGame; dev?: boolean }) {
  const me = game.me
  return (
    <div className="lg">
      <div className="lg__main">
        <BoardCard game={game} reads={reads} />
        <div className="lg__side">
          <NumbersCard player={me} reads={reads} game={game} />
          <AugmentsCard marks={me.augments ?? []} />
          <ItemsCard reads={reads} />
          <TraitsCard board={me.board ?? []} check={dev ? (game.traitCheck ?? null) : null} bonus={game.traitCheck?.bonus} />
        </div>
      </div>
      <PlayersCard game={game} />
    </div>
  )
}

function playerName(p: LiveTrackedPlayer): string {
  return p.me ? (p.name ?? 'You') : (p.name ?? 'Unknown player')
}

// ---- Board, bench and shop --------------------------------------------------------------------

function BoardCard({ game, reads }: { game: LiveGame; reads: LiveReads }) {
  const { lk } = useSetData()
  const hover = useHoverStars()
  const board = game.me.board ?? []
  const at = useMemo(() => new Map(board.map((u) => [`${u.hex![0]}:${u.hex![1]}`, u])), [board])
  const bench = useMemo(() => new Map((game.me.bench ?? []).map((u) => [u.slot!, u])), [game.me.bench])
  const shop = game.shop.length > 0 ? game.shop : (reads.shop?.slots ?? []).map((s) => (s.certain ? s.value : null))
  return (
    <section className="card lg-board" aria-label="Your board" data-testid="live-board">
      <div className="card__head">
        <h2 className="card__title truncate">Your board</h2>
        <span className="lg-chip" data-on={game.onScreen || undefined}>
          {game.onScreen ? 'On screen' : 'Last seen'}
        </span>
        {game.phase === 'combat' && <span className="lg-chip">Board kept until planning</span>}
        {game.roundType === 'pve' && game.minions > 0 && (
          <span className="lg-chip lg-chip--minion">
            <img className="lg-minion" src={assetUrl(MINION_ICON)} alt="" />
            {game.minions} minion{game.minions === 1 ? '' : 's'}
          </span>
        )}
      </div>
      <div className="lg-board__hexes">
        <HexBoard
          rows={ROWS}
          cols={COLS}
          className="hex-board--overview hex-board--live"
          cell={({ row, col }) => {
            const u = at.get(`${row}:${col}`)
            if (!u) return {}
            const c = u.champion ? lk.champions.get(u.champion) : undefined
            return {
              edge: 'unit',
              cost: c?.cost,
              content: (
                <>
                  {c ? (
                    <span
                      className="hex-cell__art lg-champ"
                      data-unsure={!u.certain || undefined}
                      role="img"
                      aria-label={`${c.name}, ${u.stars}-star${u.certain ? '' : ', unverified'}`}
                      onPointerEnter={() => hover.enter(`${row}:${col}`)}
                      onPointerLeave={hover.leave}
                    >
                      <ChampionArt champion={c} variant="portrait" />
                      {!u.certain && <span className="lg-champ__unsure">?</span>}
                    </span>
                  ) : (
                    <Unknown />
                  )}
                  {u.items.length > 0 && (
                    <span className="hex-cell__items">
                      {u.items.map((m, n) => (
                        <UnitItem key={n} mark={m} className="hex-cell__item" />
                      ))}
                    </span>
                  )}
                </>
              )
            }
          }}
          overlay={({ row, col }) => {
            const u = at.get(`${row}:${col}`)
            if (!u || !u.champion || !lk.champions.has(u.champion)) return null
            const star = Math.min(3, Math.max(1, u.stars)) as 1 | 2 | 3
            return <StarPill star={star} shown={star === 3 || hover.uid === `${row}:${col}`} />
          }}
        />
      </div>
      <div className="lg-rows">
        <span className="lg-rows__label">Bench</span>
        <div className="lg-tokens" aria-label="Bench">
          {Array.from({ length: BENCH }, (_, i) => (
            <BenchToken key={i} unit={bench.get(i)} />
          ))}
        </div>
        <span className="lg-rows__label">Shop</span>
        <div className="lg-tokens" aria-label="Shop" data-testid="live-shop">
          {Array.from({ length: SHOP }, (_, i) => (
            <ShopToken key={i} id={shop[i] ?? null} />
          ))}
        </div>
      </div>
    </section>
  )
}

/** A unit the model can't name: a "?" in its spot. */
function Unknown() {
  return (
    <span className="lg-unknown" role="img" aria-label="Unknown unit">
      ?
    </span>
  )
}

/** An item on a unit; an unverified read is dimmed and says so on hover. */
function UnitItem({ mark, className }: { mark: LiveTrackedMark; className: string }) {
  const { lk } = useSetData()
  const item = mark.id ? lk.items.get(mark.id) : undefined
  const tip = useTextTip()
  return (
    <span className="lg-unit-item" data-unsure={!mark.certain || undefined} {...(mark.certain ? {} : tip(`Unverified: ${item?.name ?? 'unknown item'}`))}>
      <ItemIcon item={item} className={className} />
    </span>
  )
}

function BenchToken({ unit }: { unit: LiveTrackedUnit | undefined }) {
  const { lk } = useSetData()
  if (!unit) return <span className="lg-token" data-empty />
  const c = unit.champion ? lk.champions.get(unit.champion) : undefined
  return (
    <span
      className="lg-token lg-champ"
      data-cost={c?.cost}
      data-unsure={(c && !unit.certain) || undefined}
      role="img"
      aria-label={c ? `${c.name}, ${unit.stars}-star${unit.certain ? '' : ', unverified'}` : 'Unknown unit'}
    >
      {c ? <ChampionArt champion={c} variant="portrait" /> : <Unknown />}
      {c && !unit.certain && <span className="lg-champ__unsure">?</span>}
      {c && unit.stars > 1 && <span className="lg-token__stars mono">{'★'.repeat(Math.min(3, unit.stars))}</span>}
      {unit.items.length > 0 && (
        <span className="lg-token__items">
          {unit.items.map((m, n) => (
            <UnitItem key={n} mark={m} className="lg-token__item" />
          ))}
        </span>
      )}
    </span>
  )
}

function ShopToken({ id }: { id: string | null }) {
  const { lk } = useSetData()
  const c = id ? lk.champions.get(id) : undefined
  if (!c) return <span className="lg-token" data-empty aria-label="Empty shop slot" />
  return (
    <span className="lg-token" data-cost={c.cost} role="img" aria-label={`${c.name}, ${c.cost} gold`}>
      <ChampionArt champion={c} variant="portrait" />
      <span className="lg-token__cost mono">{c.cost}</span>
    </span>
  )
}

// ---- Side cards -------------------------------------------------------------------------------

/** A number read now, or the last sure one (tagged) while the read is unsure. */
function numberOf<T>(read: LiveRead<T> | undefined): { value: T | null; held: boolean } {
  if (!read) return { value: null, held: false }
  if (read.certain) return { value: read.value, held: false }
  if (read.held) return { value: read.held.value as T, held: true }
  return { value: null, held: false }
}

function Stat({ label, value, held, testid }: { label: string; value: string | null; held?: boolean; testid?: string }) {
  return (
    <div className="lg-stat" data-testid={testid}>
      <span className="lg-stat__label">{label}</span>
      <span className="lg-stat__value mono" data-held={held || undefined}>
        {value ?? '—'}
      </span>
    </div>
  )
}

function NumbersCard({ player, reads, game }: { player: LiveTrackedPlayer; reads: LiveReads; game: LiveGame }) {
  const gold = numberOf(reads.gold)
  const level = numberOf(reads.level)
  const xp = numberOf(reads.xp)
  const health = player.health ?? numberOf(reads.health).value
  // The game's timer is only shown: it speeds up, slows down and restarts, so nothing uses it.
  const timer = reads.timer?.certain ? reads.timer.value : null
  return (
    <section className="card lg-card" aria-label="You">
      <h2 className="card__title card__title--sm truncate">{playerName(player)}</h2>
      <div className="lg-stats">
        <Stat label="Gold" value={gold.value === null ? null : String(gold.value)} held={gold.held} testid="live-gold" />
        <Stat label="Level" value={level.value === null ? null : String(level.value)} held={level.held} testid="live-level" />
        <Stat
          label="XP"
          value={xp.value === null ? null : game.mode !== 'tockers' && level.value === 10 ? 'Max' : `${xp.value.current}/${xp.value.needed}`}
          held={xp.held}
          testid="live-xp"
        />
        <Stat label="Health" value={health === null ? null : String(health)} testid="live-health" />
        <Stat label="Round" value={game.round} testid="live-round" />
        <Stat label={PHASE_LABEL[game.phase]} value={timer === null ? null : `${timer} s`} />
      </div>
    </section>
  )
}

function AugmentsCard({ marks }: { marks: LiveTrackedMark[] }) {
  const { augments } = useSetData()
  const shown = marks.filter((m) => m.id && augments.has(m.id))
  return (
    <section className="card lg-card" aria-label="Augments">
      <h2 className="card__title card__title--sm">Augments</h2>
      {shown.length === 0 ? (
        <p className="lg-none">None yet</p>
      ) : (
        <div className="lg-augs">
          {shown.map((m, i) => {
            const a = augments.get(m.id!)!
            const name = m.label ?? a.name
            return (
              <span key={i} className="lg-aug" data-unsure={!m.certain || undefined}>
                <AugmentTile augment={a} size="xs" />
                <span className="lg-aug__name truncate">{name}</span>
                {!m.certain && <span className="lg-tag">Unverified</span>}
              </span>
            )
          })}
        </div>
      )}
    </section>
  )
}

function ItemsCard({ reads }: { reads: LiveReads }) {
  const { lk } = useSetData()
  const ids = reads.bench.map(benchItem).filter((x): x is string => !!x)
  return (
    <section className="card lg-card" aria-label="Item bench">
      <h2 className="card__title card__title--sm">Items</h2>
      {ids.length === 0 ? (
        <p className="lg-none">No items on the bench</p>
      ) : (
        <div className="lg-items">
          {ids.map((id, i) => (
            <ItemIcon key={i} item={lk.items.get(id)} className="lg-item" />
          ))}
        </div>
      )}
    </section>
  )
}

function benchItem(b: LiveBenchSlot): string | null {
  if (b.certain) return b.value
  if (b.held && typeof b.held.value === 'string') return b.held.value
  return null
}

const CHECK_LABEL: Record<LiveTraitCheck['state'], string> = {
  match: 'Matches game',
  settling: 'Checking…',
  mismatch: 'Differs from game'
}

/** Dev mode: our traits against the game's own trait panel (the engine's check). */
function TraitCheckChip({ check }: { check: LiveTraitCheck }) {
  const tip = useTextTip()
  const lines = check.diffs.map((d) => `${d.name}: game ${d.game}, ours ${d.ours}`)
  if (check.unknownUnits > 0) lines.push(`${check.unknownUnits} unknown unit${check.unknownUnits === 1 ? '' : 's'} on the board`)
  lines.push(`Panel rows read: ${check.panelRead} of ${check.panelRows}`)
  for (const b of check.bonus ?? []) lines.push(`${b.name} +${b.count} from outside the board`)
  return (
    <span className="lg-chip" data-on={check.state === 'match' || undefined} data-testid="live-trait-check" {...tip(lines.join('\n'))}>
      {CHECK_LABEL[check.state]}
    </span>
  )
}

function TraitsCard({ board, check, bonus }: { board: LiveTrackedUnit[]; check: LiveTraitCheck | null; bonus?: LiveTraitCheck['bonus'] }) {
  const { lk } = useSetData()
  // Named units only; emblems count only when their read is sure.
  const statuses = computeTraits(
    board
      .filter((u) => u.champion)
      .map((u) => ({ championId: u.champion!, star: u.stars, itemIds: u.items.filter((m) => m.certain && m.id).map((m) => m.id!) })),
    lk,
    // The game's extra counts beyond my units (an augment, an emblem the readers can't see).
    Object.fromEntries((bonus ?? []).map((b) => [b.id, b.count]))
  )
  return (
    <section className="card lg-card" aria-label="Traits">
      <div className="card__head">
        <h2 className="card__title card__title--sm">Traits</h2>
        {check && <TraitCheckChip check={check} />}
      </div>
      {statuses.length === 0 ? (
        <p className="lg-none">No units on the board</p>
      ) : (
        <div className="lg-traits">
          {statuses.map((s) => (
            <span key={s.trait.id} className="lg-trait" data-active={s.tier !== 'none' || undefined}>
              <TraitChip trait={s.trait} level={s.tier} count={s.count} />
              <span className="lg-trait__name truncate">{s.trait.name}</span>
              {s.target !== null && <span className="lg-trait__target mono">/{s.target}</span>}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

/** Their champions from the last combat recap that showed them, and the round it was. */
function OpponentUnits({ seen }: { seen: NonNullable<LiveTrackedPlayer['seen']> }) {
  const { lk } = useSetData()
  return (
    <span className="lg-opp__units" aria-label={`Fought me in ${seen.round ?? 'an earlier round'}${seen.complete ? '' : ', list cut short'}`}>
      {seen.champions.map((id, n) => {
        const c = lk.champions.get(id)
        return c ? (
          <span key={n} className="lg-token lg-opp__unit" data-cost={c.cost} role="img" aria-label={c.name}>
            <ChampionArt champion={c} variant="portrait" />
          </span>
        ) : null
      })}
      <span className="lg-opp__seen mono">
        {seen.round}
        {seen.complete ? '' : '+'}
      </span>
    </span>
  )
}

// ---- The other players ------------------------------------------------------------------------

function PlayersCard({ game }: { game: LiveGame }) {
  return (
    <section className="card lg-opps" aria-label="Players">
      <h2 className="card__title card__title--sm">Players</h2>
      {game.opponents.length === 0 ? (
        <p className="lg-none">{game.mode === 'tockers' ? "Tocker's Trials has no other players." : 'Reading the player list…'}</p>
      ) : (
        <div className="lg-opps__grid">
          {game.opponents.map((o) => (
            <span key={o.key} className="lg-opp" data-dead={!o.alive || undefined} data-team={o.team ?? undefined} data-testid="live-opponent">
              <span className="lg-opp__line">
                {o.team && <span className="lg-opp__team" />}
                <span className="lg-opp__name truncate">{playerName(o)}</span>
                <span className="lg-opp__level">Lv {o.level ?? '—'}</span>
                <span className="lg-opp__hp mono">{o.health ?? '—'}</span>
              </span>
              {o.seen && o.seen.champions.length > 0 && <OpponentUnits seen={o.seen} />}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}
