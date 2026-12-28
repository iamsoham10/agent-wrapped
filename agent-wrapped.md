# Agent Wrapped
#### Your year with AI Agents

### A npx tool that will read local AI sessions data and generate wrapped locally.

### What about the privacy guarantees?

### Privacy
| Requirement  | Implementation |   
|-------|-----|
| No data upload | No backend whatsoever  |
| No telemetry   | No analytics SDK or tracking  |
| No external AI APIs | Local deterministic analytics |
| No modifying session | files Read-only access |
| No raw transcript storage | Process in memory |
| No automatic report sharing | User explicitly exports |
| No external report assets | Bundle CSS, JS and fonts |
---

## I am considering local sessions stored by coding agents
- Claude Code
- Codex CLI
- Gemini CLI
- VS Code / Copilot
- Antigravity
- Opencode

etc.

## Features I could build (not necessary to build all of them)
- Your most productive AI coding assistant.
- Total AI-assisted development sessions.
- Your most active coding month.
- Programming languages you explored.
- Most frequently used AI model.
- Most worked-on repositories.
- Your AI developer personality.
- Your biggest project of the year.
- How your technical interests evolved.
---
#### You should also be careful with the application's filesystem permissions. This tool will need to get the permissions of the user running it, so it must only inspect known AI-agent data locations.

**I'd make one explicit promise:**
> Your AI conversations never leave your machine. Agent Wrapped performs analysis locally and does not transmit your session data, prompts, code or reports.

## The default workflow should be:
1. Run npx agent-wrapped.
2. Detect AI agents.
3. Consider only data for the year 2026
4. Generate statistics.


## My proposed project design/workflow (Rough)
- Discover and collect ai agents/session data
    - Try finding only vscode/copilot data for first iteration
- Parse the collected data
    - Parse few sessions and inspect their structure
- Build a simple normalized model
    - Convert collected records into common sessions/messages (structured format)
- Build analytics engine
    - Calculate sessions, prompts, activity, project distribution and tool usage.
- Add a local report exporter
    - Produce a self-contained HTML report with no external resources or network dependencies.

---

*Note: Design for missing data. Not every provider records token usage, model names or tool calls in the same way. My model should support optional fields.*