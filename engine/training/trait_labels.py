"""Labels my board units in replayed frames with the game's trait panel as the referee.

    python -m training.trait_labels <replay out folder>     (after training.replay_session)


For each frame whose panel was read completely and surely: find the champion for every board unit
(from each unit's top-K model guesses) such that the traits they make equal the panel's counts
exactly (Collab skipped), maximising the summed log probability. A unit gets a label only when
the best consistent assignment beats every consistent alternative for THAT unit by a margin.
Output: labels.jsonl  {crop, champion, model, p_model, p_label, margin, frame, round}
"""
import json, math, sys
from pathlib import Path

ENG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENG))
from squire_engine.traitmath import TraitMath

out = Path(sys.argv[1])
K = 8
MARGIN = math.log(20)  # the winner must be 20x likelier than any consistent alternative for that unit

tm = TraitMath(ENG.parent / 'data', 'set-19')
classes = json.load(open(out / 'classes.json'))
EMBLEM = tm.emblem


def unit_traits(cid, items):
    return set(tm.champ_traits.get(cid, [])) | {EMBLEM[i] for i in items if i in EMBLEM}


def counts(assign, units):
    per = {}
    for cid, u in zip(assign, units):
        st, ts = per.get(cid, (0, set()))
        per[cid] = (max(st, u['stars']['value'] or 1), ts | unit_traits(cid, u['items']))
    c = {}
    for st, ts in per.values():
        for t in ts:
            if t in tm.per_game:
                continue
            c[t] = c.get(t, 0) + (st if t in tm.by_stars else 1)
    return c


def ok_partial(c, target, hidden):
    if hidden is None:
        return all(n <= target.get(t, 0) for t, n in c.items())
    extra = [t for t in c if t not in target]
    return all(n <= target[t] for t, n in c.items() if t in target) and len(extra) <= hidden


def ok_full(c, target, hidden):
    if hidden is None:
        return c == target
    extra = [t for t in c if t not in target]
    return all(c.get(t, 0) == n for t, n in target.items()) and len(extra) == hidden


def solve(units, target, cands, hidden=None):
    """All consistent assignments with their scores (beam with pruning), best first."""
    order = sorted(range(len(units)), key=lambda i: -max(p for _, p in cands[i]))
    states = [((), 0.0)]
    for depth, i in enumerate(order):
        nxt = []
        for assign, sc in states:
            for cid, p in cands[i]:
                a = assign + (cid,)
                us = [units[j] for j in order[:depth + 1]]
                c = counts(a, us)
                if not ok_partial(c, target, hidden):
                    continue
                nxt.append((a, sc + math.log(max(p, 1e-6))))
        nxt.sort(key=lambda x: -x[1])
        states = nxt[:4000]
    full = []
    for a, sc in states:
        us = [units[j] for j in order]
        if ok_full(counts(a, us), target, hidden):
            back = [None] * len(units)
            for j, cid in zip(order, a):
                back[j] = cid
            full.append((back, sc))
    return full


labels = []
stats = {'frames': 0, 'complete': 0, 'solved': 0, 'nosolution': 0, 'labelled': 0}
for line in open(out / 'frames.jsonl'):
    fr = json.loads(line)
    stats['frames'] += 1
    panel = fr['panel'] or {}
    rows = panel.get('traits') or []
    if not rows:
        continue
    hidden = None
    if panel.get('full'):
        if not panel.get('hidden'):
            continue
        hidden = panel['hidden']
    if not all(r['trait'].get('certain') and r.get('count') is not None for r in rows):
        continue
    stats['complete'] += 1
    target = {r['trait']['value']: r['count'] for r in rows if r['trait']['value'] not in tm.per_game}
    units = [u for u in fr['units'] if u['side'] == 'mine' and u['zone'] == 'board' and u['p']]
    if not units or len(units) > 10:
        continue
    cands = []
    for u in units:
        p = u['p']
        top = sorted(range(len(p)), key=lambda j: -p[j])[:K]
        cands.append([(classes[j], p[j]) for j in top])
    sols = solve(units, target, cands, hidden)
    if not sols:
        stats['nosolution'] += 1
        continue
    stats['solved'] += 1
    best, bsc = sols[0]
    for k, u in enumerate(units):
        alt = [sc for a, sc in sols[1:] if a[k] != best[k]]
        margin = bsc - max(alt) if alt else 99.0
        if margin < MARGIN:
            continue
        pl = dict(cands[k]).get(best[k], 0)
        labels.append({'crop': u['crop'], 'champion': best[k], 'model': u['champion'], 'p_model': u['conf'], 'p_label': pl,
                       'margin': round(margin, 2), 'frame': fr['i'], 'round': fr['round'], 'sec': fr['sec'], 'hex': u['hex'], 'y': u['y']})
        stats['labelled'] += 1
json.dump(stats, sys.stdout); print()
with open(out / 'labels.jsonl', 'w') as f:
    for l in labels:
        f.write(json.dumps(l) + '\n')
from collections import Counter
c = Counter(l['champion'] for l in labels)
fixed = Counter((l['model'], l['champion']) for l in labels if l['model'] != l['champion'])
print('labels per champion:', c.most_common())
print('model was different:', fixed.most_common(25))
