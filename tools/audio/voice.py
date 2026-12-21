"""Records the commentary script (lines.txt) with ElevenLabs and cuts it into one clip per line.

  python tools/audio/voice.py record      # speaks only the lines that have no take yet
  python tools/audio/voice.py recut       # slices the stored recordings again
  python tools/audio/voice.py build       # masters the takes into public/voice and writes src/commentaryLines.ts

The API key is read at run time from the file named by EL_KEY_FILE and is never printed or stored.
Takes live in artifacts/audio/takes (not in the repository), keyed by voice and exact text, so a line
that has been paid for is never spoken twice. Every request adds its cost to artifacts/audio/tally.jsonl.
"""
import base64, hashlib, json, os, re, subprocess, sys, time, unicodedata, urllib.error, urllib.request
from collections import defaultdict
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
WORK = os.path.join(ROOT, 'artifacts', 'audio')
TAKES = os.path.join(WORK, 'takes')
RAW = os.path.join(WORK, 'raw')
TALLY = os.path.join(WORK, 'tally.jsonl')
OUT = os.path.join(ROOT, 'public', 'voice')
LIMIT = int(os.environ.get('EL_LIMIT', '8000'))
SR = 44100

# Premade ElevenLabs voices: Daniel leads, George sits beside him.
VOICES = {'lead': 'onwK4e9ZLuTAKqWW03F9', 'co': 'JBFqnCBsd6RMkjVDRZzb'}
# energy -> (direction for eleven_v3, stability, lines per direction, loudness of the finished clip)
ENERGY = {
    'calm': ('[warmly]', 0.5, 4, -19.5),
    'bright': ('[excited]', 0.5, 4, -18.0),
    'hot': ('[shouting excitedly]', 0.0, 3, -16.5),
    'roar': ('[screaming with joy]', 0.0, 2, -15.0),
    'name': ('[shouting excitedly]', 0.0, 8, -16.0),
}
CO_TAG = {'calm': '[dryly]', 'bright': '[mischievously]', 'hot': '[laughing, excited]'}


def slug(text):
    text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '', text)


def script():
    """Every line as (voice, event, energy, text, id)."""
    rows, count = [], defaultdict(int)
    for name in ('lines.txt', 'names.txt'):
        path = os.path.join(HERE, name)
        if not os.path.exists(path):
            continue
        head = None
        for raw in open(path, encoding='utf8'):
            line = raw.strip()
            if not line or line[0] == '#':
                continue
            if line[0] == '@':
                head = line[1:].split()
                continue
            voice, event, energy = head
            count[voice, event] += 1
            tail = slug(line) if energy == 'name' else str(count[voice, event])
            rows.append((voice, event, energy, line, f'{voice}-{event}-{tail}'))
    return rows


def take_path(voice, energy, text):
    return os.path.join(TAKES, voice + '-' + hashlib.sha1(f'{voice}|{energy}|{text}'.encode()).hexdigest()[:14] + '.wav')


def spent():
    if not os.path.exists(TALLY):
        return 0
    return sum(json.loads(l)['cost'] for l in open(TALLY, encoding='utf8'))


def request(path, body, label, estimate):
    if spent() + estimate > LIMIT:
        raise SystemExit(f'Stopped: {spent():.0f} credits spent, {estimate:.0f} more would pass {LIMIT}')
    key = open(os.environ['EL_KEY_FILE']).read().strip()
    req = urllib.request.Request('https://api.elevenlabs.io/v1/' + path, json.dumps(body).encode(),
                                 {'xi-api-key': key, 'content-type': 'application/json'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                data = r.read()
                cost = float(r.headers.get('character-cost') or 0)
            with open(TALLY, 'a', encoding='utf8') as f:
                f.write(json.dumps({'label': label, 'cost': cost}) + '\n')
            return data
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(5)
                continue
            raise SystemExit(f'HTTP {e.code} {label}: ' + e.read().decode(errors='replace')[:300].replace(key, '***'))


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def save_wav(path, x):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', path],
                   input=x.astype(np.float32).tobytes(), check=True)


def rms(x, hop=441):
    n = len(x) // hop
    return np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)


def cut(x, align, prompt, spans):
    """Cut in the middle of the longest pause around each line change; the model's own timing can be a word out."""
    starts = align['character_start_times_seconds']
    ends = align['character_end_times_seconds']
    assert ''.join(align['characters']) == prompt, 'alignment does not match the prompt'
    env = np.convolve(rms(x), np.ones(3) / 3, 'same')
    edges = [0.0]
    for (_, a), (b, _) in zip(spans, spans[1:]):
        lo, hi = max(0, int(ends[a - 1] * 100) - 15), min(len(env), int(starts[b] * 100) + 45)
        near = env[max(0, lo - 80):hi + 80].max()
        best = (0, (lo + hi) // 2)
        i = lo
        while i < hi:
            j = i
            while j < hi and env[j] < near * 0.045:
                j += 1
            if j > i:
                best = max(best, (j - i, (i + j) // 2))
            i = max(j, i + 1)
        if not best[0]:
            best = (0, lo + int(np.argmin(env[lo:hi])))
        edges.append(best[1] / 100)
    edges.append(len(x) / SR)
    return [x[int(a * SR):int(b * SR)] for a, b in zip(edges, edges[1:])]


def trim(x, floor=0.02):
    env = rms(x)
    on = np.where(env > max(0.0015, env.max() * floor))[0]
    if not len(on):
        return x
    a, b = max(0, on[0] * 441 - 1300), min(len(x), on[-1] * 441 + 4400)
    y = x[a:b].copy()
    f = min(500, len(y) // 4)
    y[:f] *= np.linspace(0, 1, f)
    t = min(2600, len(y) // 3)
    y[-t:] *= np.linspace(1, 0, t) ** 1.5
    return y


def record(only=None):
    os.makedirs(TAKES, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)
    todo = defaultdict(list)
    for voice, event, energy, text, _ in script():
        if (not only or energy in only) and not os.path.exists(take_path(voice, energy, text)):
            if text not in todo[voice, energy]:
                todo[voice, energy].append(text)
    for (voice, energy), lines in todo.items():
        tag, stability, every, _ = ENERGY[energy]
        if voice == 'co':
            tag = CO_TAG.get(energy, tag)
        limit = 170 if energy in ('name',) else 330
        while lines:
            batch, prompt, spans = [], '', []
            while lines and (not batch or len(prompt) + len(lines[0]) < limit):
                text = lines.pop(0)
                if prompt:
                    prompt += '\n\n'
                if len(batch) % every == 0:
                    prompt += tag + ' '
                spans.append((len(prompt), len(prompt) + len(text)))
                prompt += text
                batch.append(text)
            label = f'{voice}-{energy}-{hashlib.sha1(prompt.encode()).hexdigest()[:8]}'
            keep = os.path.join(RAW, label + '.json')
            if os.path.exists(keep):
                data = json.load(open(keep, encoding='utf8'))
            else:
                data = json.loads(request(
                    f'text-to-speech/{VOICES[voice]}/with-timestamps?output_format=mp3_44100_128',
                    {'text': prompt, 'model_id': 'eleven_v3', 'voice_settings': {'stability': stability}},
                    label, len(prompt)))
                data['prompt'] = prompt
                json.dump(data, open(keep, 'w', encoding='utf8'))
            mp3 = os.path.join(RAW, label + '.mp3')
            open(mp3, 'wb').write(base64.b64decode(data['audio_base64']))
            parts = cut(decode(mp3), data['alignment'], prompt, spans)
            for text, x in zip(batch, parts):
                save_wav(take_path(voice, energy, text), trim(x))
            print(label, len(batch), 'lines', f'{spent():.0f} spent', flush=True)


def recut():
    """Slice every stored recording again, after a change to cut() or trim(). Costs nothing."""
    texts = {(v, e, t) for v, _, e, t, _ in script()}
    for name in sorted(os.listdir(RAW)):
        if not name.endswith('.json'):
            continue
        voice, energy = name.split('-')[:2]
        data = json.load(open(os.path.join(RAW, name), encoding='utf8'))
        spans, at = [], 0
        for block in data['prompt'].split('\n\n'):
            text = re.sub(r'^\[[^\]]*\] ', '', block)
            spans.append((at + len(block) - len(text), at + len(block)))
            at += len(block) + 2
        parts = cut(decode(os.path.join(RAW, name[:-5] + '.mp3')), data['alignment'], data['prompt'], spans)
        for (a, b), x in zip(spans, parts):
            if (voice, energy, data['prompt'][a:b]) in texts:
                save_wav(take_path(voice, energy, data['prompt'][a:b]), trim(x))


if __name__ == '__main__':
    if sys.argv[1] == 'record':
        record(set(sys.argv[2:]))
    elif sys.argv[1] == 'recut':
        recut()
    else:
        from voice_build import build
        build()
