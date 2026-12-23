"""Run the stages in order, each in its own process so the card is empty when the next one starts.

    python run.py [--smoke] [--out FOLDER] [stage ...]

Stages: capture free text-encode text shortlist physics final export. With none named, everything
that needs no token runs. Finished work in the output folder is never made twice.
"""
import argparse
import json
import os
import subprocess
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
stages = {
    "capture": ["stage_capture.py"], "free": ["stage_generate.py", "free"], "text-encode": ["stage_text.py"], "text": ["stage_generate.py", "text"],
    "shortlist": ["stage_pick.py", "shortlist"], "physics": ["stage_physics.py"], "final": ["stage_pick.py", "final"], "export": ["stage_export.py"],
}
no_token = ["capture", "free", "shortlist", "physics", "final", "export"]


def card():
    try:
        text = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, check=True).stdout
        name, size = text.strip().splitlines()[0].rsplit(",", 1)
        return name.strip(), float(size) / 1024
    except Exception:
        return "no GPU", 0.


def main():
    p = argparse.ArgumentParser()
    p.add_argument("stage", nargs="*", metavar="stage", help=", ".join(stages))
    p.add_argument("--smoke", action="store_true", help="four clips, a few takes, every stage, a few minutes")
    p.add_argument("--out", default="/content/drive/MyDrive/92nd-minute-gpu/motion")
    p.add_argument("--root", default="/content/motion")
    p.add_argument("--clips", nargs="*", default=[])
    p.add_argument("--set", nargs="*", default=[], metavar="NAME=VALUE", help="change any setting, for example minutes_free=90")
    a = p.parse_args()
    if set(a.stage) - set(stages):
        p.error(f"stages are: {', '.join(stages)}")
    name, gb = card()
    big = gb >= 39
    cfg = dict(smoke=a.smoke, out=a.out + ("/smoke" if a.smoke else ""), clips=a.clips, models=f"{a.root}/models", cmu=f"{a.root}/cmu", seed=92,
               workers=max(2, min(16, (os.cpu_count() or 2) - 1)), big_card=big, batch=0, takes=0, steps=60, kept=48,
               minutes_free=45, minutes_text=45, shortlist=12, export_takes=3,
               physics_batch=32 if big else 16 if gb > 20 else 8, physics_samples=512 if big else 384 if gb > 20 else 256, physics_rounds=2, physics_ahead=4, physics_help=2.0)
    if a.smoke:
        cfg.update(takes=24, steps=20, batch=64, kept=12, shortlist=3, export_takes=2, physics_batch=4, physics_samples=96, physics_rounds=1)
    for s in a.set:
        k, v = s.split("=", 1)
        if k not in cfg:
            p.error(f"no setting named {k}; there are: {', '.join(cfg)}")
        cfg[k] = json.loads(v) if v[:1] in "0123456789[tf-" else v
    if a.out.startswith("/content/drive") and not os.path.ismount("/content/drive"):
        p.error("Google Drive is not mounted, so nothing would survive a disconnect. Mount it, or name another folder with --out.")
    os.makedirs(cfg["out"], exist_ok=True)
    # Kept off Drive; it is written again on every run.
    settings = os.path.join(a.root if os.path.isdir(a.root) else cfg["out"], "settings.json")
    with open(settings, "w") as f:
        json.dump(cfg, f, indent=1)
    env = {**os.environ, "MOTION_SETTINGS": settings, "MUJOCO_GL": os.environ.get("MUJOCO_GL", "egl" if sys.platform == "linux" else ""),
           "PYTHONUNBUFFERED": "1", "TOKENIZERS_PARALLELISM": "false", "OMP_NUM_THREADS": "2", "OPENBLAS_NUM_THREADS": "1"}
    if not env["MUJOCO_GL"]:
        env.pop("MUJOCO_GL")
    token = env.pop("HF_TOKEN", None)
    print(f"{name} {gb:.0f} GB, {os.cpu_count()} cores. Output: {cfg['out']}", flush=True)
    times, broken = {}, []
    for s in a.stage or no_token:
        print(f"\n== {s}", flush=True)
        t = time.time()
        own = {**env, "HF_TOKEN": token} if s == "text-encode" and token else env
        code = subprocess.run([sys.executable, os.path.join(here, stages[s][0]), *stages[s][1:]], env=own, cwd=here).returncode
        times[s] = round(time.time() - t)
        print(f"-- {s}: {times[s]} s" + (f", stopped with error {code}" if code else ""), flush=True)
        if code:
            broken.append(s)
            # The others have their own sources of takes; choosing and exporting go on with what exists.
            if s not in ("capture", "free", "text-encode", "text", "physics"):
                break
    with open(os.path.join(cfg["out"], "times.jsonl"), "a") as f:
        f.write(json.dumps(dict(gpu=name, smoke=a.smoke, seconds=times)) + "\n")
    print("\nDone:", ", ".join(f"{k} {v} s" for k, v in times.items()))
    if broken:
        sys.exit(f"These stages stopped with an error, see above: {', '.join(broken)}")


if __name__ == "__main__":
    main()
