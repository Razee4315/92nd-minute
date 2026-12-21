"""Field and terrace sounds.  python tools/audio/effects.py record | build

record asks ElevenLabs sound generation for each prompt once (the raw takes stay in artifacts/audio/sfx).
build trims, levels and layers them with synthesised parts and writes public/audio. See voice.py for the key.
"""
import os
import sys
from voice import WORK, request, spent

RAW = os.path.join(WORK, 'sfx')
# name: (seconds, prompt influence, loop, prompt)
PROMPTS = {
    'terrace': (10, 0.5, True, 'Open-air village football crowd of a few hundred men and boys sitting on stone terraces in a mountain valley, relaxed murmur of voices, scattered whistles and hand claps, light wind, no music, no indoor echo, field recording'),
    'terrace_goal': (6, 0.5, False, 'A few hundred men on an outdoor terrace erupt with joy when their village football team scores, sudden loud cheering, shouting, finger whistles, clapping, open air, no music, close field recording'),
    'terrace_ooh': (2.5, 0.5, False, 'Outdoor crowd of men gasp then groan "ooooh" together as a football shot narrowly misses, open air, field recording'),
    'terrace_rise': (3, 0.5, False, 'Outdoor crowd of men getting excited, rising shouts of encouragement and whistles building quickly, open air, field recording'),
    'applause': (3, 0.5, False, 'Warm appreciative applause from a few hundred people outdoors, a couple of whistles, open air, no voices close'),
    'slide_dirt': (1.5, 0.6, False, 'Footballer sliding tackle on dry dusty dirt pitch, gritty gravel scrape, single slide, close, dry, no voice'),
    'steps_dirt': (2.0, 0.6, False, 'Single person running in football boots on hard dry dirt, crisp gritty footsteps, evenly spaced, close, dry, no voice'),
    'volley': (0.8, 0.6, False, 'One very powerful football kick, deep leather thump with sharp slap, dry close microphone, no reverb'),
    'bounce_dirt': (0.8, 0.6, False, 'Single leather football bounce on hard dry earth, hollow thud with a little grit, close, dry'),
    'net': (1.2, 0.6, False, 'Football hits the back of the goal net, taut nylon swish and ripple, close, dry, no crowd'),
    'clash': (0.8, 0.6, False, 'Two footballers collide in a tackle, shin pads knock and boots thud on dirt, single impact, dry, no voice'),
}


def record():
    os.makedirs(RAW, exist_ok=True)
    for name, (seconds, influence, loop, prompt) in PROMPTS.items():
        path = os.path.join(RAW, name + '.mp3')
        if os.path.exists(path):
            continue
        body = {'text': prompt, 'duration_seconds': seconds, 'prompt_influence': influence, 'model_id': 'eleven_text_to_sound_v2'}
        if loop:
            body['loop'] = True
        data = request('sound-generation?output_format=mp3_44100_128', body, 'sfx-' + name, seconds * 20)
        open(path, 'wb').write(data)
        print(name, len(data) / 16000, f'{spent():.0f} spent', flush=True)


if __name__ == '__main__':
    if sys.argv[1] == 'record':
        record()
    else:
        from effects_build import build
        build()
