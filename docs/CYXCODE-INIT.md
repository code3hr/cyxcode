# CyxCode Init & Directory Structure

*Like `git init` — but for AI state.*

## Status: Implemented

The `.cyxcode` directory system is now implemented. Run `cyxcode init` to create the directory structure. See [USAGE.md](USAGE.md) for user-facing documentation.

---

## The Idea

Just like `git init` creates `.git/` to track code, `cyxcode init` creates `.cyxcode/` to track AI state.

```bash
cd /projects/webapp
cyxcode init
# Creates .cyxcode/ directory with:
#   history/       — state versioning (commits, corrections, HEAD)
#   memory/        — project memories
#   patterns/      — learned patterns
#   config.json    — project config
```

---

## Three Tiers

| Tier | Location | Scope | What lives here |
|------|----------|-------|-----------------|
| **Project** | `.cyxcode/` in project root | This project only | Project memories, project corrections, state commits, learned patterns |
| **Global** | `~/.cyxcode/` in home dir | All projects on this machine | Global corrections ("always use bun"), global memories, global learned patterns |
| **Community** | `~/.cyxcode/community/` | All projects on this machine | Pattern packs for Bun, Go, Ruby and Rust, and the ones you add |

### How they layer

```
CyxCode starts in /projects/webapp:

1. Load the built-in patterns and the COMMUNITY packs
2. Load GLOBAL state (from ~/.cyxcode/)
   - Global corrections ("always use bun, not npm")
   - Global memories ("this machine needs the baseline build of Bun")
   - Learned patterns in ~/.cyxcode/patterns/learned.json
3. Load PROJECT state (from .cyxcode/)
   - Project corrections ("use tailwind here")
   - Project memories ("auth.ts uses bcrypt")
   - Project learned patterns
   - State versioning (HEAD, commits, changelog)

Priority: Project > Global > Community
```

---

## Directory Structure

### Project Level (`.cyxcode/`)

```
.cyxcode/
├── config.json              # Project config (providers, models, etc.)
├── history/
│   ├── HEAD.json            # Latest commit pointer
│   ├── commits/             # Content-hashed state snapshots
│   │   ├── a7f3b2.json
│   │   └── c4e1d8.json
│   ├── corrections/         # Project-specific behavioral rules
│   │   └── use-tailwind.json
│   └── changelog.json       # Event log
├── memory/
│   ├── index.json           # Memory index with tags
│   └── auth-jwt.md          # Individual memories
├── patterns/
│   └── learned.json         # Learned patterns (pending + approved)
├── stats.json               # Router stats for this project
├── agent/                   # Custom agents
├── command/                 # Custom commands
└── .gitignore               # Ignore history/ (private), keep rest
```

### Global Level (`~/.cyxcode/`)

```
~/.cyxcode/
├── config.json              # Global config (API keys, default model)
├── corrections/             # Global behavioral rules
│   ├── use-bun.json         # "always use bun, not npm"
│   └── concise.json         # "keep responses under 3 lines"
├── memory/
│   ├── index.json
│   └── bun-avx2.md          # "this machine needs baseline bun"
├── patterns/
│   └── learned.json         # Global learned patterns
├── community/               # Community pattern packs
│   ├── bun-errors.json
│   └── rust-cargo.json
└── stats.json               # Aggregate stats across all projects
```

---

## `cyxcode init`

```bash
$ cd /projects/webapp
$ cyxcode init

Initializing CyxCode...
  Created .cyxcode/config.json
  Created .cyxcode/history/commits/
  Created .cyxcode/history/corrections/
  Created .cyxcode/memory/
  Created .cyxcode/wiki/
  Created .cyxcode/codegraph/
  Created .cyxcode/patterns/
  Created .cyxcode/skills/
  Created .cyxcode/agent/
  Created .cyxcode/command/
  Added .cyxcode/history/ to .gitignore

CyxCode initialized. Ready to track AI state.

Tips:
  /correct <rule>     — Save a rule for how CyxCode should work
  /remember <info>    — Save a project memory
  /dream              — Consolidate memories and patterns
  /resume             — Show latest recovery state
```

### What `init` does:

1. Creates `.cyxcode/` directory structure
2. Creates `config.json` with the project type and the date (it holds no settings; those are in `opencode.json`)
3. Creates empty `history/`, `memory/`, `patterns/` dirs
4. Adds `.cyxcode/history/` to `.gitignore` (private state)
5. Detects project type (package.json → node, Cargo.toml → rust, etc.)
6. Copies what CyxCode kept in `.opencode/`, if there is any

Rules for every project are not copied: they are read from `~/.cyxcode/corrections/` in each session, so changing one changes it everywhere.

### Without `init`:

CyxCode still works without `init` — state saves to `.opencode/` (current behavior). `init` is for users who want the full `.cyxcode` experience with proper structure.

---

## Commands with `--global` Flag

```bash
# Project-local (default)
/correct use tailwind for styling
/remember auth.ts uses bcrypt at line 50

# Global (applies to ALL projects)
/correct --global always use bun, not npm
/remember --global this machine needs the baseline build of Bun
```

### How global corrections work:

```
User runs: /correct --global always use bun
  → CyxCode asks before it saves for every project
  → Saved to ~/.cyxcode/corrections/always-use-bun.json
  → Loaded in EVERY project on this machine
  → Higher priority than project corrections? No — project overrides global

User runs: /correct use npm for this legacy project
  → Saved to .cyxcode/history/corrections/use-npm.json
  → Only in THIS project
  → Overrides the global "use bun" for this project only
```

---

## Community Patterns

```
~/.cyxcode/community/
  bun-errors.json          # Bun-specific error patterns
  rust-cargo.json          # Rust/Cargo error patterns
  python-poetry.json       # Poetry-specific patterns
```

### Installing community patterns:

```bash
cyxcode community install ./my-patterns.json          # a file or an https address
cyxcode community list
cyxcode community remove my-patterns
cyxcode community validate ./my-patterns.json         # check a pack before you share it
```

### Community pattern format:

```json
{
  "name": "bun-errors",
  "version": "1.0.0",
  "author": "community",
  "patterns": [
    {
      "id": "bun-registry-404",
      "regex": "error: GET https://registry\\.npmjs\\.org/\\S+ - 404",
      "category": "bun",
      "description": "Package not found in npm registry",
      "fixes": [
        { "id": "check-name", "description": "Check package name for typos", "priority": 1 }
      ]
    }
  ]
}
```

---

## Migration from Current System

```
Before (.opencode/):            After (.cyxcode/):
.opencode/memory/         →    .cyxcode/memory/
.opencode/history/        →    .cyxcode/history/
.opencode/cyxcode-learned.json → .cyxcode/patterns/learned.json
.opencode/cyxcode-stats.json   → .cyxcode/stats.json
.opencode/command/        →    .cyxcode/command/
.opencode/agent/          →    .cyxcode/agent/
```

This is automatic: `cyxcode init` finds `.opencode/` and copies these files to `.cyxcode/`. The originals stay. `--no-migrate` skips it.

---

## Loading Order at Startup

```
1. Built-in patterns
2. Community patterns (from ~/.cyxcode/community/)
3. Global learned patterns (from ~/.cyxcode/patterns/learned.json)
4. Global corrections (from ~/.cyxcode/corrections/)
5. Global memories (from ~/.cyxcode/memory/)
6. Project learned patterns (from .cyxcode/patterns/learned.json)
7. Project corrections (from .cyxcode/history/corrections/)
8. Project memories (from .cyxcode/memory/)
9. Project HEAD commit (from .cyxcode/history/HEAD.json)

System prompt order:
  [environment] → [skills] → [global corrections] → [project corrections]
  → [resume context] → [AGENTS.md] → [global memories] → [project memories]
```

---

## Implementation Notes

Implemented after state versioning phases 5-7 stabilized. Key files:

| File | Purpose |
|------|---------|
| `packages/opencode/src/cyxcode/paths.ts` | Centralized path resolution (replaces 4 duplicated walk-up implementations) |
| `packages/opencode/src/cyxcode/cyxinit.ts` | Creates the folders, for `cyxcode init` and `/cyxinit` |
| `packages/opencode/src/cli/cmd/init.ts` | `cyxcode init` CLI command |
| `packages/opencode/src/cyxcode/migration.ts` | Copy-based migration from `.opencode/` |
| `packages/opencode/src/cyxcode/community.ts` | Community pattern pack loader |

Backward compatible — without `cyxcode init`, all paths resolve to `.opencode/` (zero behavior change).
