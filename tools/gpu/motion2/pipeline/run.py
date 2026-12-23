"""Run pack two, one wave after another, each stage in its own process so the card starts empty.

    python run.py [--smoke] [--out FOLDER] [--wave shots footwork ...] [--stage free polish ...]

Every wave ends with an export of everything finished so far. Work already in the output folder is
never made twice, so the same command picks up after a disconnect.
"""
import argparse
import json
import os
import subprocess
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
base = os.path.join(os.path.dirname(here), "base")
if not os.path.isdir(base):
    base = os.path.join(here, "..", "..", "motion", "pipeline")
sys.path[:0] = [here, base]
stages = {"capture": ["stages.py", "capture"], "free": ["make.py", "free"], "polish": ["stages.py", "polish"], "evolve1": ["make.py", "evo1"], "polish1": ["stages.py", "polish"],
          "evolve2": ["make.py", "evo2"], "polish2": ["stages.py", "polish"], "physics": ["stages.py", "physics"], "final": ["stages.py", "final"], "export": ["stages.py", "export"], "preview": ["stages.py", "preview"]}
# One failing here leaves other sources of takes, so the wave goes on.
optional = {"capture", "evolve1", "evolve2", "physics", "preview"}


def card():
    try:
        text = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, check=True).stdout
        name, size = text.strip().splitlines()[0].rsplit(",", 1)
        return name.strip(), float(size) / 1024
    except Exception:
        return "no GPU", 0.


def main():
    from clips import clips, wave, waves
    names = [n for n, _ in waves]
    p = argparse.ArgumentParser()
    p.add_argument("--smoke", action="store_true", help="nine clips, few takes, every stage, some minutes")
    p.add_argument("--out", default="/content/motion2-out")
    p.add_argument("--root", default="/content/motion")
    p.add_argument("--wave", nargs="*", default=[], choices=names)
    p.add_argument("--stage", nargs="*", default=[], choices=list(stages))
    p.add_argument("--clips", nargs="*", default=[])
    p.add_argument("--set", nargs="*", default=[], metavar="NAME=VALUE")
    a = p.parse_args()
    gpu, gb = card()
    large = gb >= 39
    tier = {1: 1.4, 2: 1.0, 3: .7, 4: .5}
    weight = [sum(tier[c.tier] for c in clips if wave(c) == i) for i in range(len(waves))]
    cfg = dict(smoke=a.smoke, out=a.out + ("/smoke" if a.smoke else ""), clips=a.clips, wave="", part=1., models=f"{a.root}/models", cmu=f"{a.root}/cmu", seed=292,
               workers=max(2, min(16, (os.cpu_count() or 2) - 1)), batch=0, takes=0, steps=60, steps_evolve=80, kept=56, parents=10,
               minutes_free=85, minutes_evolve=45, minutes_physics=45, polish_steps=600, polish_final=3000, polish_batch=1024 if large else 384, finalists=16, export_takes=3,
               physics_batch=32 if large else 12, physics_samples=512 if large else 256, physics_rounds=2, physics_ahead=4, physics_help=2.0, physics_takes=6)
    if a.smoke:
        cfg.update(takes=48, steps=24, steps_evolve=24, kept=12, parents=4, polish_steps=150, polish_final=300, finalists=4, export_takes=2, physics_batch=6, physics_samples=96, physics_rounds=1, physics_takes=2, batch=256)
    for s in a.set:
        k, v = s.split("=", 1)
        if k not in cfg:
            p.error(f"no setting named {k}; there are: {', '.join(cfg)}")
        cfg[k] = json.loads(v)
    os.makedirs(cfg["out"], exist_ok=True)
    env = {**os.environ, "PYTHONPATH": os.pathsep.join([here, base]), "PYTHONUNBUFFERED": "1", "TOKENIZERS_PARALLELISM": "false", "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1",
           "PYTORCH_ALLOC_CONF": "expandable_segments:True"}
    if sys.platform == "linux":
        env.setdefault("MUJOCO_GL", "egl")
    env.pop("HF_TOKEN", None)
    env["MOTION_SETTINGS"] = os.path.join(cfg["out"], "settings.json")
    print(f"{gpu} {gb:.0f} GB, {os.cpu_count()} cores. Output: {cfg['out']}", flush=True)
    whole = time.time()
    broken, beside = [], []
    for w in [None] if a.smoke or a.clips else a.wave or names:
        i = names.index(w) if w else None
        cfg.update(wave=w or "", part=weight[i] / sum(weight) if w else 1.)
        with open(env["MOTION_SETTINGS"], "w") as f:
            json.dump(cfg, f, indent=1)
        for s in a.stage or stages:
            print(f"\n== {w or 'clips'} / {s}", flush=True)
            t = time.time()
            if s == "preview" and not a.smoke:
                # Pictures are drawn beside the next wave, from a copy of the settings.
                own = os.path.join(cfg["out"], f"settings-{w or 'clips'}.json")
                with open(own, "w") as f:
                    json.dump(cfg, f)
                beside.append((w or "clips", subprocess.Popen([sys.executable, os.path.join(here, stages[s][0]), *stages[s][1:]], env={**env, "MOTION_SETTINGS": own}, cwd=here)))
                continue
            code = subprocess.run([sys.executable, os.path.join(here, stages[s][0]), *stages[s][1:]], env=env, cwd=here).returncode
            spent = round(time.time() - t)
            print(f"-- {w or 'clips'} / {s}: {spent} s" + (f", stopped with error {code}" if code else ""), flush=True)
            with open(os.path.join(cfg["out"], "times.jsonl"), "a") as f:
                f.write(json.dumps(dict(gpu=gpu, smoke=a.smoke, wave=w, stage=s, seconds=spent, error=code)) + "\n")
            if code:
                broken.append(f"{w or 'clips'}/{s}")
                if s not in optional:
                    print("The rest of this wave is skipped.", flush=True)
                    break
        print(f"\n{(time.time() - whole) / 3600:.2f} h so far, about {(time.time() - whole) / 3600 * 9.6:.0f} compute units", flush=True)
    for w, drawing in beside:
        if drawing.wait():
            broken.append(f"{w}/preview")
    if broken:
        sys.exit(f"These stopped with an error, see above. Run the same command again to retry them: {', '.join(broken)}")


if __name__ == "__main__":
    main()
