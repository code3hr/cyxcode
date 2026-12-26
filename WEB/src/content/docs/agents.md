---
title: Agents
short: Helpers with their own job, model and limits.
group: Reference
order: 10
more: docs/USAGE.md
---

An agent is the AI with a certain job. CyxCode has four, and you can add your own.

| Agent | What it is for |
| --- | --- |
| Build | The normal one. It reads, changes and runs things |
| Plan | Looks and thinks, but does not edit your files |
| General | Does a separate piece of work for the main agent |
| Explore | Finds things in a large project quickly |

Press **Tab** to switch between Build and Plan. The main agent calls the other two when they help. To call one yourself, write its name in the chat:

```text
@explore where do we check if a user is signed in?
```

## Make your own

Save a Markdown file in `.cyxcode/agent` (`.opencode/agent` works too), or in `~/.config/cyxcode/agent` for all your projects. A file named `review.md` becomes the agent `review`:

```markdown
---
description: Reviews code for mistakes
mode: subagent
permission:
  edit: deny
  bash: ask
---

Look for mistakes, missing checks and unclear names. Explain each one in a sentence. Do not change anything.
```

The text below the lines is what the agent is told. Say in `description` when it should be used, because the main agent reads that to decide.

Or run `cyxcode agent create` and describe what you need.

## What you can set

| Setting | What it does |
| --- | --- |
| `description` | When to use this agent |
| `mode` | `primary`: you choose it with Tab. `subagent`: other agents call it, or you with `@` |
| `model` | Its own model, as `provider/model`. A small model is often enough for searching |
| `permission` | What it may do, the same way as in [Settings](/docs/settings) |
| `steps` | How many rounds it may work before it must answer |
| `disable` | `true` switches it off |

The same settings work for the four agents above, under `agent` in your settings file:

```json
{
  "agent": {
    "explore": {
      "model": "anthropic/claude-haiku-4-5"
    }
  }
}
```
