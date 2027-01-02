# Age of Agents

A dark medieval map fills the sidebar of a black, slightly see-through Herdr window. Every space is a settlement that grows with
its Git history, every coding agent is a creature living in it, and townsfolk wander about under the light of the real time of
day. Around it is a full keyboard-driven window: tabs on top, terminals in the middle, files, changes and a Git graph on the right.

![Age of Agents](preview.png)

## What you see

- **Sidebar, 300 px** (300 to 900). Top row, 46 px: a search field, a button that switches map and list, a button that hides the
  sidebar. Then the map, or a plain list of spaces with their agents. Footer, 32 px: the machine, shortcuts, settings.
- **The map.** Painted land with rivers, bridges and roads, ringed by cloud, in the panel's shape. Up to 10 settlements stand in
  clearings; a signpost leads to further spaces. Each has a name tag with a status dot. Taverns and lamp posts line the roads.
  Buttons at the bottom right: settings, day/night, closer, further, home, whole realm, full window.
- **Command bar, 46 px:** the space, its tabs, and buttons for the right panel.
- **Terminals** in the middle, 4 px apart; hovering a pane's top right corner shows split, zoom and close.
- **Right panel, 440 px, hidden at first:** Files, Changes or Git graph.
- Colors: background `#050608`, text `#f2f4f8`, selection `#2b66a8`, cursor `#7ab7ff`. Type: JetBrains Mono, 14 px.

## How it behaves

- **Growth:** camp, hamlet, village, walled town, castle city. On the default branch the whole history counts (0, 10, 50, 100, 200
  commits), on another branch its own commits (0, 1, 4, 7, 10). Uncommitted changes put up a crane and storm clouds.
- **Agents:** Claude is a red dragon, Pi a polar bear, Codex a blue tiger, others a fox. Working: hammering at an anvil. Idle:
  asleep. Blocked: reared up with a red `!`. Done: reared up until you look.
- **Clicks:** a settlement opens its space; close up, a creature opens its terminal. The number at the campfire or town hall is
  its plain terminals; click it for the list. Drag moves the map, scrolling zooms.
- **Life:** people work, meet, chat, tell stories and play tag, and step around each other. By night they drink, dance and sing.
  Rivers carry foam, birds cross, lamps glow. Snow lies from December to February; rain, snowfall, mist and lightning pass.
- **Big moments:** an agent that finishes at least ten seconds of work celebrates (dragon flight, bear roar, tiger leaps, fox
  run); a commit lights fireworks, a push sends a ship, a blocked agent lights a beacon, a new stage is raised on screen. In the
  full window, two idle minutes start a camera tour.
- **Low power** makes the map a still painting; by default it also rests while Herdr is not the active window.
- **Shortcuts** are in `keys.json`, for this layout only.

## Built from

- `layouts/Age-of-Agents.json`: a row of `sidebar` (column: `aoa-sidebar-top`; the stack `sidebar-body` with `world` and `agents`;
  `aoa-footer`) and `work` (column: `aoa-command-bar`; a row of the tab block `main`, with `aoa-ws-pane` as hover header, and the
  column `panel` with the stack `panel-body`: `aoa-ws-files`, `aoa-ws-changes`, `aoa-ws-graph`, `aoa-system`). Theme `themes/age-of-agents.json`.
- `mods/age-of-agents`: the map. `main.js` draws; `world.js` places settlements; `roads.js` and `towns.js` hold the traced roads,
  rivers, paths and buildings; `growth.js` reads Git; `social.js` and `talk.js` run town life; `wild.js` the roads and rivers;
  `daytime.js` light, season and weather; `clock.js` the map's own clock, which stops while it rests; `show.js` the big moments; `settings.js` and `panel.js` the settings; `jokes.js` the optional jokes; `art/` the pictures.
- `mods/aoa-system`: the System panel. `sys.js` parses the readings, `main.js` draws; `tools/neon.py` renders its pictures.
- The other `mods/aoa-*`: the window, a modified copy of [Workspace](https://github.com/tahadx/workspace) (MIT), see `NOTICE.md`.
- Runs `git`, `hc read` and `hc machine`, for the System panel `cat`, `ps`, `sleep` and `nvidia-smi`, and `python3` for OpenCode session titles. Reads the network only with jokes switched on.
- Art: AI-made paintings and sprite sheets in `art-src/`, cut, lit for day and night and graded by `tools/art.py`.

## Watch out

- Herdr cuts off a redraw somewhere between 40 and 90 ms. `spare()` in `main.js` drops small details before that.
- Herdr has no shaders: relief, firelight and shadows are baked into the pictures, and bloom is a separate picture.
- Herdr loads images only from real files inside its own folder, not links, and remembers a picture it once failed to find. Copy all
  pictures before the code, and never empty the folder while the map is shown.
- Mod names appear in paths, in `keys.json` and in overlay calls. If you rename one, change all three.
- The map has places for 10 settlements.
- Needs `git`. Tested only on Linux.

## Done when

- `herdr-app check` passes for every folder in `mods/`, and `herdr-app status` shows no errors.
- `node tools/test.mjs` and `node tools/test-jokes.mjs` pass.
- A repository with 260 commits on `main` is a castle city, and an empty one a camp.
- An agent that reports `blocked` shows a red `!` over its creature.
- `Ctrl+Shift+3` opens the Git graph, `Ctrl+Shift+4` the System panel, `Ctrl+Shift+S` the search, and `Ctrl+Shift+A` or the layers button swaps map and list.
