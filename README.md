# CyxCode

*We automate the AI that automates us.*

**Website:** [cyxcode.cyxwiz.ai](https://cyxcode.cyxwiz.ai)

**Sponsor:** [github.com/sponsors/CYXWIZ-Lab](https://github.com/sponsors/CYXWIZ-Lab)

What you solve once, you keep. Chat with CyxCode as you would with any coding agent: it does the work, saves what the work taught it, and knows it the next time.

[![A new CyxCode session answering from what an earlier session learned](WEB/public/gallery/session-next.webp)](https://cyxcode.cyxwiz.ai)

136 built-in error patterns. Community packs and learned patterns extend coverage.

---

## Table of Contents

- [What is CyxCode?](#what-is-cyxcode)
- [Install](#install)
- [Quick Start](#quick-start)
- [Providers and Free Models](#providers-and-free-models)
  - [Local Models](#local-models)
  - [Testing Other Models, Including Muse](#testing-other-models-including-muse)
- [Protecting Your Ideas and Code](#protecting-your-ideas-and-code)
- [Two Modes](#two-modes)
- [ACP Editor Integration](#acp-editor-integration)
- [Pattern Learning](#pattern-learning)
- [Project Memory](#project-memory)
- [Semantic Recall](#semantic-recall)
- [Dream Consolidation](#dream-consolidation)
- [Behavior Versioning](#behavior-versioning)
- [Supported Categories](#supported-categories)
- [Environment Variables](#environment-variables)
- [Positioning](#positioning)
- [Why Fork?](#why-fork-opencode-instead-of-building-a-plugin)
- [Docs & User Guide](#docs)
- [Roadmap](#roadmap)

---

## What is CyxCode?

CyxCode is a fork of [OpenCode](https://opencode.ai) with a memory of its own. It remembers your project between sessions, recognises errors that were already solved, and keeps a record of what the agent did. You only have to chat; the commands in this document are there for when you want to do something by hand.

Known errors are matched on your computer. 136 built-in regex patterns cover common ones, and community packs plus learned patterns extend coverage.

```
Traditional AI:  Every error -> LLM -> tokens burned -> response
CyxCode:         Every error -> Pattern check -> match? -> the fix is known, the AI applies it
                                               -> no match? -> the AI solves it, CyxCode learns it
```

When no pattern matches, the AI handles it normally — but CyxCode **captures the error + fix** and generates a new pattern for you to approve. Next time, nobody has to work it out again.

---

## Install

Grab a prebuilt binary — Linux, macOS, or Windows (via WSL/Git Bash):

```bash
curl -fsSL https://raw.githubusercontent.com/code3hr/cyxcode/HEAD/install | bash
```

Latest release: [github.com/code3hr/cyxcode/releases/latest](https://github.com/code3hr/cyxcode/releases/latest)

Pin a specific version:

```bash
curl -fsSL https://raw.githubusercontent.com/code3hr/cyxcode/HEAD/install | bash -s -- --version 3.2.0
```

The installer drops the `cyxcode` binary into `~/.opencode/bin` and adds it to `PATH`. Releases live at [github.com/code3hr/cyxcode/releases](https://github.com/code3hr/cyxcode/releases). Sponsor the project at [github.com/sponsors/CYXWIZ-Lab](https://github.com/sponsors/CYXWIZ-Lab).

### Upgrading

Inside CyxCode, `/update` checks the latest GitHub release and runs the installer for you.

> **One-time manual step for v2.2.x, v2.3.0, and v2.3.1 installs:** those builds had a broken upgrade URL baked in (pointed at a domain that was never registered / wrong branch). Run the `curl | bash` install above once to land on v2.3.2+, and auto-upgrades will work from then on.

---

## Quick Start

```bash
git clone https://github.com/code3hr/cyxcode.git
cd cyxcode
bun install
export ANTHROPIC_API_KEY=sk-ant-...   # or OPENAI_API_KEY
bun run dev
```

For CPUs without AVX2, see [AVX2 Note](docs/PERFORMANCE.md#avx2-note).

### Providers and Free Models

Run `/connect` in CyxCode to connect a provider, then `/models` to select a model. You can also manage connections from the terminal with `cyxcode providers login` and `cyxcode providers list`.

**OpenCode Zen requires your own API key in CyxCode.** Its anonymous free tier is reserved for OpenCode itself. When we last checked (December 2026), it answered requests from CyxCode with HTTP 429 and a message that free models work in OpenCode.

CyxCode is a fork of OpenCode, but access to OpenCode's hosted model service is controlled by that service. CyxCode no longer automatically connects to Zen using the anonymous `public` key. Without a Zen API key, its models—including Big Pickle—do not appear as available choices in `/models`. If no provider is connected, CyxCode prompts you to connect one.

CyxCode previously relied on anonymous Zen access, and OpenCode's servers no longer accept it. Forking the client does not automatically grant access to the hosted free tier.

To connect Zen and check whether its free models are available to your account:

1. Sign in to [OpenCode Zen](https://opencode.ai/zen) and obtain your own API key. Review its account and billing requirements before proceeding.
2. In CyxCode, run `/connect`, select **OpenCode Zen**, and enter the key in the connection prompt.
3. Run `/models` and select a model currently listed as free by Zen.
4. Send a short message to verify access. A model appearing in the list does not guarantee the service will accept the request.

An API key makes the provider available in CyxCode; access to individual models, including free models, still depends on the service's rules. **Authenticated access to Zen's free models from CyxCode has not yet been verified.** If the service still rejects the request, use another connected provider or a local model. See the [Zen documentation](https://opencode.ai/docs/zen/) for current model availability, account requirements, and pricing.

Free models remain supported through other configured providers that permit access, subject to their usage limits. CyxCode's local pattern matching continues to work without a model API call.

#### Local Models

A model on your own computer is free to use and keeps your code on your machine. Any OpenAI-compatible server works, including [LM Studio](https://lmstudio.ai) and [Ollama](https://ollama.com).

> **v3.0.5 blocks these connections** with `CyxWatchBlockedError`. Upgrade to v3.1.1 or later.

1. Start the server and load a model. LM Studio listens on port 1234 and Ollama on port 11434.
2. Add the provider to `opencode.json` in your project. Use the model name your server reports:

   ```json
   {
     "provider": {
       "lmstudio": {
         "npm": "@ai-sdk/openai-compatible",
         "name": "LM Studio",
         "options": { "baseURL": "http://127.0.0.1:1234/v1" },
         "models": {
           "qwen2.5-coder-7b-instruct": {
             "name": "Qwen 2.5 Coder 7B",
             "limit": { "context": 32768, "output": 4096 }
           }
         }
       }
     }
   }
   ```

   For Ollama, use `http://127.0.0.1:11434/v1` and the name shown by `ollama list`.
3. Restart CyxCode, run `/models`, and select the model.

CyxCode's instructions alone use about 12,000 tokens, so give the model a context window of at least 16,000. We tested this with LM Studio and Qwen 2.5 Coder 7B: replies work, but on a 4 GB graphics card the first one took about two minutes, and that model did not use tools reliably. Choose a larger model with tool support for real coding work.

#### Testing Other Models, Including Muse

Connect the provider that hosts the model, then select it with `/models`. Hosted providers may require credentials and charge for usage; connecting one provider does not grant access to another.

For **Meta Muse Spark through OpenRouter**:

1. Obtain an OpenRouter API key and check the model's availability and pricing on the [Muse Spark 1.3 page](https://openrouter.ai/meta/muse-spark-1.3).
2. In CyxCode, run `/connect`, select **OpenRouter**, and enter your key in the connection prompt.
3. Run `/models` and search for **Muse**. The OpenRouter model ID is `meta/muse-spark-1.3`.
4. If the model is missing, refresh the catalog from a terminal, then restart CyxCode:

   ```sh
   cyxcode models --refresh
   ```

5. Select the model and send: `Reply with "Muse connected." Do not use tools or modify files.`
6. Once that succeeds, test a read-only task such as: `Read README.md and summarize this project. Do not edit files.`

A catalog refresh can expose newly listed models; it does not grant account access. If Muse is still absent, a custom provider/model entry is needed.

**Direct Meta access** is another option: configure a provider with the `@ai-sdk/openai` adapter, base URL `https://api.meta.ai/v1`, and model ID `muse-spark-1.3`, then connect it using a Meta Model API key. Meta's [coding-agent setup guide](https://dev.meta.ai/docs/coding-agents) provides the configuration, including reasoning options and model limits. API use is [usage-billed](https://dev.meta.ai/docs/muse-code/auth); Muse is not automatically free in CyxCode.

**Live Muse inference has not yet been verified in CyxCode.** Test a short response first; a successful listing or connection alone does not verify generation or multi-step tool use.

### Reasoning Variant Metadata

CyxCode can derive model variants from catalog `reasoning_options` metadata for supported adapters. A model configuration can also declare the controls explicitly, for example:

```json
{
  "reasoning_options": [{ "type": "effort", "values": [null, "low", "high"] }]
}
```

`null` represents the `none` effort. Supported adapters expose only values accepted by their installed SDK. An empty array disables automatically generated variants; explicit `variants` settings still apply, including `disabled: true`. Missing metadata keeps the existing model-specific defaults. Aliases inherit catalog metadata when they use the same adapter.

Token-budget metadata uses `{ "type": "budget_tokens", "min": 2048, "max": 8192 }` and produces `high` and `max` choices within the model and CyxCode output limits. Cohere also supports `{ "type": "toggle" }`. Adapter coverage and remaining work are recorded in the [upstream audit](docs/UPSTREAM-AUDIT.md).

### Custom Provider Reasoning History

For an OpenAI-compatible provider that expects reasoning history in a specific message field, set `interleaved` on the model in `opencode.json`. For example, under `provider.custom.models.my-model`:

```json
{
  "interleaved": "reasoning_text"
}
```

The equivalent object form is `{ "interleaved": { "field": "reasoning_text" } }`. Existing fields such as `reasoning_content` and custom field names are supported. Use the field required by your provider. Omitting this setting preserves the catalog value; `false` disables CyxCode's field remapping. This controls outgoing history replay and does not add support for parsing new fields in provider responses.

### MCP OAuth Callback Ports

For a remote MCP server, set `oauth.callbackPort` in your `opencode.json` when the default port **19876** is occupied or your OAuth application requires a different port:

```json
{
  "mcp": {
    "example": {
      "type": "remote",
      "url": "https://mcp.example.com/mcp",
      "oauth": {
        "callbackPort": 24567
      }
    }
  }
}
```

Run `cyxcode mcp auth example` to authorize, or `cyxcode mcp debug example` to inspect OAuth discovery. Both use the configured port. If you use a pre-registered OAuth client, register the matching redirect URL: `http://127.0.0.1:24567/mcp/oauth/callback`.

Ports must be integers from **1 to 65535**. The listener binds only to `127.0.0.1`; different MCP servers can use different ports concurrently. If another process owns the port, stop that process or choose another port and update the registered redirect URL. Changing ports may require running `cyxcode mcp auth example` again to register a new OAuth client.

### ACP Editor Integration

Start `cyxcode acp` from an editor that supports Agent Client Protocol. Connect your model provider through CyxCode's `/connect` first.

ACP clients that support configuration options can select **Model**, **Session Mode**, and **Effort**. Effort appears only for models with reasoning variants; **Default** clears the explicit effort override. Selecting the same model keeps your effort choice, while switching models resets it. Older model/mode selectors remain supported.

Model, mode, and effort selections are saved immediately, including choices made before sending a prompt. Loading, resuming, or forking restores saved choices after checking that they are still available; older sessions fall back to message history. Sending a prompt updates the saved choices to match the model and agent actually used. See the [ACP implementation guide](packages/opencode/src/acp/README.md) for protocol details.

ACP output includes stable message identifiers during streaming and history replay. Compatible editors can use these identifiers to keep separate reasoning blocks from being merged together.

### Project Setup

Run `/cyxinit` inside CyxCode to initialize your project:

```
/cyxinit
```

This creates `.cyxcode/` with:
- **Slash commands**: bundled command files plus built-ins like `/cyxinit` and `/update`
- **Directory structure**: `history/`, `memory/`, `patterns/`, `wiki/`, `codegraph/`, `agent/`, and `command/`
- **Config**: project type detection, gitignore entries, and migration metadata

Or use the CLI: `cyxcode init` (same result, runs outside TUI).

---

## Protecting Your Ideas and Code

Whatever a coding assistant reads is sent to the company that runs the model. CyxCode can keep the parts that matter away from it.

```bash
cyxcode watch protect src/engine docs/ideas --term "Project Falcon"
cyxcode watch protect        # show what is protected
```

| You protect | What happens |
|-------------|--------------|
| **Paths** (`src/engine`) | The model cannot open, search, or change these files. If their content turns up elsewhere, such as in shell output, an attachment, or a memory, the matching lines are removed before the request is sent. |
| **Names** (`--term`) | Every spelling (`Project Falcon`, `projectFalcon`, `project_falcon`) is replaced by a placeholder. When the model writes a file, the real name is put back. |
| **Trusted models** (`--trust "ollama/*"`) | These models may see everything. By default only models running on this computer are trusted. A session in which a trusted model saw protected material cannot continue with another model. |
| **Allowed models** (`--allow "anthropic/*"`) | Every other model is refused in this project. Use it to stay with providers whose terms you accept. |

The rules are saved in `.cyxcode/cyxwatch/policy.json` (the command prints the exact location), so you can commit them for your team. If the rules contain a mistake, CyxCode stops sending requests instead of switching protection off. Protected projects cannot be shared with `/share`.

**What it cannot do:**

- It does not control what a provider does with the text it *does* receive. Whether a provider trains on your data is set by its terms, and free models often allow it. Check the terms, then use `--allow`.
- It recognizes your files' text, not their meaning. A short single line, a reworded description, or ideas you type yourself still reach the model.
- A shell command that encodes or transforms a protected file can get around it. Review commands before approving them.
- File names can still be visible.

Secrets are handled separately and need no setup: API keys, tokens, private keys, and passwords found in tool output are hidden from the model. Secrets you type in a message yourself are not.

---

## Two Modes

### Shell Mode (`!` prefix) — Zero Tokens

![CyxCode Shell Mode](packages/web/src/assets/lander/screenshot-cyxcode-shell.png)

```
!python3 -c 'import flask'
  -> Runs directly (no AI)
  -> CyxCode matches pattern
  -> Fix displayed instantly
  -> Tokens: ZERO
```

### Chat — The Known Fix, Then the Job Goes On

```
"The import script fails, can you fix it?"
  -> AI runs it, it fails
  -> CyxCode recognises the error and hands over the exact fix
  -> AI applies it, checks it, and finishes what you asked
```

A known error costs no model call to diagnose. In shell mode that is the whole cost: zero. In chat, the AI still spends tokens on applying the fix and finishing your request.

### Controlling Pattern Matching

You can turn matching off when you want the AI to inspect the failure itself.

Per turn, say it naturally:

```
please no pattern matching for this run
skip cyxcode recovery now
turn off pattern matching
```

Environment controls:

| Setting | Effect |
|---------|--------|
| `CYXCODE_SHORT_CIRCUIT=true` or `CYXCODE_SHORT_CIRCUIT=1` | Stop at a known error in chat and only show its fix, instead of applying it. |
| `CYXCODE_DISABLE_PATTERN_MATCHING=true` or `CYXCODE_DISABLE_PATTERN_MATCHING=1` | Disable CyxCode pattern matching/recovery globally. |

---

## Pattern Learning

When CyxCode misses a pattern, the AI handles it. But CyxCode **learns from that interaction**:

1. AI handles the error (costs tokens once)
2. CyxCode captures the error output + AI's fix
3. Generates a regex pattern automatically
4. Saves to `.cyxcode/patterns/learned.json` as pending, with `.opencode/cyxcode-learned.json` still supported as the legacy path
5. Run `/learn-patterns` to review and approve
6. Next time the same error occurs, its fix is known -> **no tokens spent on finding it**

### Reviewing Learned Patterns (`/learn-patterns`)

![CyxCode Learn Review](packages/web/src/assets/lander/screenshot-cyxcode-learn-review.png)

Run `/learn-patterns` to review pending patterns. Each shows the error, generated regex, fix, and source command. Approve to activate, reject to discard, or skip for later.

### Learned Pattern in Action

![CyxCode Learned Pattern Match](packages/web/src/assets/lander/screenshot-cyxcode-learned.png)

The screenshot shows a bun 404 error being caught by a **learned** pattern. This error was handled by the AI the first time (costing tokens). CyxCode captured it, generated a pattern, and after approval via `/learn-patterns`, it now matches automatically, and the fix is there at once.

**Every error the AI solves becomes an investment: nobody has to work it out again.**

---

## Project Memory

The AI forgets everything between sessions. CyxCode fixes that with **indexed project memory** — small files that load selectively based on what you're working on.

### Learning While You Chat

You do not need the commands in this section. When a task teaches CyxCode a cause, a decision, a rule or a fix that can be reused, it saves that itself. It asks you before it saves a rule or a fix. The commands are there for when you want to do it by hand.

![CyxCode saving what it learned at the end of a task](WEB/public/gallery/session-learn.webp)

### Saving Memories (`/remember`)

![CyxCode Memory System](packages/web/src/assets/lander/screenshot-cyxcode-memory.png)

Run `/remember` to save project knowledge. The AI detects duplicates, extracts tags, and stores compact 1-5 line memories in `.cyxcode/memory/` or the legacy `.opencode/memory/` path. Each memory has tags for relevance matching.

### How It Works

```
Session 1: /remember "auth.ts uses JWT with bcrypt, middleware at line 50"
           -> Saved to .cyxcode/memory/auth-jwt-bcrypt-middleware.md
           -> Tagged: [auth, jwt, bcrypt, middleware]

Session 2: "what does auth.ts do?"
           -> Memory auto-loaded (keyword "auth" matches tag)
           -> AI already knows: "JWT with bcrypt, line 50"
           -> Skips reading the file -> tokens saved
```

### Auto-Capture

Memories are also captured automatically when sessions compact. The compaction summary's "Discoveries" and "Relevant files" sections become indexed memories.

### Commands

| Command | Description |
|---------|-------------|
| `/cyxinit` | Initialize ``.cyxcode/`` in current project (copies bundled slash commands) |
| `/remember <info>` | Save a memory manually |
| `/learn-patterns` | Review and approve learned error patterns |
| `/dream` | Consolidate memories, patterns, and stats |
| `cyxcode audit` | Show recent audit events (pattern matches, corrections, drift) |
| `cyxcode report` | Generate token savings report |

---

## Semantic Recall

*When regex patterns miss, recall finds what you've seen before — semantically, locally, still free.*

Pattern matching catches 80% of known errors for free. The other 20% used to fall through to the LLM and evaporate at session end. **Recall** is a passive semantic index over everything CyxCode already captures — project memories and learned patterns — so similar prior errors surface automatically on pattern miss.

```
Shell error -> 136 built-in regex patterns checked (free, <1 ms)
               |
               +-- HIT  -> apply fix, done
               |
               +-- MISS -> Recall.similar(error.tail)          <-- THIS LAYER
                            |
                            +-- local embedding (~20 ms warm)
                            +-- dot-product scan over SQLite   (~1 ms / 1k rows)
                            |
                            +-- hit  -> "[CyxCode] similar prior errors: ..."
                            |           injected into LLM context -- zero API calls
                            |
                            +-- none -> fall through to LLM as before
```

### What it is

- **Local MiniLM embeddings.** A 25 MB model runs on your CPU via WebAssembly — `@xenova/transformers` v2.17.2, cached once at `~/.cyxcode/models/`. No network, no API key, no cloud, no tokens spent on retrieval.
- **Separate SQLite database.** Lives at `.cyxcode/recall.db`, independently prunable. Float32 vectors stored as raw BLOBs for bit-exact round-trip.
- **Bus-event-driven.** Subscribes to `SessionCompaction.Compacted`, `PatternLearned`, and `MemoryLoaded`. Zero edits to `memory.ts`, `learned.ts`, or the skills themselves.
- **Temporal fact store.** Alongside vector search, recall keeps a `(subject, predicate, object, valid_from, valid_until)` triple store so stale facts retire automatically.
- **Reversible.** Delete `packages/opencode/src/cyxcode/recall/` and revert three files — CyxCode runs exactly as before.

### Why it matters

| Scenario | Without recall | With recall |
|----------|---------------|-------------|
| Same error, different words (`ENOENT lockfile` vs `lockfile missing`) | Regex misses, AI solves from scratch (3+ turns) | Recall surfaces prior fix, AI solves in 1 turn |
| Cross-session context (`no space left` 3 weeks ago vs `ENOSPC` today) | Tag-based memory misses, AI starts fresh | Vector similarity catches meaning match |
| Growing project history | Each novel error costs full diagnostic tokens | Nearest-neighbor pattern gives AI a head start |

Every token you spend on a novel error becomes a free hint for every *similar* future error — without writing a regex for it.

See [docs/RECALL.md](docs/RECALL.md) for use cases, architecture, API, and design rationale.

---

## Dream Consolidation

CyxCode accumulates state over time — memories, patterns, stats. `/dream` cleans it up, like sleep for AI.

### `/dream` in Action

![CyxCode Dream Consolidation](packages/web/src/assets/lander/screenshot-cyxcode-dream.png)

### Auto-dream (runs on startup, free — no tokens)
- Deduplicates learned patterns (removed 2→1 duplicate on first run)
- Merges memories with the same text
- Validates file existence and regex
- Persists router stats to `.cyxcode/stats.json` (or `.opencode/cyxcode-stats.json` in older projects)

### Manual `/dream` (AI-powered)
- All auto-dream phases plus smart merging
- Updates AGENTS.md with learnings from patterns and memories
- Reports: matches, misses, hit rate, tokens saved, sessions tracked

---

## Audit System

Track every pattern match, correction, and drift event. Generate token savings reports.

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
```

### Sample Report Output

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

### Event Types

| Event | Description |
|-------|-------------|
| `pattern.match` | Pattern matched, tokens saved |
| `pattern.miss` | No match, AI handled (tokens used) |
| `pattern.learned` | New pattern approved |
| `correction.added` | User ran `/correct` |
| `correction.promoted` | Strength >= 3, added to system |
| `drift.detected` | AI violated a correction |

### Privacy Guard

All audit entries are automatically scrubbed of secrets:
- API keys and tokens (OpenAI, Anthropic, AWS, GitHub, GitLab, Google, Slack, Stripe, npm, and others)
- Passwords and keys in `.env` files and similar settings
- Private keys, JWTs, and bearer tokens
- URL credentials
- High-entropy hex strings

---

## Behavior Versioning

*Git for AI state — no other AI coding tool has this.*

AI forgets after compaction. Corrections are temporary. The same reminder gets repeated 5 times across sessions. CyxCode has a **behavior versioning system** that tracks AI state the way git tracks code.

### The Problem

```
Session 1:  "Use /commit skill"      -> AI follows
Session 5:  Context compacted         -> Instruction lost
Session 6:  AI uses raw git           -> User corrects again
Session 10: Same correction, 5th time -> User frustrated
```

### The Solution

| Concept | What it does |
|---------|-------------|
| **Auto-commit** | Snapshot AI state before compaction — nothing lost |
| **Corrections** | Track user corrections with strength scores. Corrected 3x = auto-promoted |
| **Resume** | Load last commit on session start — AI picks up where it left off |
| **Drift detection** | If AI stops following a learned behavior, auto-remind |
| **Content hashing** | Space-efficient storage, same as git (~500 bytes per commit) |

### Token Savings

| Scenario | Without | With | Savings |
|----------|---------|------|---------|
| Resume work (new session) | ~25K tokens (re-read files) | ~200 tokens (load commit) | **99%** |
| After compaction | Corrections lost, user repeats | Corrections re-injected | **100%** |
| 5th correction of same thing | User types it again | Auto-promoted, never lost | **100%** |

### Correction Lifecycle

```
User corrects AI -> strength: 1
Corrects again   -> strength: 2
Third time       -> strength: 3 -> AUTO-PROMOTED to system prompt
/dream runs      -> Adds to AGENTS.md permanently
                 -> AI never forgets this again
```

### Why No One Else Has This

We researched every major AI coding tool. None have behavior versioning:

| Tool | Snapshots | Memory | Corrections | Behavior Versioning |
|------|-----------|--------|-------------|---------------------|
| **OpenCode** | File-state only (git worktrees) | None | None | None |
| **Claude Code** | None | AutoDream (partial, unreleased) | None | None |
| **Cursor** | None | None | None | None |
| **CyxCode** | File-state + **AI state** | **Indexed + relevance** | **Strength scoring** | **Yes** |

**What existing tools do:**
- OpenCode snapshots track *files*, not *what the AI learned*
- OpenCode compaction generates summaries but *throws away corrections*
- Claude Code's AutoDream consolidates memory files but *doesn't track corrections or drift*
- No tool persists *why* the AI was corrected or *how many times*

**What CyxCode already built (that others don't have):**
- Pattern learning — AI pays once, error is free forever
- Indexed memory — only relevant knowledge loaded (~500 tokens vs full file dump)
- Dream consolidation — auto-dedup, validate, persist stats on startup
- Router stats persistence — matches, misses, hit rate tracked across sessions

**Behavior versioning adds:**
- Correction tracking with strength scoring
- Auto-commit before compaction (nothing lost)
- Resume from HEAD commit (AI picks up where it left off)
- Drift detection (AI stops following learned behavior → auto-remind)
- Auto-promotion (corrected 3x → permanent instruction)
- Content-hashed commits (~500 bytes each, like git)

Full design: **[State Versioning Design](docs/STATE-VERSIONING.md)**

---

## Supported Categories

4 pattern groups, 16 categories, 136 built-in patterns:

| Group | Categories |
|-------|------------|
| **Recovery** | Node, Git, Python, Docker, Build, System |
| **Security** | SSL, Auth, SSH, Network, Scan |
| **DevOps** | Kubernetes, Terraform, CI/CD, Cloud, Ansible |
| **Community packs** | Bun, Rust, Go, Ruby |

Community packs are bundled and auto-installed to `~/.cyxcode/community/` on first use. Manage with `cyxcode community list|install|remove`.

Full pattern breakdown: [docs/ADDING-PATTERNS.md](docs/ADDING-PATTERNS.md)

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CYXCODE_DEBUG` | `false` | Debug output (router state, learning) |
| `CYXCODE_SHORT_CIRCUIT` | `false` | `true` ends the turn at a known error and only shows its fix |
| `ANTHROPIC_API_KEY` | — | Claude API key |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `CYXCODE_SERVER_PASSWORD` | — | Server mode password |

---

## Positioning

> CyxCode is a CLI coding agent built on OpenCode, but specialized for deterministic error recovery, reusable project memory, and lower token spend.

| Tool | Main strength | Weakness | CyxCode angle |
|---|---|---|---|
| CyxCode | Deterministic error recovery + project memory | More opinionated, narrower than general agents | Best when you hit repeatable errors and want lower token use |
| OpenCode | Solid general CLI coding workflow | Less specialized for pattern-based recovery | CyxCode is the fork that adds recovery and memory layers |
| Claude Code | Strong general-purpose coding assistance | Less tailored to local reusable error patterns | CyxCode is more cost-aware and systemized on repeats |
| Aider | Fast edit/apply loop in git-based workflows | Less focused on learned error handling and memory | CyxCode focuses on runtime recovery, not just patching files |

## Why Fork OpenCode Instead of Building a Plugin?

Plugins can't do what CyxCode does:

1. **Short-circuit requires modifying the core loop** — plugins can't break the LLM loop
2. **Shell mode (`!`) has no plugin hook** — `SessionPrompt.shell()` is a core function
3. **Tool result metadata** — `cyxcodeMatched` flag requires bash tool internals
4. **Module initialization timing** — Bun's `--conditions=browser` needs imports in core files

Plugins decorate. CyxCode changes control flow. That requires a fork.

### A Note on Naming

CyxCode is a fork of [OpenCode](https://opencode.ai). You'll see `opencode` in some internal files — directory names (`.opencode/`, `packages/opencode/`) and internal code references. This is intentional.

A full rebrand of every internal reference would make it impossible to pull upstream improvements from OpenCode. We regularly sync with upstream to get new features, bug fixes, and TUI improvements. Renaming thousands of internal references would turn every `git pull` into a merge conflict nightmare.

What's been rebranded: the CLI (`cyxcode`), the TUI logo, the package scope (`@cyxcode/*`), feature flags (`CYXCODE_*`), config files (`cyxcode.jsonc`), database (`cyxcode.db`), and all documentation. The directory structure stays `opencode` internally for upstream compatibility.

If you see `opencode` in a directory path or source file, that's normal. If you see it in the UI or docs, that's a bug — please report it.

---

## Docs

| Document | Description |
|----------|-------------|
| **[Documentation website](https://cyxcode.cyxwiz.ai/docs)** | **Start here: short pages on installing, models, memory, rules and settings** |
| **[User Guide](docs/USAGE.md)** | **Complete guide: all modes, commands, features** |
| **[Docs Index](docs/README.md)** | **Contributor and feature documentation map** |
| **[FAQ](docs/FAQ.md)** | **Community questions answered: fork vs plugin, testing, maintenance** |
| [Adding Patterns](docs/ADDING-PATTERNS.md) | Step-by-step guide to adding custom patterns |
| [Contributing Patterns](docs/CONTRIBUTING-PATTERNS.md) | Community contribution guide, wanted categories |
| [State Versioning Design](docs/STATE-VERSIONING.md) | Git for AI state — full design document |
| [Audit System](docs/AUDIT-SYSTEM.md) | Event journal, reports, token accountability |
| [CyxWatch Security Layer](docs/security_layer.md) | Guards, policy rules, and confidential files |
| [Semantic Recall](docs/RECALL.md) | Local vector search over memory + learned patterns, zero API cost |
| [Performance](docs/PERFORMANCE.md) | Benchmarks, token estimates, session savings |

### Running Modes

| Mode | Command | Description |
|------|---------|-------------|
| TUI (default) | `bun run dev` / `cyxcode` | Full-screen terminal UI |
| Server | `cyxcode serve --port 4096` | Headless API server |
| Web | `cyxcode web` | Browser-based UI |
| CLI | `cyxcode run "fix the bug"` | Non-interactive single message |
| Attach | `cyxcode attach http://localhost:4096` | Connect to running server |

### Agents

| Agent | Description |
|-------|-------------|
| **build** | Default, full-access agent for development work |
| **plan** | Read-only agent for analysis and exploration |
| **general** | Subagent for complex searches (`@general`) |

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `!` | Shell mode (run command directly, no AI) |
| `Tab` | Switch agents |
| `Ctrl+T` | Switch model variants |
| `Ctrl+P` | Command palette |
| `PageUp/Down` | Scroll |

### Dashboard

Run `cyxcode web` and open `http://127.0.0.1:4096/dashboard/`. It has five areas:

| Area | Address | What it is for |
| --- | --- | --- |
| Overview | `/dashboard/` | What needs your attention, activity over time, latest alerts, model use |
| Watch | `/dashboard/watch` | Everything the agent touched, alerts, what was sent to models, and the rules |
| Knowledge | `/dashboard/notes` | Notes and docs, project memory with its privacy, and the graph |
| Security | `/dashboard/findings` | Findings, scans and repeating scans (monitors) |
| Usage | `/dashboard/usage` | Tokens and cost per model, and errors solved without a model |

See [docs/USAGE.md](docs/USAGE.md#web-dashboard) for how to use it and [docs/PENTEST.md](docs/PENTEST.md) for the API.

---

## Roadmap

| Phase | Focus | Status |
|-------|-------|--------|
| 1-6 | Skill system, router, built-in patterns, bash integration | **Done** |
| 7 | Debug mode (`CYXCODE_DEBUG`) | **Done** |
| 8 | Known fix handed to the AI on pattern match | **Done** |
| 9 | Shell mode (`!`) zero-token matching | **Done** |
| 10 | Capture substitution (`$1` -> actual values) | **Done** |
| 11 | Pattern learning system | **Done** |
| 12 | Indexed project memory (`/remember`) | **Done** |
| 13 | Dream consolidation (`/dream`) | **Done** |
| 14 | Persisted router stats across sessions | **Done** |
| 15 | Behavior versioning — auto-commit, corrections, resume | **Done** |
| 16 | Drift detection + auto-promotion to AGENTS.md | **Done** |
| 17 | Multi-agent branching/merging | **Done** |
| 18 | Audit system — event journal, reports, token accountability | **Done** |
| 19 | Community patterns (Bun, Rust, Go, Ruby) | **Done** |
| 20 | Auto-execute fixes (with approval) | **Done** |
| 21 | Semantic recall layer — local MiniLM embeddings over memory + learned patterns | **Done** |
| 22 | Confidential files and names kept away from untrusted models | **Done** (v3.1.1) |

---

## License

MIT License — See [LICENSE](LICENSE)

---

**Tokens are the new currency. CyxCode makes sure you don't waste them.**

**CyxCode** — *We automate the AI that automates us.*
