# CyxCode FAQ

Community questions and honest answers.

---

## Table of Contents

- [Problem & Value](#problem--value)
- [Fork vs Plugin](#fork-vs-plugin)
- [Maintenance & Sustainability](#maintenance--sustainability)
- [Testing & Quality](#testing--quality)
- [Technical Approach](#technical-approach)

---

## Problem & Value

### Q: You're solving a problem that doesn't exist. Missing python? You deal with that once on first run.

**A:** You're right that one-time installation errors aren't the main value. Those are setup issues you hit once per machine. The real ROI comes from **recurring errors across projects and context resets**:

- Git conflicts and push rejections (happen constantly)
- TypeScript/ESLint errors with known fixes
- Docker container failures
- Test failures with common solutions
- Build errors that repeat across projects

The pattern library isn't about "missing python" — it's about the errors that keep coming back. Every time Claude's context resets, it forgets how to fix that ESLint rule. CyxCode remembers.

That said, you've identified the bigger problem: **context management**. Repository exploration eating thousands of tokens per task is painful. We're working on this with the memory system (selective loading based on relevance) and dream consolidation (offline processing to avoid runtime bloat). But it's early.

### Q: Biggest issue is having to explore the repository all the time. Memory solutions I've tested fill context with irrelevant tokens.

**A:** Exactly. Most "memory" implementations dump everything into context. That's worse than no memory.

CyxCode's memory system is designed differently:
- **Small indexed files** (1-5 lines each) instead of monolithic memory dumps
- **Tag-based relevance matching** — only loads memories that match current keywords
- **Max 2000 chars loaded** — hard cap to prevent context bloat
- **Access tracking + pruning** — unused memories get removed after 30 days

The dream system processes patterns and memories offline (on startup, no tokens) to keep runtime lean.

Is it solved? No. Code embeddings for automatic relevant context retrieval is the right direction. If you have implementations worth looking at, we'd love to hear about them.

---

## Fork vs Plugin

### Q: Why not a plugin? Will you maintain all OpenCode changes forever?

**A:** OpenCode's plugins are a good way to add tools, react to events and send notifications, and CyxCode supports them. When a feature can be a plugin, it should be one. These parts cannot:

1. **What reaches a model.** Confidential files, names and secrets are removed from the finished request. A plugin cannot guarantee that nothing goes around it.
2. **What the agent may touch.** CyxWatch sits in the shared code that opens files, starts programs and connects to addresses, so direct calls are covered too.
3. **Shell mode (`!`).** It runs a command without a model, and recognises its errors, in the place where commands are run.
4. **Memory across sessions.** Memory, recall, corrections and saved state take part in starting a session, building the prompt and shortening a long conversation.
5. **The product around it.** The dashboard, the security tools and the project's own rules.

A program wrapped around OpenCode has the same limits: it sees what you type and what is printed, not what is read, remembered or sent in between.

We do not merge everything from OpenCode. We follow its releases and carry over the fixes that matter; [UPSTREAM-AUDIT.md](UPSTREAM-AUDIT.md) records what was taken and why. If OpenCode adds hooks for these points, more of CyxCode can become a plugin.

### Q: Why not contribute to the main project?

**A:** We'd love to. But CyxCode's approach is opinionated:

- **Known errors first** — a failed command is checked against what is already known before the model works on it
- **Shell mode** — run a command without a model
- **Learning** — what one session finds out is there for the next

These aren't bug fixes or incremental features. They're architectural changes to how the tool processes commands. The OpenCode team may have different priorities or philosophies.

If they're interested in upstreaming any of this, we're open to it. But we're not going to push architectural changes they didn't ask for.

---

## Maintenance & Sustainability

### Q: Do you know how hard it is to maintain an OSS project? You should have a plan for structure and longevity.

**A:** You're right, and this is a fair concern. Here's our approach:

**Upstream sync strategy:**
- Internal directory structure stays `opencode` intentionally (see README "Note on Naming")
- This keeps fixes from OpenCode easy to carry over
- We rebranded CLI, TUI, config, and docs — not internal paths

**What we maintain:**
- the CyxCode-specific runtime surface under `packages/opencode/src/cyxcode/`
- the matching tests under `packages/opencode/test/cyxcode/`
- the docs and release metadata that describe CyxCode behavior
- the smallest possible number of upstream-facing integration points

**What we don't touch:**
- broad upstream rewrites
- compatibility internals that would break existing paths or state
- docs that are already in sync with the code
- the upstream sync boundary unless a CyxCode feature depends on it

The fork surface is intentionally small. We add, we don't rewrite.

### Q: Many small frameworks die with AI. Big conventional frameworks survive.

**A:** True. We're not trying to be a framework. CyxCode is a thin layer on top of OpenCode that:

1. Intercepts known errors (patterns)
2. Learns new patterns from AI
3. Persists project memory

If OpenCode adds these capabilities natively, CyxCode becomes unnecessary. That's fine — the goal is the capability, not the project.

### Q: What if I run everything in Docker and block the agent from installing on my base machine?

**A:** The pattern system is environment-agnostic. It matches error strings, not execution contexts.

If your Docker-based workflow produces `npm ERR! 404`, CyxCode matches it the same way. The fix suggestion might be `npm install X` — you'd run that inside your container.

The patterns don't know or care where commands execute. They're regex against error output. The [`sandbox` setting](https://cyxcode.cyxwiz.ai/docs/rules) controls what a command can reach.

---

## Testing & Quality

### Q: Where are the tests, and how do you make sure features don't break each other?

**A:** In `packages/opencode/test/`, with CyxCode's own parts in `test/cyxcode/`, `test/memory/`, `test/governance/` and `test/pentest/`:

```bash
cd packages/opencode && bun test test/cyxcode/
```

All of them run on Linux and Windows for every push, together with browser tests for the web app. After a release, a separate check downloads it and starts it on five systems. See [TEST.md](TEST.md).

---

## Technical Approach

### Q: Is your regex smart enough to identify Docker contexts or see rules?

**A:** The patterns match error strings, not execution contexts. They don't know if you're in Docker, a VM, or bare metal.

What you can do:
- Configure patterns to suggest Docker-appropriate fixes
- Add patterns specific to containerized errors
- The learning system will capture Docker-specific errors when they occur

The fix suggestions are text — you control how/where they execute.

### Q: The error interception approach is clever. But the more patterns you add, the more merge conflicts on upstream pulls.

**A:** Patterns are isolated. They live in:
- `packages/opencode/src/cyxcode/skills/` and `packages/opencode/src/cyxcode/community-packs/`
- `.cyxcode/patterns/learned.json` for the current state, with `.opencode/cyxcode-learned.json` still supported as the legacy path

These files don't exist in upstream OpenCode. Pattern additions stay isolated from most upstream churn.

The only merge-sensitive code is:
- `packages/opencode/src/cyxcode/router.ts` (skill orchestration)
- `packages/opencode/src/session/prompt.ts` (hands the known fix to the model)
- `packages/opencode/src/cli/cmd/tui/app.tsx` and the bash/tool result path where CyxCode attaches runtime hooks

Those are the files to inspect first when upstream sync work touches CyxCode behavior.

---

## Still Have Questions?

Open an issue at [github.com/code3hr/cyxcode/issues](https://github.com/code3hr/cyxcode/issues) or check the [docs](../docs/).

---

*"Tokens are the new currency. CyxCode makes sure you don't waste them."*
