# Agent Wrapped 2026

Turn retained VS Code Chat history into a private, offline year in review. See your busiest month, most active workspaces and longest streak. Download a square PNG with just the numbers.

## Run locally

Use Node.js 22 or newer on Windows, macOS or Linux.

```sh
npm ci
npm run build
npm start
```

Run from a directory where you want the report saved. To use another working directory after building, run `node /path/to/agent-wrapped/dist/cli.js` from there.

1. Review the terminal preview of your 2026 activity.
2. Type **y** to save the report. Pressing Enter, declining or piping input leaves the filesystem unchanged by the CLI.
3. Open the printed HTML path in your browser. Existing reports are preserved with numbered filenames.
4. Select **Download PNG** on the last chapter to save a 1080 × 1080 image.

**Keep the HTML private.** It can contain workspace names. The PNG contains only aggregate activity, the year and branding. Review any image before sharing.

For a fictional report without reading any history, run `npm run demo` and open `agent-wrapped-demo.html`. This replaces the previous demo. For CLI help and version information, use `npm start -- --help` or `npm start -- --version`.

## Privacy

Your AI conversations never leave your machine. Agent Wrapped performs analysis locally and does not transmit your session data, prompts, code or reports.

The CLI reads known VS Code Stable desktop locations using your existing permissions. It has no backend, telemetry, external AI calls or runtime dependencies. Session content is processed in memory. Neither report includes conversations, session IDs or full workspace paths. The HTML embeds its own CSS, JavaScript and graphics. Package installation through npm or npx may contact the registry.

| Platform | Standard user directory |
| --- | --- |
| Windows | `%APPDATA%\Code\User` |
| macOS | `~/Library/Application Support/Code/User` |
| Linux | `$XDG_CONFIG_HOME/Code/User` or `~/.config/Code/User` |

The reader checks only JSON and JSONL session files under `workspaceStorage/<id>/chatSessions` and `globalStorage/emptyWindowChatSessions`, plus sibling `workspace.json` metadata for display names. It skips links and never opens project folders. Insiders, custom data directories, standalone agent CLIs and inline code completions are outside v1.

## What counts

- The report covers locally retained VS Code Chat history, including Copilot and any other providers using that store. Deleted or replaced requests may be absent.
- Each visible, dated user request in local calendar year 2026 counts once. Drafts, pending requests and hidden or system messages are excluded.
- A chat counts once if it has a qualifying prompt. The reader reconstructs JSONL updates and prefers valid logs over JSON snapshots when deduplicating migrated sessions.
- Active days and streaks use local calendar dates. Monthly and workspace rankings use prompt counts. Ties favor the earlier month or alphabetical workspace name.
- The top three named workspaces appear in the private report. Unnamed activity still contributes to totals. With no names available the ranking is omitted.
- A warning indicates unreadable, malformed or unsupported items. If there is no qualifying history, the command explains why and exits without saving.

## Development and packaging

```sh
npm test
npm pack --dry-run
```

Tests build the CLI and use temporary synthetic sessions. The CI matrix covers Node 22 and 24 on Windows, Linux and macOS.

Before publishing, replace `@your-scope` in the package name with an npm scope you control, refresh the lockfile with `npm install --package-lock-only`, and review the packed files. The package declares public access. After publication the command is `npx @your-scope/agent-wrapped` with that scope.

MIT licensed.
