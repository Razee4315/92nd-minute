"""Runs everything side by side: two painters on the graphics card, the rest on the processor.

A finished job leaves a marker, so running this again only does what is missing. A job
that fails does not stop the others; the pages are then filled with people of today.
"""
import subprocess, sys, threading, time
from common import *

HERE = os.path.dirname(os.path.abspath(__file__))
failed = []


def run(name, *command):
    began = time.time()
    file = path('logs', name + '.log')
    with open(file, 'a') as out:
        code = subprocess.call([sys.executable, os.path.join(HERE, command[0]), *command[1:]], stdout=out, stderr=subprocess.STDOUT)
    if code:
        failed.append(name)
        tail = open(file).read().splitlines()[-12:]
        log(f'FAILED {name} after {time.time() - began:.0f} s, see {file}\n   ' + '\n   '.join(tail))
    else:
        log(f'done {name} in {time.time() - began:.0f} s')
    return code


def card():
    """Gigabytes on the graphics card, 0 without one."""
    try:
        return int(subprocess.check_output(['nvidia-smi', '--query-gpu=memory.total', '--format=csv,noheader,nounits'], text=True).split()[0]) / 1024
    except (OSError, subprocess.CalledProcessError):
        return 0


def main():
    gb = card()
    log(f'{gb:.0f} GB on the graphics card, {os.cpu_count()} processors')
    both = gb >= 38
    first = lambda: run('people-local', 'people.py', 'local')

    def second():
        # Stone walls come first, because the facade page is waiting for them.
        run('faces', 'faces.py')
        facade.start()
        run('people-club', 'people.py', 'club')
    facade = threading.Thread(target=lambda: run('facade', 'facade.py'))
    folds = threading.Thread(target=lambda: run('folds', 'folds.py'))
    folds.start()
    if both:
        lanes = [threading.Thread(target=second), threading.Thread(target=first)]
        lanes[0].start()
        # Let the first one fetch the model, so it is not downloaded twice.
        said = lambda: os.path.exists(path('logs', 'faces.log')) and 'loaded in' in open(path('logs', 'faces.log')).read()
        while lanes[0].is_alive() and not said() and not os.path.exists(path('done', 'stone')):
            time.sleep(2)
        lanes[1].start()
        watch(lanes)
        for lane in lanes:
            lane.join()
    else:
        second()
        first()
    facade.join()
    folds.join()
    if run('atlas', 'atlas.py') == 0:
        run('finish', 'finish.py')
        print(open(path('logs', 'finish.log')).read()[-3500:])
    log('ALL DONE' if not failed else 'FINISHED, but these failed: ' + ', '.join(failed))
    sys.exit(1 if failed else 0)


def watch(lanes):
    """A line every minute, so a long run is visibly alive."""
    def look():
        while any(lane.is_alive() for lane in lanes):
            time.sleep(60)
            try:
                use = subprocess.check_output(['nvidia-smi', '--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader'], text=True).strip()
            except (OSError, subprocess.CalledProcessError):
                use = 'no card'
            marks = os.listdir(path('done', '')) if os.path.isdir(path('done', '')) else []
            log('card', use, '| finished:', ', '.join(sorted(marks)) or 'nothing yet')
    threading.Thread(target=look, daemon=True).start()


if __name__ == '__main__':
    main()
