# Agent Hub

A local web UI for running many [Claude Code](https://docs.claude.com/en/docs/claude-code) sessions across many projects from one screen.

Type a prompt once and Agent Hub picks the right project. Watch every session live, branch conversations into forks, map each project's AWS infrastructure, monitor its EC2 instances and SNS alerts, and see your sessions as workers on a little 3D construction site.

No build step, no dependencies, no `package.json`: a handful of files and Node 22. The UI text is in Vietnamese.

![Home](docs/home.png)

## Quick start

Needs Node.js 22+ and the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) (`claude`) on your `PATH`, already logged in. The [Monitor](#monitor) page also needs the AWS CLI and a read-only profile.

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

## Features

### Sessions
- **Auto routing**: a cheap Haiku call reads your prompt and each project's README and picks the project(s) to run it in. Tick projects to override; anything not about a codebase goes to a general workspace. One prompt can fan out to several projects.
- **Model picker**: each option shows the version your `claude` CLI resolves it to (asked with `/cost`, no tokens used, cached for 10 minutes). Left on default, a new session uses the project's configured model, and an existing session keeps the model it last ran on.
- **Task mode**: start a message with `/task <description>` (main composer or quick-reply box). Typed inside an existing session, the planning run forks from it, so the plan sees that conversation. For multi-step work Claude first writes a numbered plan, each step runs as its own session you can tick off (click a step to read its full detail; **Mở** opens its session, even while it runs), and a close-out run follows the last step. Steps tagged `[dễ]` run on Sonnet; planning, `[khó]` steps and the close-out stay on Opus. A model picked in the composer overrides this.
- **Work items (Đầu việc)**: a new prompt opens a work item instead of a loose session. All sessions in it share one memory and one progress list: a new session gets an index at the start of its first turn, later turns get only what others changed, and Claude opens the full text of an entry with `work_read` and saves with `work_update`. You can edit both by hand. A memory entry is a note (**Ghi nhớ**, long ones are indexed by title), a template (**Mẫu**, kept word for word and opened when it fits) or always sent in full (**Luôn gắn**). Entries keep their line breaks (up to 8,000 characters); one that is too long is rejected, not cut. The bookmark button on a message saves it word for word as a template. The project page is a grid of work items; click one to see its sessions, progress and memory, and type there to add a session. Forks and linked sessions stay in the same work item. Sessions started before, `/task` runs and AWS syncs are listed under **Session lẻ**, and the briefcase button on a session tile moves it into a work item.
- **Temporary chat (Chat tạm)**: turn on **Chat tạm** in the composer for a quick question you don't want to keep. It skips work items and project routing (nothing ticked or named → general workspace), stays in the sidebar with a countdown, and 30 minutes after its last turn the hub deletes its transcript, attachments and title. If the hub is off at that moment, it deletes them at the next start. Files Claude edited in the project are kept. It cannot be forked, pinned or used with `/task`.
- **Permission prompts in the UI**: tool approvals reach the browser (Allow / Deny) through a tiny MCP server (`perm-mcp.mjs`); the tab title and favicon count the waiting ones.
- **Composer**: queue follow-ups while Claude is busy, `!cmd` runs a shell command in the project, prompt templates and a slash menu (`/review`, `/security`, `/tests`, … plus your skills), `/btw <question>` asks a side question as a fork, attach images (paste, drop or pick; downscaled) or folders (read access via `--add-dir`, nothing copied).
- **Answers**: every shell block gets a *Run* button; the CLI's own `/context` breakdown is one click away.
- **Sessions survive reloads**: jobs run on the server, so closing the tab only detaches the stream. Sessions can be pinned and renamed, titles are generated from the first prompt, the sidebar lists everything active in the last 30 minutes, and each project shows its current git branch.

### Snow & Christmas
From 1 December to 6 January the hub UI gets falling snow that piles up along the bottom edge and drifts with the mouse, twinkling string lights, a Santa hat on the logo, and Santa's reindeer sleigh flying across now and then, plus a soft powdery snow drift on the composer and the session cards, a holly sprig and a snow pile on the send button, and sparkles while you type. Falling snow and the sleigh are drawn faintly behind the glass panels so they never cover the UI. The ❄️ button next to the logo turns it on or off (remembered); `?noel=1` / `?noel=0` forces it. The construction site view stays untouched, and reduced-motion users get light snow with no sleigh.

![Snow and Christmas sleigh](docs/noel.png)

### Fork mind map
Fork any session at any prompt to try another approach without losing the original. The project view draws every fork tree as a mind map, with the last answer, age, model and fork count on each card.

![Fork mind map](docs/fork-map.png)

### Input history and files
A side panel lists every prompt you sent, numbered; click one to jump there in a long thread, or put it back in the input box. The **Files** panel lists every file Claude created, edited or mentioned, with a preview (TSV as a table) or reveal in Finder. Files the session created outside the project (a worktree, `/tmp`) can be revealed too, but not previewed.

![Session with input history and files](docs/session.png)

### Dashboard
Every Claude Code session touched in the last 60 minutes, including ones started outside the hub (terminal, IDE), grouped by project, with live status, last answer and running cost. Refreshes every 10 seconds.

![Dashboard](docs/dashboard.png)

**Dashboard → Usage** (tab in the dashboard header, also `#/dash/usage`) totals the tokens read from `~/.claude/projects/**/*.jsonl` for the last 5 hours and the last 7 days: estimated cost, share of the week, model mix, cache hit rate, input / output / cache read / cache write, and the top 10 sessions or projects by cost (click a session to open it). Subagent transcripts count towards their parent session. Cost is tokens × the API price of each model (cache write 1.25× input for 5 minutes, 2× for 1 hour, fast mode 2×); `*` marks calls from a model without a known price. Plan limits are not in the transcripts, so the bars show shares, not % of a limit.

**Dashboard → Note** (also `#/dash/notes`) has one free-form note per project, saved as you type. The same note opens beside the session list with the **Note** button in the project header; a dot on the button means the project has one. Notes stay on this machine and are not sent to Claude.

![Project notes](docs/notes.png)

![Token usage](docs/token-usage.png)

### Monitor
The **Monitor** button in a project header opens a live page for that project's EC2 instances and SNS alerts. A badge on the button counts alerts you have not seen yet.

- **EC2 boxes**: CPU and RAM gauges plus network in/out for each instance, with trends over 5m, 30m, 1h or 3h. A box turns yellow when CPU or RAM reaches 80%. Tick the instances to show; the choice is saved per project, and stopped instances start hidden.
- **SNS alerts**: SNS keeps no messages, so the hub reads what CloudWatch alarms published to SNS in the last 3 days from the alarm history. Repeats and multiple topics are merged into one card. Messages an app publishes to SNS by itself, and emails or Slack posts that never go through an alarm, are not included.
- **Tạo task**: opens a new session in the project with an editable prompt built from the alert.
- **Read-only**: only profiles whose SSO role is `ReadOnly*` or `ViewOnly*` (or, without an SSO role, whose name ends in `read`) are offered, and the server refuses any other. It starts from the profile of the project's AWS map when there is one. When the SSO session expires, the page offers a login button that runs `aws sso login` for that profile.
- **Limits**: RAM needs the CloudWatch Agent (`mem_used_percent`). Without detailed monitoring, EC2 metrics arrive every 5 minutes, so 5m shows only the latest value. The page refreshes every minute while it is visible; CloudWatch bills `GetMetricData` per metric read.

Needs the AWS CLI. Preview with fake data: open a project's Monitor page with `?demo=monitor`.

![Monitor](docs/monitor.png)

### AWS infrastructure map
The **AWS** button in a project header opens a local map of that project's AWS infrastructure, so you (and Claude) can check it before touching AWS.

- **Environments**: one tab per environment (`staging`, `production`, …), each tied to a git branch; the tab matching the project's current branch opens first. Adding one needs only a name and a branch.
- **Đồng bộ (sync)** opens a Claude session in the project that works out the read-only profile, account and regions from your own Claude setup, lists the resources with read-only calls, and ends with an ` ```aws-snapshot ` JSON block that the hub stores. Every sync is a full rescan.
- **Diagram**: edge services on top, then each VPC split into availability zones with load balancers, compute and databases in tiers, then regional services. Drag to pan, scroll to zoom, click a resource for its attributes and links.
- **Request routes**: each incoming domain/path (`api.…`, `admin.…`) is its own button. The selected request is drawn alone, from a **Request vào** node through numbered hops to its final targets (**ĐÍCH**), with animated traffic; resources it does not pass through are hidden. **Toàn bộ hạ tầng** shows everything.
- **Changes and notes**: each sync is compared with the previous one (resources and routes added, removed, changed), shown in the session and on the page; notes from every sync accumulate.
- **Freshness**: a banner shows when the snapshot was taken and flags it as stale after 7 days.
- **Claude reads it too**: every session in a project that has a snapshot gets an `aws_snapshot` tool from the hub's MCP server. Claude calls it first for questions about the project's AWS setup, so it can answer without an AWS login, and only calls AWS (read-only) when it needs fresher data. The tool is loaded on demand, so sessions that never touch AWS pay almost no context for it.

The snapshot stays on your machine in `aws-infra/` (gitignored), since it describes your own accounts. Preview with fake data: http://localhost:4777/?demo=aws, then open a project's AWS page.

![AWS request route](docs/aws-map.png)

![Changes since the last sync](docs/aws-diff.png)

### Construction site
**Dashboard → Công trường** shows the same sessions as a 3D construction site. Each project is a building lot on a main road and each session is a chibi worker in its own zone. The dot on the name tag shows the state: blue running, grey idle, a pulsing amber `!` waiting for your approval.

While a session runs, the worker's job follows the latest tool it used since your last prompt (kept for at least 20 seconds):

| Latest tool | Job |
|---|---|
| `Edit` | **Plastering** a brick wall |
| `Write` | **Bricklaying** |
| `Bash` | **Mixing mortar** |
| `Bash` with `git commit`, `git push` or `gh pr create` | **Pushing a wheelbarrow** |
| `Read`, `Grep`, `Glob` | **Reading blueprints** |
| anything else, or none yet | **Drilling** |

The page only receives the job category, never the tool's input.

- **Finished in the last 15 minutes**: shoveling, sweeping, checking the plans, in a random order and rhythm.
- **Waiting for approval**: waving and pacing along the front of the zone.
- **Idle 15 minutes**: a break in the lot's thatched hut (four seats, longest idle first) or the corner of the zone; after 35 minutes they doze off.

Around the workers:

- **LED board**: sessions running now, today's cost, and today's commits by your `git config user.email` across your projects.
- **The street**: six lots, three on each side, with junctions, traffic lights and cars. Lots grow backwards as sessions are added, so nothing moves; a seventh project adds a column. Mixer trucks deliver to lots with a running session.
- **Each lot**: a half-built house in its own style, scaffolding, a mini crane and a cement mixer that only move while a session runs, a rest hut, trees, and a dog or cat.
- **The town**: groves, farms, ponds, houses and shops fill the land around the lots, muted so the workers stay the focus.
- **Weather** changes every five minutes, the same in every tab: clear 55%, overcast 15%, drizzle 10%, rain 9%, downpour 6%, thunderstorm 4%, storm 1%. Workers keep working in raincoats, puddles form and dry, and lightning is off when your system asks for reduced motion. The **Trời** menu pins a kind.

Hover a worker for the session's title, last answer, model and cost. Click it to chat with the session in a popup (same attach and model · effort · mode controls; **Mở chi tiết** opens the full view). The **Giao việc** board by each lot's fence starts a new session in that project. Drag to rotate, scroll to zoom, double-click to reset, and toggle day or night in the header. three.js r160 is vendored in `vendor/` and only loaded on this view.

Previews without real sessions: `?demo#/dash/site` (every job), `?demo=mortar,plaster` (some jobs), `?demo=hut`, `?demo=lots` or `?demo=lots:9,1,3` (fake projects and session counts), plus `&weather=storm` (`clear`, `overcast`, `drizzle`, `rain`, `heavy`, `thunder`, `storm`).

![Construction site](docs/site.png)

![Workers in raincoats during a downpour](docs/site-weather/raincoats.jpg)

A 30-second vertical tour, in Vietnamese: [cong-truong-30s.mp4](docs/site-video/cong-truong-30s.mp4).

## How it works

| File | Role |
| --- | --- |
| `server.mjs` | Node stdlib HTTP server: project list, spawns `claude -p --output-format stream-json`, streams events to the browser as NDJSON, reads session history from `~/.claude/projects/*.jsonl`, stores AWS snapshots |
| `index.html` | The whole UI: one file, vanilla JS, no framework, no bundler |
| `works.mjs` | Work items: which sessions belong together, their shared memory and progress, and the context block added to prompts |
| `temps.mjs` | Temporary chats: which sessions are temporary and when they expire |
| `perm-mcp.mjs` | Stdio MCP server used as `--permission-prompt-tool`; forwards approval requests to the UI and blocks until you answer. Also serves the `aws_snapshot`, `work_update` and `work_read` tools |
| `aws.js` | AWS view: environment tabs, freshness banner, changes, environment form, sync prompt |
| `monitor.mjs` | Monitor data: read-only profile check, EC2, CloudWatch metrics and alarm history through the AWS CLI, 50-second cache |
| `monitor.js` | Monitor view: EC2 boxes, instance picker, SNS alerts, task prompt |
| `aws-map.js` | AWS diagram on a 2D canvas: layout by VPC and AZ, request routes, resource details |
| `site.js` | Construction site scene, workers and camera; lazy-loaded by `index.html` |
| `site-actions.js` | One animation per worker job |
| `site-board.js`, `site-rig.js` | LED billboard; tower crane and scaffolding |
| `site-garden.js`, `site-town.js`, `site-critters.js` | Trees and shrubs; scenery on empty land; dogs, cats, butterflies and birds |
| `site-road.js`, `site-street.js` | Road, junctions and vehicles; street logic with no rendering (lot layout, lights, traffic) |
| `noel.js` | Snow, string lights, Santa hat and sleigh over the hub UI (not the site view) |
| `site-weather.js`, `site-rain.js` | Weather logic with no rendering; rain, puddles, leaves and lightning |
| `vendor/three.module.js` | three.js r160 (MIT), vendored so there is nothing to install |
| `vendor/bg/*.webp` | Misty landscapes behind the project, work item and session pages, switching every hour. Colour-graded from CC0 photos: [Foggy pine](https://commons.wikimedia.org/wiki/File:Foggy_pine_(Unsplash).jpg) by Vadim Sherbakov, [Boathouse on a mountain lake](https://commons.wikimedia.org/wiki/File:Boathouse_on_a_mountain_lake_(Unsplash).jpg) by Luca Bravo, [Foggy woodlands](https://commons.wikimedia.org/wiki/File:Foggy_woodlands_(Unsplash).jpg) by Roksolana Zasiadko, [Winter cabin in California](https://commons.wikimedia.org/wiki/File:Winter_cabin_in_California_(Unsplash_LPS_zk5MsqA).jpg) by Yunxi Shi, [Misty tips](https://commons.wikimedia.org/wiki/File:Misty_tips_(Unsplash).jpg) by Steve Halama, [Foggy Hills](https://commons.wikimedia.org/wiki/File:Foggy_Hills_(Unsplash).jpg) by Tobias Tullius, [Rolling Fog](https://commons.wikimedia.org/wiki/File:Rolling_Fog_(Unsplash).jpg) by Medena Rosa |

Local state lives in gitignored files next to the server: `projects.json`, `titles.json`, `forks.json`, `templates.json`, `tasks.json`, `works.json`, `notes.json`, `temps.json`, `monitor.json`, `uploads/`, `workspace/`, `aws-infra/`.

`aws-infra/<project>.json` holds one entry per environment: git branch, account, profile, regions, tag filter, resources, `edges`, `routes`, `notes`, the last `diff` and `lastSync`. `GET /aws?path=<project>&env=<name>` returns the environment list and one environment with `ageDays` and `stale`; `POST /aws/env` adds or edits an environment and `DELETE /aws/env` removes one. A job started with `aws: <env>` saves the last ` ```aws-snapshot ` block of its answer when it ends. `POST /aws/snapshot` (`job`, optional `env`) serves the `aws_snapshot` tool: the running job's project snapshot, without the diagram layout.

`monitor.json` holds, per project, the chosen profile, the instances you ticked or unticked (`pick`) and the time of the newest alert you have seen (`seen`). Metrics and alerts are never written to disk. `GET /monitor?path=<project>` returns the instances with 3 hours of metrics and the alerts (`&fresh=1` skips the cache), `GET /monitor/count` the number of unseen alerts, `POST /monitor` saves `profile`, `pick` or `seen`, and `POST /monitor/login` runs `aws sso login`.

## Security notes

- The server listens on `127.0.0.1` only and rejects cross-origin POSTs.
- Anything you run here runs **as you** with Claude Code's permissions in that project folder. Keep `PERM=acceptEdits` (the default) unless you trust every prompt.
- AWS sync asks Claude for read-only calls only; the snapshot never leaves your machine.
- Monitor runs only read calls (`describe-*`, `list-metrics`, `get-metric-data`) and `aws sso login`, always with a read-only profile; the server rejects any other profile. Alert text goes to Claude only when you press **Tạo task**.

## License

[MIT](LICENSE)
