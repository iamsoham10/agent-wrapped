# Agent Wrapped 2026

Review your year with Cursor, VS Code Chat, Claude Code, Codex, Gemini CLI, OpenCode, Zed and Antigravity. One offline HTML report compares the sources you choose, shows your busiest month and workspaces, and calculates your longest streak. Download a square PNG with just the combined numbers.

## Use
```sh
npx @soham_chitale/agent-wrapped
```

## Run locally

Use Node.js 22 or newer.

```sh
npm ci
npm run build
npm start
```

Choose the AI sources you use, then confirm the preview. A second confirmation saves the report in the current directory.

Open the generated HTML in your browser and choose **Download PNG** for a 1080 × 1080 recap.

**Keep the HTML private:** it may contain agent and workspace names. The PNG contains only the recap numbers.

For a fictional demo, run `npm run demo` and open `agent-wrapped-demo.html`. It does not read your agent history.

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

- The report uses local calendar year 2026 and counts each dated user prompt once.
- Rankings and streaks are based on prompt activity. They do not measure time or productivity.
- Your busiest month and workspaces summarize where you were most active.
- Deleted, compacted or unsupported history may be missing. Sources that cannot be read do not block the others.
- Some chat types are excluded, including drafts, subagents, tool replies, inline completions and cloud-only conversations.

## Development and packaging

```sh
npm test
npm pack --dry-run
```

MIT licensed.
