# Agent Hub

A local web UI for running many [Claude Code](https://docs.claude.com/en/docs/claude-code) sessions across many projects from one screen.

Type a prompt once and Agent Hub picks the right project. You can watch every session live, branch a conversation into forks and see them as a mind map, and jump back to anything you worked on in the last few minutes.

No build step, no dependencies, no `package.json`. A handful of files and Node 22.

![Home](docs/home.png)

## Highlights

### Fork mind map
Fork any session at any prompt to try another approach without losing the original. The project view draws every fork tree as a mind map: roots on the left, branches to the right, with the last answer, age, model and fork count on each card. Click a card to open that branch.

![Fork mind map](docs/fork-map.png)

### Input history
A side panel lists every prompt you sent in the session, numbered in order. Click one to jump to that point in a long thread, or put it back in the input box to resend or edit it. Next to it, the **Files** panel lists every file Claude created, edited or mentioned. Click a file to preview it (TSV shows as a table) or reveal it in Finder.

![Session with input history and files](docs/session.png)

### Dashboard of everything running
The dashboard shows every Claude Code session touched in the last 60 minutes, including ones started outside the hub (terminal, IDE), grouped by project. It shows live status, the last answer and the running cost, and refreshes every 10 seconds.

![Dashboard](docs/dashboard.png)

### Construction site view
**Dashboard → Công trường** shows the same sessions as a little 3D construction site. Each project is a building lot fronting a main road, framed in its own pastel color with a candy-striped gate (smiley lamp tops and a string of bunting) and a pennant pole, and each session is a chibi worker in their own zone, colored to match the session's avatar. The dot on each name tag shows the state at a glance: blue is running, grey is idle, and a pulsing amber `!` needs your approval.

While a session is running, the worker's job follows the latest tool it used since your last prompt:

| Latest tool | Job | What you see |
|---|---|---|
| `Edit` | **Plastering** | Scooping mortar off a hawk and troweling a brick wall, strip by strip |
| `Write` | **Bricklaying** | Fetching bricks from a pallet, laying them and tapping them level as the wall grows |
| `Bash` | **Mixing mortar** | Working a shovel back and forth in a mortar trough, topping it up with a bucket of water |
| `Bash` with `git commit`, `git push` or `gh pr create` | **Pushing a wheelbarrow** | Shoveling sand into it, wheeling it across the zone, tipping it out and pulling it back |
| `Read`, `Grep`, `Glob` | **Reading blueprints** | Studying a drawing, scratching their head, running a tape measure to a stake |
| anything else, or none yet | **Drilling** | Hanging on to a jackhammer |

A worker keeps a job for at least 20 seconds, and the view refreshes every 10, so it trails the session slightly. The server sends only the job category to the page, never the tool's input.

- **Shoveling, sweeping, checking the plans**: it finished in the last 15 minutes. Each worker picks these chores in a random order for a random 40 seconds to 3 minutes each, so no two workers keep the same rhythm.
- **Waving**: it is waiting for your approval, pacing along the front of the zone.
- **On a break**: after 15 minutes idle a worker walks to the thatched hut in the lot's back yard and sits on the bench, sipping hot tea or swinging their legs, until the session runs again, needs approval, or drops out of the 60-minute window. After 35 minutes idle they doze off, with a few `Z`s floating up. The hut seats four, longest idle first; anyone else takes their break in the corner of their own zone, getting up now and then for a stroll and a stretch. In the hut each name tag shrinks to a status dot over the worker's head; hover the worker to see the name.

To preview every job without waiting for real sessions, open http://localhost:4777/?demo#/dash/site (or pick some, for example `?demo=mortar,plaster`). `?demo=hut` shows the rest hut, with one worker who walks in a few seconds after loading. `?demo=lots` fills the street with six fake projects, and `?demo=lots:9,1,3` sets the number of sessions in each.

#### LED board
A billboard behind the northern lots shows the day at a glance, with chasing lamps while anything is running:

| Number | Meaning |
|---|---|
| **Đang chạy** | Sessions running right now |
| **Chi phí** | Sum of the cost of every session touched since midnight. The CLI records one running total per session, so a session started on an earlier day counts in full, and a live one may lag behind |
| **Commit** | Commits since midnight by each repo's `git config user.email`, on local branches of your hub projects and of the folders today's sessions ran in. Worktrees of one repo are counted once |

![LED board on the construction site](docs/site-board/overview.jpg)

#### The town
A compact strip of land holds the building lots, the roads and the LED board, with a soft edge just past them, and nothing on it is left bare. The leftover ground is quiet countryside, kept muted so the building lots stay the focus: mostly groves, shrubs, vegetable farms, ponds and flower beds, with the odd house, shop, café, playground, water tower or low apartment block on the north side only, so nothing stands between you and the workers. Only a few of their windows light up at night. Zones nobody occupies inside a building lot hold stored material: concrete pipes, sand and gravel heaps, timber, bricks, barrels and crates, or a site cabin. Each plot keeps the same content across reloads, and when a lot grows deeper the side roads and the land on that side grow with it.

![The town around the building lots](docs/site-town/night.jpg)

#### Greenery
Round-crowned trees, pines, flame trees and coconut palms grow around the site: small ones along both pavements of the main road, two in the back corners of each building lot beside a hedge of flowering shrubs, and a little park with a bench on every vacant lot. Each spot keeps the same plant across reloads. The crowns sway gently, bend harder as the wind picks up and darken in the rain.

![Trees along the street and parks on vacant lots](docs/site-trees/day.jpg)

#### Animals
Every vacant lot has a dog and a cat, each with a kennel, and every building lot has one of the two roaming between the work zones and the back yard. They wander, sit looking around and doze off with floating `Z`s, cats more often than dogs. When it rains they run for cover: into the kennel, or under the rest hut's roof. The empty site keeps a single cat. Butterflies flutter over the parks and hedges and two flocks of birds cross the sky; both stay away at night and in the rain.

![Dogs, cats, butterflies and birds on the site](docs/site-critters/day.jpg)

#### Weather
The sky changes every five minutes. The kind is derived from the clock, so reloading or opening a second tab shows the same weather.

| Weather | Chance | What you see |
|---|---|---|
| ☀️ Clear (`clear`) | 55% | The plain day or night scene |
| ☁️ Overcast (`overcast`) | 15% | A grey sky and weak sun |
| 🌦️ Drizzle (`drizzle`) | 10% | Thin, sparse rain |
| 🌧️ Rain (`rain`) | 9% | Steady rain, splashes, the ground darkens and puddles form |
| ⛈️ Downpour (`heavy`) | 6% | Dense slanting rain under a dark sky; lamps and headlights come on |
| 🌩️ Thunderstorm (`thunder`) | 4% | Downpour with lightning |
| 🌀 Storm (`storm`) | 1% | Near-sideways rain, lightning, flying leaves, swinging signs and workers leaning into the wind |

Work carries on in any weather: each worker keeps the same job and puts on a raincoat, and only those sitting in the rest hut, under its roof, take it off. In heavy weather they drip, dust turns to mud and traffic slows down. Rain stops gradually and the ground takes a couple of minutes to dry. Lightning flashes are several seconds apart, and are switched off when your system asks for reduced motion. There is no sound.

![Workers in raincoats during a downpour](docs/site-weather/raincoats.jpg)

The **Trời** menu next to the day/night button pins one kind of weather, or goes back to automatic. For a preview, add `weather=` to the URL, for example http://localhost:4777/?demo&weather=storm#/dash/site.

When a session changes state, its worker walks over to the new spot, and a new session walks into its zone. Apart from trips to the rest hut, workers stay in their own zone.

![Idle workers resting in the hut at the back of their lot](docs/site-hut/close.jpg)

#### The street

- **Six lots, three on each side** of the main road, with two four-way junctions. Every road, and the land around it, fades out into the void at its ends. Unused lots are vacant land, and a seventh project adds another column at the far end.
- **Lots grow backwards.** A lot is always three workers wide. More sessions add rows behind, so the road and the neighbouring lots never move. A project keeps its lot and a session keeps its zone, remembered in the browser.
- **Traffic.** Cars drive in from the void on the right-hand side, go straight or turn at the junctions, obey the traffic lights, keep their distance and drive back out.
- **Deliveries.** While a lot has a running session, a concrete mixer truck now and then turns in through its gate, spins its drum, then backs out when the lane is clear.

![Junction with traffic lights](docs/site-road/crossroad.jpg)

![A mixer truck turning into a lot](docs/site-road/truck-enter.jpg)

Each lot has a rest hut and its own half-built house (each project gets a random style and keeps it), with scaffolding, a mini crane, a cement mixer, a wheelbarrow, bricks and a crowbar. The crane and mixer only move while a session in that project is running.

Hover a worker to see the session's title, last answer, model and cost. Click a worker to open a popup with the session's conversation and a chat box to message it right there. The chat box has the same attach (image, file, folder) and model · effort · mode controls as the main composer; **Mở chi tiết** jumps to the full session view. This works for workers whose session belongs to a project you added to the hub. Each project lot also has a **Giao việc** board by its front fence: click it to open the same popup empty, type a task, and the hub starts a new session in that project, so a new worker walks onto the lot. Drag to rotate, scroll to zoom, double-click to reset the camera, and toggle day or night in the header. Rendering uses a vendored copy of [three.js](https://threejs.org) r160, served from `vendor/`. The page only loads it when you open this view, and stops drawing when you leave.

![Construction site](docs/site.png)

A 30-second vertical (9:16) tour of the workers, session states, traffic and weather, in Vietnamese: [cong-truong-30s.mp4](docs/site-video/cong-truong-30s.mp4).

![Frames from the tour video](docs/site-video/preview.jpg)

![Every job at night](docs/site-actions/all-jobs.jpg)

### And more
- **Recent sessions in the sidebar**: everything active in the last 30 minutes, one click away.
- **Auto routing**: a cheap Haiku call reads your prompt plus each project's README and picks the project(s) to run it in. You can tick projects to override the choice. Anything that isn't about a codebase goes to a general workspace.
- **Multi-project runs**: one prompt can fan out to several projects at once.
- **Task mode**: for multi-step work, Claude first writes a numbered plan, then each step runs as its own session you can tick off, and a close-out run happens once every step is done. Each step is tagged `[dễ]` (easy) or `[khó]` (hard). Easy steps run on Sonnet, while planning, hard steps and the close-out stay on Opus. A model you pick in the composer bar still overrides this.
- **Permission prompts in the UI**: tool approvals are forwarded to the browser (Allow / Deny) through a tiny MCP server (`perm-mcp.mjs`). The tab title and favicon show how many approvals are waiting.
- **Queue while running**: send follow-ups while Claude is busy; they run in order.
- **Run code blocks**: every shell block in an answer gets a *Run* button. `!cmd` in the composer runs a shell command in the project.
- **Prompt templates and slash menu**: `/review`, `/security`, `/tests`, … plus your installed skills.
- **`/btw <question>`**: ask a side question as a fork, so the main thread stays clean.
- **Context breakdown**: shows the CLI's own `/context` for any session.
- **Pin and rename sessions**; titles are generated automatically from the first prompt.
- **Image attachments**: paste, drag and drop, or pick files (downscaled before sending).
- **Folder attachments**: the folder button opens a folder browser (click to enter, `..` to go up, or type a path); Claude gets read access via `--add-dir` and the path in the prompt, nothing is copied.
- **Git aware**: the current branch is shown next to every project.
- **Survives reloads**: jobs run on the server, so closing the tab only detaches the stream.

## Requirements

- Node.js 22+
- [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) (`claude`) on your `PATH`, already logged in

## Run

```bash
git clone https://github.com/danhhuynh/agent-hub.git
cd agent-hub
node server.mjs
```

Open http://localhost:4777 and add a project with **＋**.

| Env | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4777` | HTTP port |
| `ROOT` | `~/Desktop` | Folder whose subfolders are suggested when adding a project |
| `PERM` | `acceptEdits` | Claude permission mode. Edits are auto-allowed and everything else asks in the UI. `bypassPermissions` skips asking. |

## How it works

| File | Role |
| --- | --- |
| `server.mjs` | Node stdlib HTTP server: project list, spawns `claude -p --output-format stream-json`, streams events to the browser as NDJSON, reads session history from `~/.claude/projects/*.jsonl` |
| `index.html` | The whole UI: one file, vanilla JS, no framework, no bundler |
| `site.js` | The construction site view: a native ES module, lazy-loaded by `index.html` |
| `site-board.js` | The LED billboard with today's numbers |
| `site-rig.js` | The tower crane and scaffolding in that view |
| `site-garden.js` | Trees, shrubs, benches and how they sway in the wind |
| `site-town.js` | Houses, shops, farms and the other scenery filling the empty land and the free zones |
| `site-critters.js` | Dogs, cats, kennels, butterflies and birds |
| `site-road.js` | The street in that view: road, junctions, traffic lights and vehicles |
| `site-street.js` | Street logic with no rendering: lot layout, light timing and traffic simulation |
| `site-actions.js` | What the workers do: one animation per job |
| `site-weather.js` | Weather logic with no rendering: kinds, odds, the five-minute schedule and how wet the ground is |
| `site-rain.js` | Rain, splashes, puddles, flying leaves and lightning |
| `aws.js` | The AWS view of a project (**AWS** button in the project header): one tab per environment, a banner with the snapshot's age, and a form to add or edit an environment (name and git branch; profile, account and regions are filled in by Claude when it syncs) |
| `aws-map.js` | The infrastructure diagram on that view, on a 2D canvas: edge services on top, then each VPC split into availability zones with load balancers, compute and databases in tiers, then regional services outside the VPC; links follow `edges`; above the diagram each incoming request (`routes`: one per domain/path, such as `api.…`, `admin.…`) is its own button; the selected one is drawn alone from a **Request vào** node through numbered hops to its final targets (ĐÍCH), with animated requests and the hops listed in order with their rules; resources the request does not pass through are hidden and the diagram is laid out again around the hops, while **Toàn bộ hạ tầng** shows everything; drag to pan, scroll to zoom, click a resource for its details. `?demo=aws` fills the view with fake data |
| `vendor/three.module.js` | three.js r160 (MIT), vendored so there is still nothing to install |
| `perm-mcp.mjs` | Stdio MCP server used as `--permission-prompt-tool`. Forwards approval requests to the UI and blocks until you answer. |

Agent Hub keeps its local state in gitignored files next to the server: `projects.json`, `titles.json`, `forks.json`, `templates.json`, `tasks.json`, `uploads/`, `workspace/`, `aws-infra/`.

`aws-infra/<project>.json` is a local snapshot of a project's AWS infrastructure, split by environment (`staging`, `production`, …). Each environment has its own git branch, account, read-only profile, regions, tag filter, resources, links between them, notes and `lastSync`. It stays on your machine because it describes your own accounts. `GET /aws?path=<project>&env=<name>` lists the environments and returns one of them (by default the one whose branch matches the project's current branch) with `ageDays` and `stale` (no sync yet, or older than `meta.staleAfterDays`, default 7). `POST /aws/env` adds or edits an environment (name and branch) and `DELETE /aws/env` removes one. **Đồng bộ** on an environment opens a Claude session in the project that works out the read-only profile, account and regions itself, lists the environment's resources with read-only calls and ends with an ` ```aws-snapshot ` JSON block; when the run ends the server stores that block as the environment's snapshot and sets `lastSync`. Every sync is a full rescan, so deleted resources disappear; the server compares it with the previous snapshot (resources and request routes added, removed, changed), reports that in the session and on the AWS view, and appends new `notes` to the old ones instead of replacing them.

## Security notes

- The server listens on `127.0.0.1` only and rejects cross-origin POSTs.
- Anything you run here runs **as you** with Claude Code's permissions in that project folder. Keep `PERM=acceptEdits` (the default) unless you trust every prompt.

## Note

The UI text is currently in Vietnamese.

## License

[MIT](LICENSE)
