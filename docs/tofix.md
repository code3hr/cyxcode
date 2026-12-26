# Upstream Sync Notes

This note tracks the next clean sync work for CyxCode against upstream OpenCode.
## TASK
WORK ON MAKING IPO SECURE AND PROTECTED FROM LLM, IDEAS, PROJECT ETC... WHEN USING AI MODELS ON CODING. idea think of how ai keep api keys secure. how do we protect our lpo, make sure ai is not modeling us? add this to our security layer

**Status (2026-12-26): closed.** Both parts of this ticket are done and released.

### Part 1: protect ideas and code from AI models

| What | Released in |
| --- | --- |
| Confidential files and names are kept away from models that are not trusted (`cyxcode watch protect`) | v3.1.0 |
| Form for the confidential list in the dashboard | v3.2.0 |
| Passwords and keys typed in the chat are replaced before a model sees them | v3.3.0 |
| Optional sandbox for the AI's shell commands on Linux and macOS | v3.3.0 |

What this cannot do: matching is by text, so reworded ideas are not detected, and ideas typed in the chat are sent unless they contain a protected name. What a provider does with the text it receives is governed by its terms. Behavior and all limits are in `docs/security_layer.md`.

### Part 2: updates from OpenCode

Reviewed up to OpenCode v1.19.6. The findings below are from June 2026 and were checked against the code on 2026-12-26:

| Finding | Result |
| --- | --- |
| MCP and provider fixes | All in CyxCode. The tools that let a model list and read MCP resources are on `dev` and come with the version after v3.4.0 |
| Snapshots and revert | In CyxCode (`src/session/revert.ts`, `src/snapshot`) |
| Closed MCP clients, structured MCP output, subtask spacing | In CyxCode |
| Repeated element IDs in the terminal interface | Not needed: our lists do not show the same value twice |
| Desktop Home tab, new file picker, tab and draft changes, v2 and SDK refactors | Not taken: they belong to OpenCode's new app layout |

Follow-ups that need an account, a key or another project's release are in `docs/UPSTREAM-AUDIT.md` under "Open after v3.4.0".

## Why This Exists

CyxCode is a fork of OpenCode. The goal is to pull in safe upstream fixes without disturbing CyxCode-specific work such as CyxWatch, memory, state versioning, branding, and release plumbing.

## Upstream Findings (June 2026, history)

I checked the upstream OpenCode repo. The latest release I found is `v1.17.11` from June 25, 2026. Recent notable additions are:

- Session snapshots and revert controls for rolling a session back to an earlier message, including file changes.
- Faster session timelines with less flicker and scroll jumping.
- MCP/provider fixes:
  - MCP OAuth now always prints the manual sign-in URL.
  - OpenAI-compatible providers now accept MCP tool schemas that previously failed validation.
  - Cloudflare AI Gateway now receives the configured API key correctly.
  - MCP tools without declared schema properties now work with stricter providers.
  - Long-running MCP tools keep their timeout alive when they report progress.
  - MCP OAuth now shuts down its callback server after auth or cancel, and failures show the server error text.
  - MCP server instructions, resource templates, resource reads, namespaced resource tools, and structured error details were improved.
- Desktop UX:
  - A Home tab toggle to switch between Home and the last tab.
  - A faster file and folder picker in the v2 layout.
  - Draggable tabs, Chrome-style tab cycle shortcuts, per-tab prompt drafts, mobile bottom navigation, and more stable session routing.

I also checked the current upstream `dev` history. The newest work is mostly small fixes and refactors:

- titlebar tab overflow and layout handling
- duplicate renderable ID handling in the TUI
- subtask spacing in the TUI
- project copy refactors for v2
- structured MCP output
- cleanup of closed MCP clients
- tab-scoped session servers, draft routing, and composer shortcut fixes
- public schema and SDK runtime operation refactors

## Safe Way To Stay Current

1. Fetch upstream regularly with `git fetch upstream`.
2. Review only the new commits since the last sync point.
3. Cherry-pick only narrow fixes that are clearly safe.
4. Keep them on a short-lived sync branch first.
5. Run typecheck and focused tests before merging back to `dev`.

## Good Sync Candidates

- MCP schema and provider fixes
- OAuth and auth callback cleanup
- TUI rendering and layout bug fixes
- build and release fixes
- test-only or smoke-test-only improvements

## Do Not Import Blindly

- CyxCode branding changes
- CyxWatch security policy plumbing
- memory and state versioning logic
- release workflow assumptions that differ from the fork
- docs that describe upstream-only behavior

## Sources

- https://github.com/anomalyco/opencode/releases
- https://github.com/anomalyco/opencode/commits/dev/
