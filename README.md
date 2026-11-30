# Agent Hub

A local web UI for running many [Claude Code](https://docs.claude.com/en/docs/claude-code) sessions across many projects from one screen.

Type a prompt once and Agent Hub picks the right project. You can watch every session live, branch a conversation into forks and see them as a mind map, and jump back to anything you worked on in the last few minutes.

No build step, no dependencies, no `package.json`. Three files and Node 22.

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

### And more
- **Recent sessions in the sidebar**: everything active in the last 30 minutes, one click away.
- **Auto routing**: a cheap Haiku call reads your prompt plus each project's README and picks the project(s) to run it in. You can tick projects to override the choice. Anything that isn't about a codebase goes to a general workspace.
- **Multi-project runs**: one prompt can fan out to several projects at once.
- **Permission prompts in the UI**: tool approvals are forwarded to the browser (Allow / Deny) through a tiny MCP server (`perm-mcp.mjs`). The tab title and favicon show how many approvals are waiting.
- **Queue while running**: send follow-ups while Claude is busy; they run in order.
- **Run code blocks**: every shell block in an answer gets a *Run* button. `!cmd` in the composer runs a shell command in the project.
- **Prompt templates and slash menu**: `/review`, `/security`, `/tests`, … plus your installed skills.
- **`/btw <question>`**: ask a side question as a fork, so the main thread stays clean.
- **Context breakdown**: shows the CLI's own `/context` for any session.
- **Pin and rename sessions**; titles are generated automatically from the first prompt.
- **Image attachments**: paste, drag and drop, or pick files (downscaled before sending).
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
| `perm-mcp.mjs` | Stdio MCP server used as `--permission-prompt-tool`. Forwards approval requests to the UI and blocks until you answer. |

Agent Hub keeps its local state in gitignored files next to the server: `projects.json`, `titles.json`, `forks.json`, `templates.json`, `uploads/`, `workspace/`.

## Security notes

- The server listens on `127.0.0.1` only and rejects cross-origin POSTs.
- Anything you run here runs **as you** with Claude Code's permissions in that project folder. Keep `PERM=acceptEdits` (the default) unless you trust every prompt.

## Note

The UI text is currently in Vietnamese.

## License

[MIT](LICENSE)
