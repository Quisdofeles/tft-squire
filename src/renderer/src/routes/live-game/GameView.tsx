import { useMemo, useState } from 'react'
import { AugmentTile, ChampionArt, HexBoard, ItemIcon, StarPill, TraitChip, useHoverStars } from '../../components/game'
import { ArrowLeft } from '../../components/icons'
import { assetUrl } from '../../lib/assets'
import { computeTraits } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import type { LiveBenchSlot, LiveGame, LiveRead, LiveReads, LiveTrackedPlayer, LiveTrackedUnit } from '../../types/live'

// The Live game's match view (the owner's list, CLAUDE.md "What the Live game viewer must
// track"): the board on screen as the engine's tracker keeps it (engine/squire_engine/tracker.py:
// units appear once read the same way a few times in planning, and stay until they've been gone
// a few seconds), my numbers, augments, item bench, traits and shop, and a card per opponent.
// Clicking an opponent shows their board (as last scouted) in the same cards; "Back to my board"
// returns. Nothing here is user data; it's only what was read from the game.

const ROWS = 4
const COLS = 7
const BENCH = 9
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

export function GameView({ reads, game, now, readAt }: { reads: LiveReads; game: LiveGame; now: number; readAt: number | null }) {
  const [selected, setSelected] = useState<string | null>(null)
  const opponent = selected ? game.opponents.find((o) => o.key === selected) : undefined
  const player = opponent ?? game.me
  const isMe = player === game.me
  // Seconds since the tracker last saw a board, as of now (it counts at each read).
  const late = readAt === null ? 0 : Math.max(0, (now - readAt) / 1000)
  return (
    <div className="lg">
      <div className="lg__main">
        <BoardCard player={player} isMe={isMe} game={game} late={late} onBack={() => setSelected(null)} />
        <div className="lg__side">
          <NumbersCard player={player} isMe={isMe} reads={reads} game={game} />
          <AugmentsCard player={player} isMe={isMe} reads={reads} />
          <ItemsCard player={player} isMe={isMe} reads={reads} />
          <TraitsCard player={player} />
        </div>
      </div>
      {isMe && <ShopCard game={game} reads={reads} />}
      <OpponentsCard game={game} selected={selected} onSelect={(k) => setSelected(k === selected ? null : k)} late={late} />
    </div>
  )
}

function playerName(p: LiveTrackedPlayer): string {
  return p.me ? (p.name ?? 'You') : (p.name ?? 'Unknown player')
}

function seenText(p: LiveTrackedPlayer, late: number): string {
  if (p.seenAgo === null) return 'Not scouted yet'
  const s = Math.round(p.seenAgo + late)
  const ago = s < 2 ? 'now' : s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`
  return `Seen ${p.seenRound ? `in ${p.seenRound}, ` : ''}${ago}`
}

// ---- The board --------------------------------------------------------------------------------

function BoardCard({ player, isMe, game, late, onBack }: { player: LiveTrackedPlayer; isMe: boolean; game: LiveGame; late: number; onBack: () => void }) {
  const { lk } = useSetData()
  const hover = useHoverStars()
  const at = useMemo(() => new Map(player.board.map((u) => [`${u.hex![0]}:${u.hex![1]}`, u])), [player.board])
  const bench = useMemo(() => new Map(player.bench.map((u) => [u.slot!, u])), [player.bench])
  const onScreen = game.viewing === player.key
  return (
    <section className="card lg-board" aria-label={isMe ? 'Your board' : `${playerName(player)}'s board`} data-testid="live-board">
      <div className="card__head">
        {!isMe && (
          <button className="btn btn--sm lg-board__back" onClick={onBack}>
            <ArrowLeft />
            Back to my board
          </button>
        )}
        <h2 className="card__title truncate">{isMe ? 'Your board' : `${playerName(player)}'s board`}</h2>
        <span className="lg-chip" data-on={onScreen || undefined}>
          {onScreen ? 'On screen' : isMe ? (game.viewing ? 'Not on screen' : 'Last seen') : seenText(player, late)}
        </span>
        {isMe && game.roundType === 'pve' && game.minions > 0 && (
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
            const c = u ? lk.champions.get(u.champion) : undefined
            if (!u || !c) return {}
            const items = u.items.map((id) => lk.items.get(id)).filter((x) => !!x)
            return {
              edge: 'unit',
              cost: c.cost,
              content: (
                <>
                  <span
                    className="hex-cell__art"
                    role="img"
                    aria-label={`${c.name}, ${u.stars}-star`}
                    onPointerEnter={() => hover.enter(`${row}:${col}`)}
                    onPointerLeave={hover.leave}
                  >
                    <ChampionArt champion={c} variant="portrait" />
                  </span>
                  {items.length > 0 && (
                    <span className="hex-cell__items">
                      {items.map((it, n) => (
                        <ItemIcon key={n} item={it} className="hex-cell__item" />
                      ))}
                    </span>
                  )}
                </>
              )
            }
          }}
          overlay={({ row, col }) => {
            const u = at.get(`${row}:${col}`)
            if (!u || !lk.champions.has(u.champion)) return null
            const star = Math.min(3, Math.max(1, u.stars)) as 1 | 2 | 3
            return <StarPill star={star} shown={star === 3 || hover.uid === `${row}:${col}`} />
          }}
        />
      </div>
      <div className="lg-bench" aria-label="Bench">
        {Array.from({ length: BENCH }, (_, i) => (
          <BenchSquare key={i} unit={bench.get(i)} />
        ))}
      </div>
    </section>
  )
}

function BenchSquare({ unit }: { unit: LiveTrackedUnit | undefined }) {
  const { lk } = useSetData()
  const c = unit ? lk.champions.get(unit.champion) : undefined
  if (!unit || !c) return <span className="lg-bench__slot" data-empty />
  return (
    <span className="lg-bench__slot" data-cost={c.cost} role="img" aria-label={`${c.name}, ${unit.stars}-star`}>
      <ChampionArt champion={c} variant="portrait" />
      {unit.stars > 1 && <span className="lg-bench__stars mono">{'★'.repeat(Math.min(3, unit.stars))}</span>}
      {unit.items.length > 0 && (
        <span className="lg-bench__items">
          {unit.items.map((id, n) => (
            <ItemIcon key={n} item={lk.items.get(id)} className="lg-bench__item" />
          ))}
        </span>
      )}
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

function NumbersCard({ player, isMe, reads, game }: { player: LiveTrackedPlayer; isMe: boolean; reads: LiveReads; game: LiveGame }) {
  if (!isMe) {
    return (
      <section className="card lg-card" aria-label="Player">
        <h2 className="card__title card__title--sm">Player</h2>
        <div className="lg-stats">
          <Stat label="Health" value={player.health === null ? null : String(player.health)} />
          <Stat label="Level" value={player.level === null ? null : String(player.level)} />
          <Stat label="Place" value={String(player.order + 1)} />
          {player.team && <Stat label="Team" value={player.team} />}
        </div>
      </section>
    )
  }
  const gold = numberOf(reads.gold)
  const level = numberOf(reads.level)
  const xp = numberOf(reads.xp)
  const health = player.health ?? numberOf(reads.health).value
  const timer = reads.timer?.certain ? reads.timer.value : null
  return (
    <section className="card lg-card" aria-label="You">
      <h2 className="card__title card__title--sm">{playerName(player)}</h2>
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

function AugmentsCard({ player, isMe, reads }: { player: LiveTrackedPlayer; isMe: boolean; reads: LiveReads }) {
  const { augments } = useSetData()
  // Mine: the tracker's (sure reads in planning), else this frame's sure ones.
  const ids = isMe && player.augments.length === 0 ? reads.augments.augments.filter((a) => a.certain).map((a) => a.value) : player.augments
  const shown = ids.map((id) => (id ? augments.get(id) : undefined)).filter((a) => !!a)
  return (
    <section className="card lg-card" aria-label="Augments">
      <h2 className="card__title card__title--sm">Augments</h2>
      {shown.length === 0 ? (
        <p className="lg-none">{isMe ? 'None yet' : 'Not seen yet'}</p>
      ) : (
        <div className="lg-augs">
          {shown.map((a, i) => (
            <span key={i} className="lg-aug">
              <AugmentTile augment={a} size="xs" />
              <span className="lg-aug__name truncate">{a.name}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

function ItemsCard({ player, isMe, reads }: { player: LiveTrackedPlayer; isMe: boolean; reads: LiveReads }) {
  const { lk } = useSetData()
  const ids: string[] = isMe ? reads.bench.map(benchItem).filter((x): x is string => !!x) : player.items
  return (
    <section className="card lg-card" aria-label="Item bench">
      <h2 className="card__title card__title--sm">Items</h2>
      {ids.length === 0 ? (
        <p className="lg-none">{isMe ? 'No items on the bench' : 'Not seen yet'}</p>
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

function TraitsCard({ player }: { player: LiveTrackedPlayer }) {
  const { lk } = useSetData()
  const statuses = computeTraits(
    player.board.map((u) => ({ championId: u.champion, star: u.stars, itemIds: u.items })),
    lk
  )
  return (
    <section className="card lg-card" aria-label="Traits">
      <h2 className="card__title card__title--sm">Traits</h2>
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

// ---- Shop -------------------------------------------------------------------------------------

function ShopCard({ game, reads }: { game: LiveGame; reads: LiveReads }) {
  const { lk } = useSetData()
  const ids = game.shop.length > 0 ? game.shop : (reads.shop?.slots ?? []).map((s) => (s.certain ? s.value : null))
  return (
    <section className="card lg-shop" aria-label="Shop">
      <h2 className="card__title card__title--sm">Shop</h2>
      <div className="lg-shop__cards">
        {Array.from({ length: 5 }, (_, i) => {
          const c = ids[i] ? lk.champions.get(ids[i]!) : undefined
          return c ? (
            <span key={i} className="lg-shop__card" data-cost={c.cost}>
              <ChampionArt champion={c} variant="card" />
              <span className="lg-shop__name truncate">{c.name}</span>
              <span className="lg-shop__cost mono">{c.cost}</span>
            </span>
          ) : (
            <span key={i} className="lg-shop__card" data-empty />
          )
        })}
      </div>
    </section>
  )
}

// ---- Opponents --------------------------------------------------------------------------------

function OpponentsCard({ game, selected, onSelect, late }: { game: LiveGame; selected: string | null; onSelect: (key: string) => void; late: number }) {
  const { lk } = useSetData()
  return (
    <section className="card lg-opps" aria-label="Opponents">
      <h2 className="card__title card__title--sm">Opponents</h2>
      {game.opponents.length === 0 ? (
        <p className="lg-none">{game.mode === 'tockers' ? "Tocker's Trials has no opponents." : 'Reading the player list…'}</p>
      ) : (
        <div className="lg-opps__grid">
          {game.opponents.map((o) => (
            <button
              key={o.key}
              className="lg-opp"
              aria-pressed={selected === o.key}
              data-dead={!o.alive || undefined}
              data-team={o.team ?? undefined}
              onClick={() => onSelect(o.key)}
              data-testid="live-opponent"
            >
              <span className="lg-opp__head">
                {o.team && <span className="lg-opp__team" />}
                <span className="lg-opp__name truncate">{playerName(o)}</span>
                <span className="lg-opp__hp mono">{o.health ?? '—'}</span>
              </span>
              <span className="lg-opp__meta">
                <span>Level {o.level ?? '—'}</span>
                <span className="truncate">{seenText(o, late)}</span>
              </span>
              <span className="lg-opp__units">
                {o.board.slice(0, 10).map((u, i) => {
                  const c = lk.champions.get(u.champion)
                  return c ? (
                    <span key={i} className="lg-opp__unit" data-cost={c.cost}>
                      <ChampionArt champion={c} variant="icon" />
                    </span>
                  ) : null
                })}
                {o.board.length === 0 && <span className="lg-none">No board seen</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
