"""Spectators and touchline staff for both grounds, painted with FLUX.2 [klein] 4B.

    python people.py local|club

Six invented people at a time sit in a line. The same six are then painted standing,
clapping, cheering, waving and from behind, so a spectator keeps one face and one coat
while the stand reacts. Every state is painted several times and the best one is kept.
"""
import json
import sys
import time

from common import *
from brush import brush
from paint import cut_out, figures

STATES = ('sit', 'stand', 'clap', 'cheer', 'wave', 'back')
TRIES = 2 if SMOKE else 10
SIZE_OF_LINE = (1024, 512) if SMOKE else (1536, 768)
PLAIN = ('No logos, no lettering, no brand marks, no stripes on sleeves or trousers, no club badges, no green clothing. Perfectly flat bright green chroma key background, no floor, no shadow. '
         'Photograph, sharp focus, soft even daylight.')
APART = 'six separate people with a clear green gap between each of them, full body from head to shoes, nobody cropped, all the same scale'

LOCAL = [
    'six men from a mountain town aged 20 to 60 in winter clothes: black padded jacket, brown wool waistcoat over a cream shalwar kameez, navy anorak, grey hooded sweatshirt, maroon sweater, dark leather jacket',
    'four men and two boys in everyday clothes: white shalwar kameez with a black waistcoat, beige wool pakol hat and brown shawl, blue denim jacket, a boy in a red jumper, a boy in a yellow jacket, grey tracksuit',
    'three women in long coats with loosely draped patterned headscarves in burgundy, navy and mustard, a grandfather with a white beard and wooden stick, a father in a grey coat and a teenage boy in an orange anorak',
    'six young friends aged 18 to 25: a white knitted jumper, a black tracksuit jacket, a sky blue shalwar kameez, a camel overcoat, a checked flannel shirt over a grey hoodie, a dark red bomber jacket, two of them in woollen caps',
]
# Plain light grey takes the club colour in the game's shader.
CLUB = [
    'six different football supporters aged 20 to 60, men with short beards, all in plain light grey padded jackets and plain light grey scarves, dark trousers',
    'three women with plain light grey headscarves and light grey coats and three men in plain light grey sports jackets, dark trousers',
    'six young supporters, four men and two women, in plain light grey hooded sweatshirts and light grey woollen hats, blue jeans',
    'a grandfather in a plain light grey coat and scarf, two boys in plain light grey football shirts over long sleeves, a mother in a light grey headscarf and coat, two men in plain light grey shirts and scarves',
]
CREW = [
    ('crew', 'six people who work beside a football pitch: a photographer kneeling with a long lens camera, a photographer standing with a camera, a steward in a plain orange high visibility vest, a steward in a plain yellow high visibility vest, '
             'a medic in a plain red jacket with a small bag, a team coach in a plain dark tracksuit with folded arms'),
    ('ball', 'six people who help at a football match: two boys and one girl aged 13 in plain blue bibs, one of them holding a white football, a television camera operator with a shoulder camera, a substitute in a plain long padded coat, '
             'a groundsman in overalls with a rake'),
]
ACTIONS = {
    'stand': 'now all standing up straight in a relaxed way, looking ahead, hands in pockets or folded',
    'clap': 'now all standing and clapping their hands in front of the chest, smiling',
    'cheer': 'now all jumping for joy with both arms raised high and mouths open, celebrating a goal',
    'wave': 'now all standing, each swinging a plain light grey scarf above the head with one hand, shouting',
    'back': 'now all standing and seen exactly from behind, backs of heads and jackets, no faces visible',
}


def torso(person):
    """Average colour of the clothes, which tells whether it is still the same person."""
    h = person.shape[0]
    part = person[int(h * 0.28):int(h * 0.62)]
    weight = part[..., 3:]
    return (part[..., :3] * weight).sum((0, 1)) / max(float(weight.sum()), 1.0)


def judge(picture, base=None):
    """Splits a line-up into people and scores it. None when it cannot be used."""
    rgba = cut_out(picture)
    solid = rgba[..., 3] > 0.5
    if solid[:3].any() or solid[-2:].any() or solid[:, :3].any() or solid[:, -3:].any():
        return None
    people = figures(rgba)
    if people is None:
        return None
    ratios = [p.shape[1] / p.shape[0] for p in people]
    if min(ratios) < 0.16 or max(ratios) > 0.95:
        return None
    # Half-transparent pixels away from the outline are holes that the key ate.
    soft = ((rgba[..., 3] > 0.15) & (rgba[..., 3] < 0.85)).sum() / max(solid.sum(), 1)
    score = 1.0 - 2.5 * float(soft)
    detail = cv2.Laplacian(picture.mean(2), cv2.CV_32F)
    score += min(0.25, 4 * float(np.abs(detail)[solid].mean()))
    if base is not None:
        moved = [float(np.abs(torso(a) - torso(b)).mean()) for a, b in zip(people, base)]
        if max(moved) > 0.22:
            return None
        score -= 2.0 * float(np.mean(moved))
    return score, people


def best_of(make, base=None, tries=TRIES):
    """Paints until `tries` pictures are judged, or gives up after three times as many."""
    best, judged = None, 0
    for seed in range(tries * 3):
        picture = make(seed)
        found = judge(picture, base)
        if found is None:
            continue
        judged += 1
        if best is None or found[0] > best[0]:
            best = (*found, picture)
        if judged >= tries:
            break
    return best


def store(name, people):
    for i, p in enumerate(people):
        image = np.round(np.clip(p, 0, 1) * 255).astype(np.uint8)[..., [2, 1, 0, 3]]
        cv2.imwrite(path('raw', 'people', f'{name}-{i}.png'), image)


def group(name, who, number, states=STATES[1:], pose='sit side by side facing the camera on invisible seats with their hands resting on their knees'):
    if finished('people-' + name):
        return
    began = time.time()
    first = best_of(lambda seed: brush(f'Studio line-up of {who}. They {pose}, {APART}. The people are invented and ordinary. {PLAIN}', None, SIZE_OF_LINE, seed=1000 * number + seed))
    got = {}
    if first is None:
        log(name, 'no usable line-up; older people will stand in')
    else:
        got['base'] = round(first[0], 3)
        store(f'{name}-sit', first[1])
        for k, state in enumerate(states):
            found = best_of(lambda seed: brush(f'The same six people with the same faces, hair and clothes in the same order, {ACTIONS[state]}, {APART}. {PLAIN}', first[2], SIZE_OF_LINE, seed=1000 * number + 97 * (k + 1) + seed), first[1])
            if found is None:
                log(name, state, 'could not be painted; the nearest state stands in')
                continue
            got[state] = round(found[0], 3)
            store(f'{name}-{state}', found[1])
    note('people/' + name, {'states': got, 'problems': [] if len(got) > len(states) // 2 else ['few usable pictures']})
    log(name, json.dumps(got))
    finish('people-' + name, began)


if __name__ == '__main__':
    which = sys.argv[1]
    crowd = LOCAL if which == 'local' else CLUB
    for k, who in enumerate(crowd[:1] if SMOKE else crowd):
        group(f'{which}{k}', who, 10 * (which == 'club') + k + 1)
    if which == 'local' and not SMOKE:
        for k, (name, who) in enumerate(CREW):
            group(name, who, 30 + k, states=(), pose='pose side by side facing the camera')
