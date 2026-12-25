"""Exercise the signed release variant on the disposable GitHub emulator."""
from pathlib import Path
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET


if os.getenv("GITHUB_ACTIONS") != "true":
    raise SystemExit("Run the Android workflow on GitHub Actions.")

package = "app.minute92.firsttouch" if os.environ.get("M92_FIRST_TOUCH") == "1" else "app.minute92.game"
out = Path("evidence")
out.mkdir(exist_ok=True)


def adb(*args, timeout=30, check=True):
    return subprocess.run(
        ["adb", "-e", *args], capture_output=True, timeout=timeout, check=check
    ).stdout


def shell(*args):
    return adb("shell", *args).decode("utf-8", errors="replace").strip()


def screenshot(name):
    png = adb("exec-out", "screencap", "-p")
    if not png.startswith(b"\x89PNG"):
        raise RuntimeError("Android screenshot failed")
    (out / (name + ".png")).write_bytes(png)


def find(label, seconds=90):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        # Query accessibility nodes in the real WebView. Animation and the
        # first WebGL shader compile may delay the first available UI tree.
        try:
            dump = shell("uiautomator", "dump", "/sdcard/screen.xml")
            if "dumped" not in dump.lower():
                time.sleep(1)
                continue
            xml = adb("exec-out", "cat", "/sdcard/screen.xml")
            (out / "last-screen.xml").write_bytes(xml)
            nodes = list(ET.fromstring(xml).iter("node"))
            # Android shows a tutorial above the first immersive activity.
            # Only dismiss that tutorial, never a permission or system alert.
            if any(n.get("text") == "Viewing full screen" for n in nodes):
                button = next((n for n in nodes if n.get("text") == "Got it"), None)
                if button is not None:
                    x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", button.get("bounds")))
                    shell("input", "tap", str((x1+x2)//2), str((y1+y2)//2))
                    time.sleep(1)
                    continue
            # The emulator's own launcher can stall on a slow runner and cover the game.
            # Only that one is told to wait. If the game stops responding, this test fails.
            if any(n.get("text") == "Quickstep isn't responding" for n in nodes):
                button = next((n for n in nodes if n.get("text") == "Wait"), None)
                if button is not None:
                    x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", button.get("bounds")))
                    shell("input", "tap", str((x1+x2)//2), str((y1+y2)//2))
                    time.sleep(1)
                    continue
            for node in nodes:
                labels = [node.get(attr, "").strip().lower() for attr in ("text", "content-desc")]
                if not any(value == label or value.startswith(label + " ") for value in labels):
                    continue
                x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", node.get("bounds", "")))
                if x2 > x1 and y2 > y1:
                    print("Found", label, flush=True)
                    return str((x1 + x2) // 2), str((y1 + y2) // 2)
        except (ET.ParseError, subprocess.TimeoutExpired, subprocess.CalledProcessError):
            pass
        time.sleep(1)
    raise RuntimeError("Missing Android control " + label)


def launch():
    print(shell("am", "start", "-W", "-n", package + "/.MainActivity"), flush=True)


def tap(label):
    shell("input", "tap", *find(label))


adb("wait-for-device", timeout=180)
try:
    end = time.monotonic() + 210
    while shell("getprop", "sys.boot_completed") != "1":
        if time.monotonic() > end:
            raise RuntimeError("Emulator failed to boot")
        time.sleep(2)
    shell("input", "keyevent", "82")
    shell("wm", "size", "720x1280")
    shell("wm", "density", "240")
    for setting in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
        shell("settings", "put", "global", setting, "0")
    print(adb("install", "-r", "artifacts/92nd-Minute-universal-test.apk", timeout=120).decode())
    launch()
    find("play match")
    screenshot("01-home")
    tap("play match")
    find("formation")
    screenshot("01-teams")
    shell("input", "keyevent", "BACK")
    find("play match")
    screenshot("01-return")
    tap("play match")
    tap("formation")
    find("kick off")
    screenshot("01-lineup")
    tap("kick off")
    find("pass", 150)
    screenshot("02-match")
    tap("pass")
    # Give WebView time to display the ball in flight and the receiving
    # team before asking Android to send this activity to the background.
    time.sleep(4)
    find("pause match")
    screenshot("02-after-pass")
    shell("input", "keyevent", "HOME")
    time.sleep(3)
    launch()
    find("resume")
    screenshot("03-paused")
    # Keep the real pause menu in the test evidence even after resuming.
    (out / "03-pause-menu.xml").write_bytes((out / "last-screen.xml").read_bytes())
    tap("resume")
    find("pause match")
    screenshot("04-resumed")
    print("Android launch, kickoff, Back and background recovery passed.")
except Exception:
    screenshot("failure")
    raise
finally:
    (out / "android.log").write_bytes(adb("logcat", "-d", "-t", "1800", check=False))
