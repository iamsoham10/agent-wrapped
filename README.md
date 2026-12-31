# Agent Wrapped 2026

Review your year with Zed, Cursor, VS Code Chat, Claude Code, Codex, Gemini CLI, OpenCode and Antigravity. One offline HTML report compares the sources you choose, shows your busiest month and workspaces, and calculates your longest streak. Download a square PNG with just the combined numbers.

## Run locally

Use Node.js 22 or newer on Windows, macOS or Linux. A recent Node 22 or 24 release provides the best format coverage.

```sh
npm ci
npm run build
npm start
```

1. Review the list of supported sources. This is a fixed menu. Nothing has checked which agents you use.
2. Enter **y** to allow all ten sources for this run, **10** for Zed alone, or a list such as **1,9,10** for VS Code Chat, Cursor and Zed. Enter, **n**, an invalid selection, cancellation or a noninteractive terminal stops the CLI before discovery.
3. Review the local preview. A second **y** saves the private report in the current directory. Declining leaves no report. Existing reports are preserved by numbering new filenames.
4. Open the printed HTML path in your browser. Choose **Download PNG** on the final chapter to save a 1080 × 1080 recap.

**Keep the HTML private.** It contains agent names and can include workspace names. The PNG omits both. Review your numbers before sharing them.

For a fictional six-agent report, use `npm run demo` and open `agent-wrapped-demo.html`. This replaces the previous demo without reading any agent history. Use `npm start -- --help` or `npm start -- --version` for information without discovery.

## Permission and privacy

Your AI conversations never leave your machine. Agent Wrapped performs analysis locally and does not transmit your session data, prompts, code or reports.

The CLI asks every time. It only checks selected sources after consent, using your existing filesystem permissions. It reads history in memory, discards conversation text and retains numerical data and workspace labels for reporting. It never runs a coding agent or opens a referenced project. There are no uploads, telemetry, external APIs, servers, remote report assets or runtime dependencies. npm or npx can contact the package registry during installation.

| # | Source | Standard local history |
|---|---|---|
| 1 | VS Code Chat | Stable desktop user directory, under `workspaceStorage/<id>/chatSessions` and `globalStorage/emptyWindowChatSessions`, plus sibling workspace metadata |
| 2 | Claude Code | `~/.claude/projects/<project>/<session-id>.jsonl` |
| 3 | Codex CLI | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` and `~/.codex/archived_sessions`, including supported Zstandard archives |
| 4 | Gemini CLI | `~/.gemini/tmp/<project>/chats/session-*.json[l]` and the project's `.project_root` label |
| 5 | OpenCode | `~/.local/share/opencode/opencode.db` and legacy `storage/{session,message,part}` JSON under the same root |
| 6 | Antigravity IDE | `~/.gemini/antigravity-ide/brain/<id>/.system_generated/logs/transcript.jsonl` |
| 7 | Codex app/IDE | Same session and archive folders as Codex CLI. The session header determines which source can count a conversation. |
| 8 | Antigravity app | `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl` |
| 9 | Cursor IDE | Cursor's desktop user directory, under `globalStorage/state.vscdb` and referenced `workspaceStorage/<id>/workspace.json` metadata |
| 10 | Zed | Native Agent Panel threads in `%LOCALAPPDATA%/Zed/threads/threads.db` on Windows, `~/Library/Application Support/Zed/threads/threads.db` on macOS or `~/.local/share/zed/threads/threads.db` on Linux (respects `XDG_DATA_HOME`) |

VS Code's user directory is `%APPDATA%/Code/User` on Windows, `~/Library/Application Support/Code/User` on macOS and `~/.config/Code/User` on Linux. Linux respects `XDG_CONFIG_HOME` and OpenCode respects `XDG_DATA_HOME` where set to absolute paths. Agent-specific custom locations are excluded. Gemini CLI and Antigravity IDE require separate selections.

## How to interpret your numbers

- All totals use local calendar year 2026. Each retained, dated user prompt counts toward its month and day. Chats crossing a year boundary count once if they have a qualifying prompt.
- Rankings use prompt count, with alphabetical ordering for ties. Usage frequency does not measure time or productivity. VS Code counts retained built-in chat providers. Codex CLI and app/IDE sessions have separate entries, as do Antigravity IDE and app transcripts.
- Combined active days count each calendar date once. A streak can span agents. The earliest month wins a tie for busiest month.
- The three most active named workspaces are grouped by normalized recorded local paths in memory. Only the basename is displayed. The ranking shows how many prompts have known workspaces. When transcripts omit a reliable workspace, as Antigravity often does, those prompts still count toward monthly and overall activity.
- History retention, deleted or compacted sessions, forked histories, automation and unsupported formats can affect counts. The CLI filters identifiable system messages and duplicates using available metadata. It does not match prompts across unrelated agents or read separate recall logs.
- An unreadable source does not block other agents. Warnings indicate incomplete coverage. Very large records are skipped to limit memory use. No qualifying activity means no export.
- Cursor IDE uses the same platform locations as VS Code with `Cursor/User` replacing `Code/User`. Only dated user messages in local desktop conversations count. Drafts, known subagents, inline completions, Cursor CLI history and cloud-only conversations are excluded. A chat's creation date cannot establish the dates of individual prompts.
- Zed supports native JSON and Zstandard-compressed Agent Panel threads. Each visible user text prompt needs a message date or a thread whose start and end fall on the same local day. Missing or ambiguous dates trigger a coverage warning. Drafts, tool replies and subagent threads are excluded. Workspace rankings use single-folder metadata only. External agents and older non-SQLite stores are outside this reader.
- Zed, Cursor and OpenCode use built-in SQLite support (Node 22.16+ on the 22 line or Node 24+). With both the write-ahead log and shared-memory file present the reader opens a committed snapshot in read-only mode. Otherwise it requires a stable standalone database. If files are missing, linked or locked, close the app and retry. Never remove transaction files yourself. Older runtimes can still read legacy OpenCode JSON.
- Compressed Codex files require Node's built-in Zstandard support. Unsupported compressed files are skipped. Antigravity binary-only histories cannot be counted.

## Development and packaging

```sh
npm test
npm pack --dry-run
```

Tests use temporary synthetic histories, isolated home directories and generated SQLite databases. CLI tests monitor filesystem probes, reject network access and check the boundary between consent and export. GitHub Actions covers Windows, macOS and Linux with Node 22 and 24, plus an older Node 22 compatibility run.

Before publishing, replace `@your-scope` in the package name with an npm scope you control, refresh the lockfile with `npm install --package-lock-only` and review the packed files. The package declares public access. After publication the command is `npx @your-scope/agent-wrapped` with that scope.

MIT licensed.
