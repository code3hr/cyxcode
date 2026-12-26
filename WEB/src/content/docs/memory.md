---
title: Memory
short: What CyxCode keeps between sessions, and how you stay in charge of it.
group: Everyday use
order: 4
more: docs/STATE-VERSIONING.md
---

## You only have to talk

Tell CyxCode something once and it can use it next time:

```text
Always use Bun in this project, never npm.
```

```text
Remember that the staging key expires in March.
```

From version 3.2.2, CyxCode also saves useful things by itself while it works. There are three kinds:

| Kind | Example | Does it ask first? |
| --- | --- | --- |
| Memory | Why totals are rounded once, at the end | No |
| Rule | Always use Bun | Yes |
| Fix | This error is solved by that command | Yes |

Rules and fixes steer every later session, so you confirm them. A memory is only a note.

All of this belongs to one project. From version 3.5.0 you can add "in every project" to a request, and CyxCode keeps it for all of them, after asking you.

## Errors it already knows

When a command fails, CyxCode first checks the errors it knows on your computer: about 150 are built in, and the ones it learned with you are added. If one matches, the fix is known and the model does not have to work it out again.

## See and delete what is kept

Open **Knowledge → Memory** in the [dashboard](/docs/dashboard) to read, search and delete memories, and to set how private each one is:

| Setting | Meaning |
| --- | --- |
| Public | Any chat may use it |
| Private | Chats in this project may use it |
| Sensitive | Encrypted on your computer; CyxCode asks before a chat uses it |
| Never sent | Encrypted on your computer and never given to a model |

Everything is stored as files inside your project, in `.cyxcode` or `.opencode`.

## Make it ask more, or less

By default only rules and fixes ask. To be asked every time, add this to `opencode.json`:

```json
{
  "permission": { "remember": { "*": "ask" } }
}
```

Use `"deny"` instead of `"ask"` to turn this kind of saving off.

## By hand

You do not need these, but they exist: `/remember` saves a note and `/correct` saves a rule, `/learn-patterns` reviews errors that could be learned, and `/dream` tidies up what has been collected. From version 3.5.0, `--global` after `/remember` or `/correct` keeps it for every project.
