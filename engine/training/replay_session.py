"""Replays a recorded match (dev mode's Record matches) through the current engine.

    python -m training.replay_session <session folder> <out folder> [seconds between frames]

Planning frames only (1 a second by default). Per frame: every unit (bar, place, the champion
model's read and ALL its probabilities, a crop PNG of my units) and the whole trait panel (no
per-frame text model budget). Writes <out>/frames.jsonl, <out>/crops/ and <out>/classes.json.
Then training.trait_labels names my board units with the game's trait panel as the referee.
Run it at idle priority while the game is open.
"""
import sys, json, gzip
from pathlib import Path
import cv2, numpy as np
ENG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENG)); sys.path.insert(0, str(ENG/'scripts'))
from squire_engine.reader import Reader, Paths
from squire_engine.frame import Frame
from squire_engine import champions as CH
from session import load

folder, out = Path(sys.argv[1]), Path(sys.argv[2])
step = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
(out/'crops').mkdir(parents=True, exist_ok=True)
s = load(folder)
reader = Reader(Paths(ENG.parent / 'assets', ENG.parent / 'data', ENG / 'cache'))
reader.read_trait_panel = True

# stash crops + full probs from the champion model
stash = []
orig = CH.ChampionReader.read
def read(self, board, bars):
    res = orig(self, board, bars)
    self._cache = {}
    for b, r in zip(bars, res):
        c = self.crop(board, b['right'], b['top'])
        p = None
        if c is not None:
            x = cv2.resize(c[:, :, :3], (self.size, self.size), interpolation=cv2.INTER_AREA)
            x = cv2.cvtColor(x, cv2.COLOR_BGR2RGB)[None].astype(np.float32).transpose(0, 3, 1, 2) / 255
            x = (x - self.mean) / self.std
            lg = self.session.run(None, {'image': x})[0][0].astype(np.float64)
            p = np.exp(lg - lg.max()); p /= p.sum()
        stash.append((c, p))
    return res
CH.ChampionReader.read = read
from squire_engine import traitpanel as TP
_tp = TP.TraitPanelReader.read
TP.TraitPanelReader.read = lambda self, frame, budget=99: _tp(self, frame, budget=99)

# wanted times: planning reads, every `step` seconds
want = []
last = -1e9
for r in s.reads:
    if (r.game.get('phase') == 'planning') and r.t - last >= step * 1000 and r.part:
        want.append(r); last = r.t
print('frames wanted', len(want))
part = s.parts[0]
cap = cv2.VideoCapture(str(folder / part.file))
wi = 0; n = 0
f = open(out/'frames.jsonl', 'w')
classes = None
while wi < len(want):
    ok, img = cap.read()
    if not ok: break
    sec = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
    r = want[wi]
    if (r.t - part.started_at) / 1000 > sec: continue
    wi += 1
    stash.clear()
    frame = Frame.from_screenshot(img, mode='ranked')
    reader.calibrate(frame)
    res = reader.read(frame)
    classes = reader.champions.classes
    units = []
    k = 0
    for u in res.get('units') or []:
        if 'champion' not in u: continue
        c, p = stash[k] if k < len(stash) else (None, None); k += 1
        name = None
        if u['side'] == 'mine' and c is not None:
            name = f'{n:05d}_{len(units)}.png'; cv2.imwrite(str(out/'crops'/name), c)
        units.append({k2: u[k2] for k2 in ('x', 'y', 'side', 'zone', 'hex', 'benchSlot', 'stars')} |
                     {'champion': u['champion']['value'], 'conf': u['champion']['confidence'], 'crop': name,
                      'p': None if p is None else [round(float(v), 4) for v in p],
                      'items': [i['value'] for i in u['items']]})
    f.write(json.dumps({'i': n, 't': r.t, 'sec': round((r.t - s.t0) / 1000, 1), 'round': r.game.get('round'),
                        'panel': res.get('traitPanel'), 'units': units, 'logged': r.game.get('me', {}).get('board')}) + '\n')
    n += 1
    if n % 100 == 0: print(n, flush=True)
json.dump(classes, open(out/'classes.json', 'w'))
print('done', n)
