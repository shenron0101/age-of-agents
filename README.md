# Age of Agents

A layout for the [Herdr](https://herdr.dev) desktop app: your spaces are settlements on a living, dark medieval map, and your
coding agents are the creatures that live there.

![A dragon crossing the winter realm](preview.png)

[Watch the realm move](docs/realm.mp4) (44 seconds) · [The whole window at night](docs/window.jpg)

- **Settlements are spaces.** Click one to open it. Commits grow it: camp, hamlet, village, walled town, castle city.
  A crane and gathering storm clouds mean uncommitted changes. The map holds 10; a signpost leads to the rest.
- **Creatures are agents.** Claude is a red dragon, Pi a polar bear, Codex a blue tiger, anything else a fox. They work at an
  anvil, sleep when idle, and rear up when they need you or have finished.
- **Townsfolk** live their own lives: they work, chat, tell stories, and by night drink, dance and sing.
- **Big moments.** An agent that finishes at least ten seconds of work celebrates: the dragon circles its settlement and breathes
  fire, the bear roars, the tiger leaps round the walls, the fox runs to the tavern with the news. A commit lights fireworks, a
  push sends a ship downriver, a beacon burns while an agent needs you, and a settlement that grows is raised before your eyes.
- **Day, night, seasons and weather.** The light follows your clock, snow lies from December to February, and rain, snowfall,
  mist and lightning come and go.
- **Cinematic tour.** In the full window, left alone for two minutes, the camera wanders from town to town.
- **A full window around it:** search over spaces, worktrees and agents, tabs, and panels for files, changes and a Git graph.
- **A System panel in neon.** The speedometer icon shows this computer's CPU and every core, memory with its three largest
  processes, swap, and NVIDIA GPU use and memory. Its **⚙** sets each part to Auto, On or Off; Auto leaves out what your computer
  cannot read (CPU and memory need Linux). It only reads, and only while it is on screen.

It is built on [Workspace](https://github.com/tahadx/workspace) by Taha Sadough. Everything around the map is a modified copy
of that layout; [NOTICE.md](NOTICE.md) says what changed.

## Install

Ask your agent: *Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/shenron0101/age-of-agents*

Or yourself, with Git and Python 3:

```sh
git clone --depth 1 https://github.com/shenron0101/age-of-agents
cd age-of-agents
python3 tools/install.py
herdr-app do layout.switch --name Age-of-Agents
```

The download is about 310 MB, the installed layout about 90 MB. The layout, its mods, its theme and its shortcuts come together. Your
other layouts, settings and shortcuts stay as they are; `keys.json` is backed up before this layout's section is added.
It looks best with the JetBrains Mono font installed.

- **Update:** `git pull`, then `python3 tools/install.py` again. Your edited `config.json` and changed shortcuts are kept.
- **Uninstall:** switch to another layout, then `python3 tools/install.py --uninstall`.

Tested with herdr-app 0.1.21 on Ubuntu 24.04. Not tested on macOS or Windows.

## Using it

Drag the map to move, scroll to zoom. Its buttons: settings, day/night, closer, further, home, whole realm, full window.
The layers button at the top of the sidebar switches between the map and a plain list of spaces and agents; so does `Ctrl+Shift+A`.

| Shortcut | |
| --- | --- |
| `Ctrl+Shift+S` | search spaces, worktrees and agents |
| `Ctrl+Shift+A` | map or spaces list (while the sidebar shows) |
| `Ctrl+Shift+1` `2` `3` `4` | files, changes, Git graph, System |
| `Ctrl+Shift+N` / `Ctrl+Shift+D` | new space / new worktree |
| `Ctrl+Shift+O` / `E` / `X` | split right / split down / close pane |
| `Ctrl+Shift+B` | sidebar |
| `Ctrl+Shift+P` / `Ctrl+,` | command palette / Herdr's settings |
| `Ctrl+Shift+/` | every shortcut |

They apply only while this layout is shown, and live in `keys.json` under `layout:Age-of-Agents`.

See it now: `herdr-app do age-of-agents.NAME`, where NAME is `feat`, `fireworks`, `ship`, `grow`, `season`, `light`, `tour` or
`expand`. Several are in the command palette too.

**⚙ on the map** has what counts as growth and how many commits each stage needs, rivers, birds, people, sizes, seasons, weather,
big moments, day hours and motion. `mods/age-of-agents/config.json` holds the defaults and
which creature each agent is. How solid the background is, is in Herdr's Settings > Look.

**Lighter on the computer:** ⚙ > Power > Low power, or "low power on or off" in the command palette, turns the map into a still
painting: creatures still change pose and settlements still grow, but nothing moves by itself. Your other choices come back when
you turn it off. The map also rests while you are in another app, unless you switch that off there.

## What it reads and runs

- `git`, to count commits and show files, changes and history. It never fetches. "Stage all & commit" and the worktree menus
  write to Git, only when you use them.
- `hc read`: the last line each agent wrote, shown above its creature when you zoom in. It stays on your computer.
- The System panel, while it is open: `/proc`, `ps` and `nvidia-smi`. It shows program names and memory use, and stores nothing.
- The network only if you turn on Jokes in ⚙: crypto jokes that read public prices from CoinGecko and alternative.me.
- The list view reads session titles from OpenCode's local database, and the add-machine dialog reads `~/.ssh/config`.
- On Omarchy only, Workspace's code follows the desktop's font by writing `font` and `ui_font` in Herdr's `settings.json`.

## Working on it

- `node tools/test.mjs` and `node tools/test-jokes.mjs`.
- `python3 tools/art.py [name ...]` builds `art/v2` from `art-src/` (needs ffmpeg, NumPy, SciPy and Pillow).
- [RECIPE.md](RECIPE.md) describes the whole thing for an agent that wants to rebuild or change it.

## Credits and license

MIT, see [LICENSE](LICENSE); parts by others are listed in [NOTICE.md](NOTICE.md). The art was made with AI image and video
generation (Higgsfield), then cut, lit and graded with the scripts in `tools/`. Not affiliated with any game publisher.
