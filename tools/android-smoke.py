"""Exercise the signed release variant on the disposable GitHub emulator."""
from pathlib import Path
import os
import re
import struct
import subprocess
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor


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
    return struct.unpack(">II", png[16:24])


def installed_version():
    info = shell("dumpsys", "package", package)
    version = re.search(r"\bversionCode=(\d+)\b", info)
    if not version:
        raise RuntimeError("No installed version for " + package)
    return int(version.group(1))


def install_game():
    upgrade = os.environ.get("M92_UPGRADE") == "true"
    apk = "92nd-Minute-universal-test.apk"
    with (out / "installation.txt").open("w", encoding="utf-8") as log:
        def record(message):
            print(message, flush=True)
            print(message, file=log, flush=True)

        regular_update = os.environ.get("M92_PUBLIC_UPGRADE") == "1"
        record(("Upgrade" if upgrade or regular_update else "Clean install") + " of " + package)
        if regular_update:
            if upgrade or package != "app.minute92.game":
                raise RuntimeError("Unexpected upgrade path")
            record(adb("install", "preview/regular.apk", timeout=120).decode().strip())
            previous = installed_version()
            if previous != 1006000:
                raise RuntimeError(f"Expected 1.6.0, found {previous}")
            record(f"Installed public versionCode={previous}")
        if upgrade:
            record(adb("install", "preview/" + apk, timeout=120).decode().strip())
            previous = installed_version()
            record(f"Installed preview versionCode={previous}")
            if previous != 1006031:
                raise RuntimeError("The installed preview must be version 1006031")
            record(adb("install", "-r", "intermediate/" + apk, timeout=120).decode().strip())
            intermediate = installed_version()
            if intermediate != 1006150:
                raise RuntimeError("The intervening build must be version 1006150")
            record(f"Android accepted an in-place update from {previous} to {intermediate}.")
            # Use a non-default value on a disposable AVD. This verifies
            # the saved preference survives replacing the WebView assets.
            launch()
            find("play match")
            tap("settings")
            find("music volume")
            old_volume = music_level()
            set_music_level(.25)
            volume = music_level()
            if volume == old_volume or not 15 <= volume <= 35:
                raise RuntimeError(f"Music volume was {old_volume}%, read {volume}% on relaunch")
            screenshot("00-saved")
            record(f"Saved music volume changed from {old_volume}% to {volume}%.")
            shell("input", "keyevent", "BACK")
            find("play match")
            shell("input", "keyevent", "HOME")
            time.sleep(3)
        # Keep app data and let Android verify signing compatibility.
        record(adb("install", "-r", "artifacts/" + apk, timeout=120).decode().strip())
        current = installed_version()
        record(f"Installed candidate versionCode={current}")
        if regular_update:
            if current <= previous:
                raise RuntimeError("The Android upgrade did not advance the version")
            record(f"Android accepted an in-place update from {previous} to {current}.")
        if upgrade:
            if current <= intermediate:
                raise RuntimeError("The replacement APK did not increase versionCode")
            record(f"Android accepted an in-place update from {intermediate} to {current}.")
            launch()
            find("play match")
            tap("settings")
            find("music volume")
            screenshot("00-restored")
            restored = music_level()
            if restored != volume:
                raise RuntimeError(f"Music level changed across upgrade, expected {volume}%, got {restored}%")
            record(f"Restored the saved music volume of {volume}% across the update.")
            set_music_level(.55)
            if music_level() != old_volume:
                raise RuntimeError("Could not restore default music volume on the emulator")
            shell("input", "keyevent", "BACK")
            find("play match")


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


def music_slider(root):
    # Chrome previously exposed just "Music volume". With aria-valuetext
    # Android also prepends the current percentage to the slider label.
    for node in root.iter("node"):
        if node.get("class") == "android.widget.SeekBar":
            for attr in ("text", "content-desc"):
                if re.fullmatch(r"(?:\d{1,3}%\s*,?\s*)?Music volume(?:\s+\d{1,3}%?)?", node.get(attr, "").strip(), re.I):
                    return node
    raise RuntimeError("No Music volume slider")


def music_level():
    root = ET.fromstring((out / "last-screen.xml").read_bytes())
    bar = music_slider(root)
    for attr in ("text", "content-desc"):
        result = re.search(r"(\d{1,3})%", bar.get(attr, ""))
        if result:
            return int(result.group(1))
    # The previous APK only put the number on the parent settings group.
    for node in root.iter("node"):
        for attr in ("text", "content-desc"):
            result = re.search(r"Music volume\s+(\d{1,3})", node.get(attr, ""), re.I)
            if result:
                return int(result.group(1))
    raise RuntimeError("No value in the WebView accessibility tree for Music volume")


def set_music_level(fraction):
    root = ET.fromstring((out / "last-screen.xml").read_bytes())
    node = music_slider(root)
    x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", node.get("bounds")))
    # The thumb stays inside the track. At the test AVD's 240 dpi
    # its midpoint stops 12 pixels short of either end.
    x = round(x1 + 12 + fraction * (x2 - x1 - 24))
    shell("input", "tap", str(x), str((y1 + y2) // 2))
    time.sleep(1)
    # The old WebView caches the combined accessibility description
    # while the thumb moves. Read the actual persisted value on a
    # fresh launch, also testing that it survives a process restart.
    shell("input", "keyevent", "BACK")
    find("play match")
    shell("input", "keyevent", "HOME")
    time.sleep(2)
    shell("am", "force-stop", package)
    launch()
    find("play match")
    tap("settings")
    find("music volume")


def check_actions(name):
    # Possession can change while the emulator renders. Accept either
    # set of live buttons, including their aerial and restart labels.
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        find("pause match", max(1, deadline - time.monotonic()))
        xml = (out / "last-screen.xml").read_bytes()
        buttons = {
            node.get(attr, "").strip().lower()
            for node in ET.fromstring(xml).iter("node")
            if node.get("clickable") == "true" and node.get("enabled") != "false"
            for attr in ("text", "content-desc")
        }
        primary = buttons & {"pass", "switch", "head pass", "throw"}
        secondary = buttons & {"shoot", "tackle", "header", "cross", "long"}
        if primary and secondary:
            print("Live controls", sorted(primary | secondary), flush=True)
            (out / (name + ".xml")).write_bytes(xml)
            return screenshot(name)
        time.sleep(1)
    raise RuntimeError("The live match action buttons did not return")


def sprint_gesture(width, height):
    # One finger provides both direction and sprint. Drag from the
    # floating stick zone past the rim and capture the ring before lift.
    # This exercises the touch UI. Match physics is checked separately.
    x, y, end = str(round(width * .14)), str(round(height * .75)), str(round(width * .43))
    with ThreadPoolExecutor(max_workers=1) as worker:
        swipe = worker.submit(shell, "input", "touchscreen", "swipe", x, y, end, y, "4500")
        time.sleep(3)
        screenshot("02-sprint-input")
        swipe.result()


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
    install_game()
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
    sprint_gesture(*check_actions("02-after-pass"))
    check_actions("02-after-run")
    shell("input", "keyevent", "HOME")
    time.sleep(3)
    launch()
    find("resume")
    screenshot("03-paused")
    # Keep the real pause menu in the test evidence even after resuming.
    (out / "03-pause-menu.xml").write_bytes((out / "last-screen.xml").read_bytes())
    tap("settings")
    find("sound")
    screenshot("03-sound")
    (out / "03-sound.xml").write_bytes((out / "last-screen.xml").read_bytes())
    # Leave every volume, mute and commentary preference untouched.
    tap("back")
    tap("resume")
    find("pause match")
    screenshot("04-resumed")
    print("Android launch, kickoff, Back, live controls, Sound menu and background recovery passed.")
except Exception:
    screenshot("failure")
    raise
finally:
    (out / "android.log").write_bytes(adb("logcat", "-d", "-t", "1800", check=False))
