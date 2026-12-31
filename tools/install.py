#!/usr/bin/env python3
"""Adds Age of Agents to the Herdr app: layout, mods, theme and this layout's shortcuts.

  python3 tools/install.py                  install, or update after a git pull (keeps your edited config.json)
  python3 tools/install.py --reset-config   the same, but takes this copy's config.json again
  python3 tools/install.py --uninstall      remove all of it

HERDR_APP_HOME picks another Herdr folder. Only this layout's own names are touched, and keys.json is
backed up before its "layout:Age-of-Agents" section is added. Your other shortcuts and settings stay."""
import json, os, shutil, sys, time
from pathlib import Path

here = Path(__file__).resolve().parent.parent
home = Path(os.environ.get("HERDR_APP_HOME") or Path.home() / ".config/herdr-app")
option = sys.argv[1] if len(sys.argv) > 1 else ""
if len(sys.argv) > 2 or option not in ("", "--reset-config", "--uninstall"): sys.exit(__doc__)
keys = home / "keys.json"
if not (home / "mods").is_dir() or not keys.is_file(): sys.exit(f"No Herdr app folder at {home}. Start the Herdr app once first.")

mods = sorted(p.name for p in (here / "mods").iterdir() if (p / "mod.json").is_file())
files = ["layouts/Age-of-Agents.json", "layouts/Age-of-Agents.png", "themes/age-of-agents.json"]
section = "layout:Age-of-Agents"
bound = json.loads(keys.read_text(encoding="utf-8"))  # read first: a broken file stops us before anything changes

def save_keys(value):
    if value == bound.get(section): return
    shutil.copy2(keys, home / f"keys.json.before-age-of-agents-{int(time.time())}")
    after = {k: v for k, v in bound.items() if k != section}
    if value: after[section] = value
    new = keys.with_name("keys.json.aoa-new")
    new.write_text(json.dumps(after, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(new, keys)

if option == "--uninstall":
    for mod in mods: shutil.rmtree(home / "mods" / mod, ignore_errors=True)
    for f in files: (home / f).unlink(missing_ok=True)
    save_keys(None)
    print(f"Removed from {home}")
    sys.exit()

# File by file, never emptying a folder: the map may be on screen, and Herdr remembers a picture it once missed.
for mod in mods:
    source, to = here / "mods" / mod, home / "mods" / mod
    wanted = {p.relative_to(source) for p in source.rglob("*") if p.is_file()}
    for f in sorted(wanted, key=lambda f: f.suffix == ".js"):  # pictures first, then the code that uses them
        if f.name == "config.json" and (to / f).is_file() and option != "--reset-config": continue
        (to / f).parent.mkdir(parents=True, exist_ok=True)
        new = to / f"{f}.aoa-new"
        shutil.copy2(source / f, new)
        os.replace(new, to / f)
    for old in [p for p in to.rglob("*") if p.is_file()]:
        if old.relative_to(to) not in wanted and old.name not in ("gpui-kit.d.ts", "jsconfig.json"): old.unlink()
for f in files:
    (home / f).parent.mkdir(exist_ok=True)
    shutil.copy2(here / f, home / f)
# Shortcuts you changed in this layout stay; missing ones are added.
save_keys({**json.loads((here / "keys.json").read_text(encoding="utf-8"))[section], **bound.get(section, {})})
print(f"Installed to {home}\nShow it with: herdr-app do layout.switch --name Age-of-Agents")
