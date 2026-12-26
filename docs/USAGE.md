# CyxCode User Guide

*We automate the AI that automates us.*

---

## Quick Start

```bash
git clone https://github.com/code3hr/cyxcode.git
cd cyxcode
bun install
export ANTHROPIC_API_KEY=sk-ant-...   # or OPENAI_API_KEY
bun run dev
```

If your processor has no AVX2: install the [bun baseline build](https://github.com/oven-sh/bun/releases) to `~/.bun/bin/`.

### Initialize AI State Tracking

```bash
cyxcode init           # Create .cyxcode/ in project root
cyxcode init --global  # Create ~/.cyxcode/ for cross-project state
```

Or use the slash command inside the TUI:
```
/cyxinit               # Initialize .cyxcode/ without leaving TUI
```

This creates a `.cyxcode/` directory (like `git init` for AI state). Without `init`, CyxCode falls back to `.opencode/` — `init` upgrades to the full three-tier system with automatic migration.

---

## Running Modes

| Mode | Command | Description |
|------|---------|-------------|
| **TUI** (default) | `bun run dev` or `cyxcode` | Full-screen terminal UI |
| **Server** | `cyxcode serve --port 4096` | Headless API server |
| **Web** | `cyxcode web` | Browser-based UI |
| **CLI** | `cyxcode run "fix the bug"` | Non-interactive single message |
| **Attach** | `cyxcode attach http://localhost:4096` | Connect to running server |

---

## Shell Mode (`!` prefix)

Type `!` to enter shell mode, then type a command. The command runs **directly without AI** — zero tokens.

If the command fails, CyxCode checks its built-in patterns for a match. If matched, the fix is displayed instantly. No AI involved at all.

```
! python3 -c 'import flask'
  -> Runs directly (no AI)
  -> CyxCode pattern matches: python-module-not-found
  -> Fix: pip install flask
  -> Tokens: ZERO
```

---

## Agents

Switch agents with `Tab`:

| Agent | Description |
|-------|-------------|
| **build** | Default, full-access for development work |
| **plan** | Read-only for analysis and exploration |

Use `@general` in messages to invoke the subagent for complex searches.

---

## Commands

Type `/` followed by the command name:

| Command | Description |
|---------|-------------|
| `/cyxinit` | Initialize `.cyxcode/` directory (migrates from `.opencode/` if exists) |
| `/dream` | Run dream consolidation — deduplicate, validate, persist stats, update AGENTS.md |
| `/resume` | Show the latest CyxCode recovery state |
| `/history` | Show recent CyxCode versioning events |
| `/sessions` | Choose a full stored conversation |
| `/remember <info>` | Save a memory about your project for future sessions. `--global` keeps it for every project |
| `/learn-patterns` | Review and approve learned error patterns |
| `/correct <rule>` | Save a rule for how CyxCode should work. `--global` keeps it for every project |
| `/diagnose` | Explain the last failed command in a few lines |
| `/commit` | Commit the changes and push them |
| `/changelog` | Write a changelog of the changes since the last release |
| `/issues <words>` | Find issues of this project on GitHub |
| `/spellcheck` | Check the spelling of changed Markdown files |
| `/rmslop` | Remove needless AI-written code from this branch |
| `/learn` | Extract session learnings to AGENTS.md |
| `cyxcode audit` | Show recent audit events (CLI) |
| `cyxcode report` | Generate token savings report (CLI) |
| `cyxcode watch` | Show runtime observability telemetry (CLI) |
| `cyxcode community list` | List installed community pattern packs |
| `cyxcode community install <path>` | Install a community pack from file or URL |
| `cyxcode community remove <name>` | Remove an installed community pack |
| `cyxcode community validate <path>` | Validate a community pack file |

---

## Pattern Matching

CyxCode checks the output of a failed command before the AI works on it. About 150 built-in patterns in 16 categories, plus bundled community packs for Bun, Rust, Go, and Ruby:

| Skill | Categories |
|-------|-----------|
| **Recovery** | Node, Git, Python, Docker, Build, System |
| **Security** | SSL, Auth, SSH, Network, Scan |
| **DevOps** | Kubernetes, Terraform, CI/CD, Cloud, Ansible |

When a command fails:
1. CyxCode checks all patterns against the error output
2. **Specific match with a complete fix** → In shell mode the fix is shown and no model is used. In chat the AI gets the fix with the output, applies it and goes on (`[CyxCode]` label visible)
3. **Broad match** → Shown as a `[CyxCode hint]`, and the AI keeps working
4. **No match** → AI handles it, CyxCode learns from the interaction

Errors quoted in a test report, or printed by commands such as `grep` and `git diff`, are at most a hint. Fixes for another operating system are left out, and parts you have to fill in are shown as `<name>`.

### How to tell
- `[CyxCode]` in output = pattern matched, the fix is known
- `[CyxCode hint]` in output = possible cause, the AI continues
- No `[CyxCode]` = the AI works it out

---

## Pattern Learning

When CyxCode misses a pattern, the AI handles it. But CyxCode **captures the interaction**:

1. Error output + AI's fix are saved (`.cyxcode/patterns/learned.json` or `.opencode/cyxcode-learned.json`)
2. A regex pattern is auto-generated
3. Run `/learn-patterns` to review and approve
4. Approved patterns are active from the next failed command
5. **Same error = the fix is known, with no tokens spent on finding it**

---

## Project Memory

CyxCode remembers project knowledge across sessions via indexed memory files.

**You only have to chat.** When the work teaches CyxCode something, it keeps it with its `remember` tool, and later sessions start with it:

| What it learned | What happens |
| --- | --- |
| A cause, a decision, a convention | Saved by itself |
| A rule you gave ("always use bun") | Saved after you confirm |
| A command that solved an error that can come back | Saved after you confirm; the next time, the error is recognised without asking a model |

To change this, set the `remember` permission, for example `"remember": { "*": "ask" }` or `"remember": "deny"`. Sessions marked confidential save nothing. The commands below do the same by hand.

### Save memories
```
/remember auth.ts uses JWT with bcrypt, middleware at line 50
/remember --global this machine needs the baseline build of Bun
```

### How it works
- Memories stored in `.cyxcode/memory/` (or `.opencode/memory/`) as small .md files (1-5 lines)
- Each memory has tags for keyword matching
- On new sessions, only **relevant** memories load (max ~500 tokens)
- Memories auto-captured from session compaction summaries
- **Global memories** in `~/.cyxcode/memory/` apply to all projects on the machine
- **Project memories** take priority over global when both match

### View memories
Check `.cyxcode/memory/index.json` (or `.opencode/memory/index.json`) for all stored entries.

---

## How Models Stay Up To Date

You never have to update a list of models.

- **ChatGPT and GitHub Copilot sign-ins:** CyxCode asks your account which models it may use, at most every 10 minutes when it starts. A new model appears, and a retired one goes away, without a CyxCode release.
- **API keys:** names, prices and limits come from [models.dev](https://models.dev), refreshed at start and then every hour.
- **Offline:** the last known list is used.

Set `CYXCODE_DISABLE_MODELS_FETCH=1` to turn both off.

---

## Knowledge Wiki

CyxCode also keeps markdown notes as a local wiki.

### How to use it

- Create notes in `.cyxcode/wiki/` or `.opencode/wiki/`
- Link related notes with `[[wikilinks]]`
- Use `cyxcode wiki create <title>` to add a new note
- Use `cyxcode wiki rename <id> <title>` to retitle a note
- Use `cyxcode wiki delete <id>` to remove a wiki note
- Use `cyxcode wiki query [terms..]` to search the current wiki index
- Open the web knowledge page at `/:dir/knowledge` to browse the wiki and graph
- Run `cyxcode init` to create the wiki directory in a fresh project
- Rebuild the wiki index when you want backlinks and graph data refreshed immediately

### How it works

- CyxCode scans markdown files and builds a local note index
- Each `[[wikilink]]` becomes a backlink and graph edge
- Relevant wiki pages can be injected into the session prompt alongside memories
- Wiki pages are also indexed into recall, so similar docs can surface automatically
- The unified graph now feeds prompt context too, including nearby wiki, code, memory, learned, and fact nodes
- Wiki notes can reference code files or symbols with backticked paths, and the graph records those cross-links

### Current API

- `GET /experimental/wiki`
- `GET /experimental/wiki/graph`
- `GET /experimental/wiki/page?id=...`
- `POST /experimental/wiki/rebuild`
- `GET /experimental/codegraph`
- `GET /experimental/codegraph/graph`
- `GET /experimental/codegraph/page?id=...`
- `POST /experimental/codegraph/rebuild`
- `GET /experimental/graph`
- `GET /experimental/memory`
- `GET /experimental/memory/page?id=...`

---

## Knowledge Graph

CyxCode also exposes a unified graph over wiki notes, code files, memories, learned patterns, semantic facts, and CyxWatch security signals.

### How to use it

- Open the graph tab on `/:dir/knowledge`
- Use the filters to focus on wiki, code, memory, learned, concept, or CyxWatch nodes
- Use the hop controls to expand the graph one, two, three, or four steps out from the selected node
- Click a node to inspect incoming and outgoing relationships
- Jump into the linked wiki note or source detail view from a node
- Refresh the graph after updating wiki notes, code, memory, or learned patterns

### What it includes

- wiki pages and `[[wikilinks]]`
- code files, imported modules, and declared symbols
- memory entries and their tags
- approved learned patterns and their categories
- semantic facts from the recall store
- CyxWatch events and alerts linked to sessions, prompt turns, files, commands,
  and outbound hosts
- graph context from nearby linked nodes when the AI builds its prompt

### Current API

- `GET /experimental/graph`

---

## Code Graph

CyxCode also scans project source files into a lightweight code graph.

### What it tracks

- file-to-file imports
- file-to-symbol links for named and default imports
- top-level symbols declared in each code file

It reads JavaScript, TypeScript, C, C++ and Python files, and skips what git ignores and what is marked confidential.

### Where it lives

The code graph index is stored in:

- `.cyxcode/codegraph/`
- `.opencode/codegraph/` when legacy state is still in use

### Current API

- `GET /experimental/codegraph`
- `GET /experimental/codegraph/graph`
- `GET /experimental/codegraph/page?id=...`
- `POST /experimental/codegraph/rebuild`

### Usage

1. Open the project: CyxCode reads the files that changed since last time. `POST /experimental/codegraph/rebuild` reads all of them again.
2. Open the dashboard or query the API to inspect files and relationships.
3. Use the graph to see which files import which modules and symbols.

---

## Semantic Recall

When the built-in regex patterns miss, **recall** searches your indexed project memories and learned patterns for *semantically similar* prior errors — using local MiniLM embeddings, zero API calls.

### How it works

1. Shell command fails and pattern matching finds no hit.
2. Recall embeds the last ~2000 chars of the error output with a local 25 MB model (WebAssembly, CPU-only).
3. Dot-product similarity scan against everything in `.cyxcode/recall.db`.
4. Top-3 hits above a confidence threshold get injected into the shell output as `[CyxCode]` hints.
5. The LLM's next turn sees the prior-error context automatically and usually produces the right fix immediately.

No network, no API key, no tokens spent on retrieval — ever.

### Data sources

Recall builds its index from three Bus events you already emit:

| Event | What gets indexed |
|---|---|
| `SessionCompaction.Compacted` | Everything `memory.ts` captured during session compaction — summaries + markdown bodies |
| `CyxEvents.PatternLearned` | The description + regex of every pattern `learned.ts` approves |
| `CyxEvents.MemoryLoaded` | Not indexed — just bumps `accessed_at` so decay aligns with real usage |

On first run, recall walks your existing `memory/index.json` and `learned.json` files and batch-embeds everything retroactively.

### Files on disk

| Path | What |
|---|---|
| `.cyxcode/recall.db` | SQLite database — vectors, facts, watermarks. ~1.5 KB per indexed row. Deletable anytime. |
| `~/.cyxcode/models/` | MiniLM model cache (~25 MB). Shared across all projects. Deletable — re-downloads on next cold start. |

### First-run UX

- First boot after install: recall kicks off a background warmup. Nothing user-visible until the first pattern miss.
- First pattern miss: instant, because warmup already loaded the model.
- Initial model download: ~15 seconds once, cached forever.

### Turning it off

Delete `.cyxcode/recall.db` to wipe the index. Recall will recreate an empty DB on next boot; `similar()` returns `[]` until something gets indexed again.

For a full rebuild: the internal `Recall.reindex()` API forces a wipe + retro-walk of all sources. No slash command yet — planned.

See [RECALL.md](RECALL.md) for architecture, API reference, performance numbers, and design rationale.

---

## Dream Consolidation

CyxCode accumulates state over time. `/dream` cleans it up — like sleep for AI.

### Auto-dream (runs on startup, free)
- Deduplicates learned patterns
- Merges overlapping memories
- Validates file existence and regex
- Persists router stats

### Manual `/dream` (AI-powered)
- All auto-dream phases plus:
- Smart merging of related memories
- Updates AGENTS.md with new learnings
- Reports stats: matches, misses, hit rate, tokens saved

### Stats
Persisted to `.cyxcode/stats.json` (or `.opencode/cyxcode-stats.json`):
- Pattern matches/misses across sessions
- Hit rate
- Lifetime tokens saved
- Sessions tracked

---

## State Versioning

CyxCode tracks AI state across sessions — corrections, context, working files. Like git for AI behavior.

### Corrections (`/correct`)

Save behavioral rules the AI should always follow. Corrections persist across sessions and get stronger with reinforcement.

```
/correct always use bun, not npm
/correct --global keep answers under 3 lines
```

Project corrections override global ones. Global corrections (saved to `~/.cyxcode/corrections/`) apply across all projects.

The AI will follow the correction in future sessions:

**Before correction** — AI would use npm by default.

**After correction** — AI recognizes the rule and self-corrects:

![Correction Override](../packages/web/src/assets/lander/screenshot-cyxcode-correction-override.png)

The AI's thinking shows: *"According to the instructions, I should always use bun, not npm."* It overrides the user's `npm` request and uses `bun add` instead.

Even when explicitly asked to use npm, the correction takes priority:

![Correction Follow](../packages/web/src/assets/lander/screenshot-cyxcode-correction-follow.png)

### Resume

If a coding session stops in the middle of work, CyxCode does not rely on the model's memory. It persists a compact project state outside the model, then reloads that state when you continue.

![Resume](../packages/web/src/assets/lander/screenshot-cyxcode-resume.png)

Use the existing session when you want the full conversation back:

```bash
cyxcode --continue
```

Or open the TUI and choose the prior session:

```text
/sessions
```

For cross-session recovery, CyxCode also writes a compact HEAD snapshot under `.cyxcode/history/` (or legacy `.opencode/history/`). To view the latest recovery state directly in the TUI:

```text
/resume
```

On the next prompt, the system prompt includes the same state as a `<cyxcode-resume>` block with the previous goal, in-progress request, active files, and useful discoveries.

That means you can ask:

```text
What were we working on before the terminal closed?
```

The AI should answer from the saved CyxCode state instead of starting blank.

This is a recovery summary, not a full transcript. Use `cyxcode --continue`, `cyxcode -s <sessionID>`, or `/sessions` for the full stored conversation. Hard kills can still lose the last few seconds if the process cannot finish writing the snapshot.

### Test resume recovery

```bash
cyxcode init
cyxcode
```

In the TUI, ask CyxCode to start a concrete task that reads or edits files. For example:

```text
Inspect the TUI command autocomplete and explain how CyxCode slash commands are shown.
```

After it begins working, exit cleanly with `Ctrl+C`. Then verify that a state snapshot exists:

```bash
cat .cyxcode/history/HEAD.json
ls .cyxcode/history/commits
```

Reopen CyxCode:

```bash
cyxcode --continue
```

View the saved recovery state:

```text
/resume
```

Ask:

```text
What were we working on before the terminal closed?
```

Expected result: `/resume` and the answer should mention the previous goal, in-progress task, or active files from the saved state. If `.cyxcode/` has not been initialized, check the legacy paths instead:

```bash
cat .opencode/history/HEAD.json
ls .opencode/history/commits
```

### Test behavioral corrections

Behavioral corrections are versioned rules that load into future prompts.

```text
/correct always use bun, not npm
```

Verify that CyxCode saved the correction:

```bash
ls .cyxcode/history/corrections
cat .cyxcode/history/corrections/*.json
```

Run the same `/correct` rule again to reinforce it. The matching JSON file should keep the same `id` and increment `strength`.

Start a new session and ask for something that conflicts with the rule:

```text
install a package with npm
```

Expected result: the AI should see the correction in the system prompt and prefer Bun. After a correction reaches strength 3, `/dream` can promote it into `AGENTS.md`.

### How it works

1. **Session storage**: Existing conversations can be reopened with `cyxcode --continue`, `cyxcode -s <sessionID>`, or `/sessions`.
2. **Activity commits**: CyxCode saves a compact snapshot after the user prompt starts and debounces saves while messages and tool results update.
3. **Auto-commit**: CyxCode saves compact state snapshots on session end and after compaction. `Ctrl+C`, `SIGTERM`, and terminal hangup also try to commit before exit.
4. **HEAD snapshot**: `.cyxcode/history/HEAD.json` points to the latest state commit in `.cyxcode/history/commits/`.
5. **Resume command**: `/resume` shows the latest HEAD recovery summary in the TUI.
6. **History command**: `/history` shows recent versioning events from `.cyxcode/history/changelog.json`.
7. **Resume prompt**: The latest HEAD commit is loaded into the next prompt as `<cyxcode-resume>`.
8. **Corrections**: Saved via `/correct`, loaded into the system prompt sorted by strength.
9. **Drift detection**: If AI stops following a correction, its strength increases automatically.
10. **Dream integration**: Corrections with strength >= 3 auto-promoted to AGENTS.md. Unused corrections decay over time.

### Commands

| Command | Description |
|---------|-------------|
| `/correct <rule>` | Save a behavioral correction (strength: 1, increases on reinforcement) |
| `/dream` | Consolidate state — promote, decay, archive |
| `/resume` | Show the latest CyxCode recovery state from `.cyxcode/history/HEAD.json` |
| `/history` | Show recent CyxCode versioning events from `.cyxcode/history/changelog.json` |
| `/sessions` | Open previous stored conversations in the TUI |
| `cyxcode session list` | List stored sessions from the CLI |

---

## Multi-Agent Branching

When you spawn subagents (`@general`, Task tool), each gets an **isolated state branch** — like git branches for AI state.

### How It Works

1. **Branch creation**: When a subagent spawns, CyxCode creates a branch from the current HEAD
2. **Isolated commits**: Subagent's state commits go to its branch, not main
3. **Auto-merge**: When subagent completes, branch merges back via three-way merge
4. **Discovery propagation**: New discoveries from subagents automatically merge to main

### Example Flow

```
Main session: HEAD = commit_abc
  |
  +-- @general "find all API endpoints"
        |
        Branch: session_xyz (base: commit_abc)
        Commits to branch HEAD
        Discovers: "API uses Express router at /api/*"
        |
        Subagent completes
        |
        Three-way merge -> main HEAD updated
        Discovery added to main state
```

### Merge Strategy

| Field | Strategy |
|-------|----------|
| goal | Keep main (subagent works on subtask) |
| workingFiles | Union of all |
| discoveries | Append branch to main (cap at 10) |
| completed | Union of all |
| activeMemories | Union of all |
| activePatterns | Union of all |

### Storage

```
.cyxcode/history/
  branches/{sessionID}.json   # Branch refs (status, HEAD, base)
  merges/{mergeHash}.json     # Merge records (conflicts, discoveries)
```

### Branch Lifecycle

- **active**: Subagent running, accepting commits
- **merged**: Subagent completed, state merged to main
- **abandoned**: Subagent crashed or cancelled

Old merged/abandoned branches are garbage collected after 7 days.

---

## Audit System

CyxCode tracks every pattern match, correction, and drift event. Generate reports to see token savings and efficiency.

### CLI Commands

```bash
# Show recent audit events
cyxcode audit --last 1d

# Filter by event type
cyxcode audit --type cyxcode.pattern.match

# Generate token savings report (default: last 7 days)
cyxcode report

# Different time periods
cyxcode report --period 30d

# Different output formats
cyxcode report --format json
cyxcode report --format markdown
cyxcode report --format text

# CyxWatch runtime observability
cyxcode watch recent
cyxcode watch report
cyxcode watch alerts
cyxcode watch policy
cyxcode watch policy --effective
cyxcode watch report --period 30d
cyxcode watch report --json
cyxcode watch policy --json
```

### Sample Report

```
+-------------------------------------------------------------+
|        CyxCode Token Report: 03-21 to 03-28                 |
+-------------------------------------------------------------+
|                                                             |
|  TOKEN SAVINGS                                              |
|  +-- Saved:     187,200 tokens ($0.37)                     |
|  +-- Used:       48,600 tokens ($0.10)                     |
|  +-- Efficiency: 79.4%                                      |
|                                                             |
|  PATTERNS                    CORRECTIONS                    |
|  +-- Matches: 847            +-- Added:    12               |
|  +-- Misses:  203            +-- Promoted: 4                |
|  +-- Hit Rate: 80.7%         +-- Drift:    7                |
|  +-- Learned: 12             +-- Compliance: 94%            |
|                                                             |
+-------------------------------------------------------------+
```

### Web Dashboard

For an installed CLI, launch web mode:

```bash
cyxcode web
```

The installed CLI serves the main web app and dashboard locally from the same
CyxCode server. By default it opens `http://127.0.0.1:4096/app/` or the
configured server port.

```text
http://127.0.0.1:4096/app/
http://127.0.0.1:4096/dashboard/
```

The dashboard has five areas:

| Area | Address | What it is for |
| --- | --- | --- |
| Overview | `/dashboard/` | What needs your attention, activity over time, latest alerts, model use |
| Watch | `/dashboard/watch` | Everything the agent touched, alerts, what was sent to models, and the rules |
| Knowledge | `/dashboard/notes` | Notes and docs, project memory with its privacy, and the graph |
| Security | `/dashboard/findings` | Findings, scans and repeating scans (monitors) |
| Usage | `/dashboard/usage` | Tokens and cost per model, and the errors CyxCode already knew |

It shows the folder CyxCode was started in. The Knowledge button in the web app
opens it for the project you are working in; for any other project, add
`?directory=<path>` to the address. The tab then stays on that project until you
open `/dashboard/?directory=`.

Older addresses still work: `/dashboard/security` opens Watch, `/dashboard/wiki`
opens Knowledge, `/dashboard/tokens` opens Usage, and `/dashboard/reports` and
`/dashboard/compliance` open Findings, where **Export report** writes the
findings on screen to a Markdown file.

Things worth knowing:

- **Watch** hides CyxCode's own background work. Turn on "Show background
  activity" to see it.
- **Watch > Rules** edits the project's rules and the confidential list: files
  and names that a model outside this computer must never see.
- **Findings** shows a problem once, however many scans found it. A new scan
  keeps the status you gave it, and opens it again if a fixed problem comes back.
- **Monitors** only run while CyxCode is open. One marked "Not scheduled" does
  not run until you resume it.

### Configuration

Global server settings live in the CyxCode config directory. On Windows this is
usually:

```text
%USERPROFILE%\.config\cyxcode\config.json
```

Project settings live in:

```text
<project>\opencode.json
```

`opencode.jsonc` and `.opencode\opencode.json` work too. CyxCode looks for them
from the current directory up to the project root. (`.cyxcode\config.json` is
written by `cyxcode init` and holds no settings.) Global config is loaded first,
then project config overrides it. Environment variables
override matching runtime values when supported.

Example:

```json
{
  "$schema": "https://cyxcode.cyxwiz.ai/config.json",
  "server": {
    "hostname": "127.0.0.1",
    "port": 4096,
    "username": "cyxcode",
    "password": "change-this-password",
    "mdns": false
  }
}
```

`CYXCODE_SERVER_USERNAME` and `CYXCODE_SERVER_PASSWORD` override these config
values when set in the environment.

Common config settings:

| Setting | Scope | Description |
|---------|-------|-------------|
| `model` | global/project | Main model in `provider/model` format |
| `small_model` | global/project | Lightweight model for title and small tasks |
| `provider` | global/project | Provider definitions, API options, local model endpoints, model metadata |
| `server.hostname` | global | Host for `cyxcode serve` and `cyxcode web` |
| `server.port` | global | Port for `cyxcode serve` and `cyxcode web` |
| `server.username` | global | Basic auth username for web/server mode |
| `server.password` | global | Basic auth password for web/server mode |
| `disabled_providers` | global/project | Providers to hide/disable |
| `enabled_providers` | global/project | Allow only these providers |
| `autoupdate` | global | Auto-update behavior: `true`, `false`, or `notify` |
| `snapshot` | global/project | Enable or disable filesystem snapshot tracking |
| `plugin` | global/project | Plugin imports to load |
| `command` | global/project | Custom slash command definitions |
| `skills` | global/project | Additional skill folders |

Local model example with Ollama:

```json
{
  "$schema": "https://cyxcode.cyxwiz.ai/config.json",
  "model": "ollama/qwen2.5-coder:7b",
  "provider": {
    "ollama": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Ollama Local",
      "options": {
        "baseURL": "http://localhost:11434/v1",
        "apiKey": "ollama"
      },
      "models": {
        "qwen2.5-coder:7b": {
          "name": "Qwen2.5 Coder 7B"
        }
      }
    }
  }
}
```

For local development from this repository, start the backend, main web app, and
dashboard dev app separately:

```powershell
# Terminal 1: backend/API
cd packages\opencode
bun run --conditions=browser ./src/index.ts serve --hostname 127.0.0.1 --port 4096

# Terminal 2: main CyxCode web app
cd packages\app
bun run dev -- --host 127.0.0.1 --port 3000

# Terminal 3: dashboard
cd packages\opencode\src\dashboard
bun install
bun run dev -- --host 127.0.0.1 --port 3002
```

Open the local dashboard:

```text
http://127.0.0.1:4096/app/
http://127.0.0.1:4096/dashboard/
```

The dashboard dev app is also directly available at
`http://127.0.0.1:3002/dashboard/`. The backend/API is available at
`http://127.0.0.1:4096/`.

The CyxWatch layer records runtime telemetry locally and is surfaced through:
- `cyxcode watch recent`
- `cyxcode watch report`
- `cyxcode watch alerts`
- `GET /cyxwatch/query?session=...&path=...&host=...&flag=...&decision=...`
- `cyxcode watch policy` for saved project policy rules, or `--effective` to include defaults
- the dashboard page at `/dashboard/watch`

It currently tracks:
- prompt turns with session/message correlation
- shell commands
- file reads and writes
- basic risk flags for sensitive paths and risky shell strings
- basic policy decisions: allow, warn, require-approval, block

When governance is enabled in config, policy decisions are enforced through the tool permission gate:
- `auto-approve` allows the matching operation without a prompt
- `require-approval` uses the normal permission prompt
- `blocked` stops the tool call before it executes

CyxWatch also guards shared lower-level wrappers for hard block decisions. This catches destructive process-wrapper commands before spawn and checks filesystem writes before writing. Interactive approval remains in the normal tool permission path.

### Event Types

| Event | Description |
|-------|-------------|
| `pattern.match` | Pattern matched, tokens saved |
| `pattern.miss` | No match, AI handled (tokens used) |
| `pattern.learned` | New pattern approved |
| `correction.added` | User ran `/correct` |
| `correction.promoted` | Strength >= 3, added to system |
| `drift.detected` | AI violated a correction |

### Privacy

All audit entries are automatically scrubbed of secrets (API keys, JWTs, passwords) before storage.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CYXCODE_DEBUG` | `false` | Enable verbose logging (pattern matching, database, bus events, startup details) |
| `CYXCODE_SHORT_CIRCUIT` | `false` | `true` ends the turn at a known error and only shows its fix |
| `CYXCODE_CONFIG_DIR` | — | Additional config directory to load |
| `CYXCODE_CONFIG_CONTENT` | — | Inline JSON/JSONC config content |
| `CYXCODE_DISABLE_PROJECT_CONFIG` | `false` | Ignore project `.cyxcode` and `.opencode` config |
| `CYXCODE_DISABLE_AUTOUPDATE` | `false` | Disable auto-update checks |
| `CYXCODE_ALWAYS_NOTIFY_UPDATE` | `false` | Always notify when an update is available |
| `CYXCODE_DISABLE_AUTOCOMPACT` | `false` | Disable automatic session compaction |
| `CYXCODE_DISABLE_PRUNE` | `false` | Disable pruning behavior |
| `CYXCODE_DISABLE_MODELS_FETCH` | `false` | Disable fetching live model metadata |
| `CYXCODE_MODELS_PATH` | — | Read model metadata from a local file |
| `CYXCODE_MODELS_URL` | `https://models.dev` | Alternate models metadata endpoint |
| `ANTHROPIC_API_KEY` | — | Claude API key |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `CYXCODE_SERVER_USERNAME` | `opencode` | Basic auth username for server mode; overrides `server.username` |
| `CYXCODE_SERVER_PASSWORD` | — | Basic auth password for server mode; overrides `server.password` |
| `CYXCODE_APP_URL` | — | Development override for the main web app origin |
| `CYXCODE_DASHBOARD_URL` | — | Development override for the dashboard origin |
| `CYXCODE_MEMORY_KEY` | — | Key material for CyxCode memory encryption |
| `CYXCODE_GIT_BASH_PATH` | — | Explicit Git Bash path on Windows |

### Debug Mode

By default, CyxCode runs quietly with minimal console output. Enable debug mode to see internal details:

```bash
CYXCODE_DEBUG=true cyxcode
```

Debug mode shows:
- Pattern matching attempts and results
- Database operations and migrations
- Bus subscription events
- Startup initialization timing

---

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `!` | Shell mode (run command directly) |
| `Tab` | Switch agents |
| `Ctrl+T` | Switch model variants |
| `Ctrl+P` | Command palette |
| `PageUp/Down` | Scroll |
| `Home` / `End` | Jump to first/last message |

---

## `cyxcode init` — Three-Tier State System

Run `cyxcode init` to create `.cyxcode/` — a dedicated directory for AI state, separate from `.opencode/` config.

### Three tiers

| Tier | Location | Scope | Priority |
|------|----------|-------|----------|
| **Project** | `.cyxcode/` in project root | This project only | Highest |
| **Global** | `~/.cyxcode/` in home dir | All projects on machine | Medium |
| **Community** | `~/.cyxcode/community/` | Downloaded pattern packs | Lowest |

### `cyxcode init`

```bash
$ cyxcode init

Initializing CyxCode...
  Created .cyxcode/
  Created .cyxcode/config.json
  Created .cyxcode/history/
  Created .cyxcode/memory/
  Created .cyxcode/patterns/
  Added .cyxcode/history/ to .gitignore
  Detected project type: node

CyxCode initialized. Ready to track AI state.
```

Options:
- `--global` — Initialize `~/.cyxcode/` for cross-project state
- `--no-migrate` — Skip automatic migration from `.opencode/`

### Migration

If `.opencode/` exists, `cyxcode init` automatically copies cyxcode-specific files to `.cyxcode/`:

| Source | Destination |
|--------|-------------|
| `.opencode/memory/` | `.cyxcode/memory/` |
| `.opencode/history/` | `.cyxcode/history/` |
| `.opencode/cyxcode-learned.json` | `.cyxcode/patterns/learned.json` |
| `.opencode/cyxcode-stats.json` | `.cyxcode/stats.json` |
| `.opencode/command/` | `.cyxcode/command/` |
| `.opencode/agent/` | `.cyxcode/agent/` |

Originals are kept (copy, not move). A `.cyxcode-migrated` marker prevents re-migration.

### Community patterns

CyxCode ships with bundled community packs for **Bun**, **Rust**, **Go**, and **Ruby**. These are automatically installed to `~/.cyxcode/community/` on first use. Updates replace a bundled pack only if you never edited it.

**Manage community packs with CLI:**

```bash
# List installed packs
cyxcode community list

# Install from file or URL
cyxcode community install ./my-patterns.json
cyxcode community install https://example.com/patterns/elixir.json

# Remove a pack
cyxcode community remove bun-errors

# Validate pack format before sharing
cyxcode community validate ./my-patterns.json
```

**Pack format:**
```json
{
  "name": "bun-errors",
  "version": "1.0.0",
  "patterns": [
    {
      "id": "bun-registry-404",
      "regex": "error: GET https://registry\\.npmjs\\.org/\\S+ - 404",
      "category": "bun",
      "description": "Package not found in npm registry",
      "fixes": [{ "id": "check-name", "description": "Check package name for typos", "priority": 1 }]
    }
  ]
}
```

### Loading order at startup

1. Built-in patterns
2. Community patterns (`~/.cyxcode/community/`)
3. Global learned patterns (`~/.cyxcode/patterns/learned.json`)
4. Global corrections (`~/.cyxcode/corrections/`)
5. Global memories (`~/.cyxcode/memory/`)
6. Project learned patterns (`.cyxcode/patterns/learned.json`)
7. Project corrections (`.cyxcode/history/corrections/`)
8. Project memories (`.cyxcode/memory/`)

Project overrides global. Global overrides community.

### Without `init`

CyxCode works without `init` — all state saves to `.opencode/` (backward compatible). `init` upgrades to the structured `.cyxcode/` layout with global and community tiers.

---

## File Structure

### After `cyxcode init` (recommended)

```
.cyxcode/
  config.json               # Project config (type, created date)
  history/
    HEAD.json               # Latest commit pointer
    commits/                # State snapshots
    corrections/            # Behavioral rules
    changelog.json          # Event log
  memory/
    index.json              # Memory index (tags, summaries)
    *.md                    # Individual memories
  patterns/
    learned.json            # Learned error patterns (pending + approved)
  stats.json                # Persisted router stats
  agent/                    # Agent configs
  command/                  # Custom slash commands

~/.cyxcode/                 # Global tier (cyxcode init --global)
  config.json
  corrections/              # Global behavioral rules
  memory/                   # Global memories
  patterns/
    learned.json            # Global learned patterns
  community/                # Community pattern packs (*.json)
  stats.json
```

### Legacy (without init)

```
.opencode/
  memory/
    index.json              # Memory index (tags, summaries)
    *.md                    # Individual memories (1-5 lines each)
  cyxcode-learned.json      # Learned error patterns (pending + approved)
  cyxcode-stats.json        # Persisted router stats
  cyxcode.jsonc             # Project config
  command/                  # Custom slash commands
  agent/                    # Agent configs
```

---

## Adding Custom Patterns

See [Adding Patterns](ADDING-PATTERNS.md) for a step-by-step guide.
