---
title: Working in the chat
short: Ask, stop, undo, and pick up yesterday's work.
group: Basics
order: 2
more: docs/USAGE.md
---

## Build or plan

CyxCode has two ways of working. Press **Tab** to switch.

| Mode | What it does |
| --- | --- |
| Build | Reads, changes files and runs commands |
| Plan | Reads and thinks, but does not edit your files |

Plan is a good start for a large change: agree on the approach first, then switch to Build and say "go ahead".

## Useful keys

| Key | What it does |
| --- | --- |
| `Tab` | Switch between Build and Plan |
| `Esc` | Stop the answer |
| `Ctrl+P` | Show everything you can do |
| `Ctrl+T` | Change how long the model thinks, if it can |
| `@` | Add a file from your project to the message |
| `!` | Run a command yourself, without a model |
| `/` | Show the commands |

With `!`, a failing command is checked against the errors CyxCode knows. If it knows the fix, you see it at once and no model is used.

## Undo

`/undo` takes back your last message and the file changes that came from it. `/redo` brings them back. This works in projects that use Git.

## Go back to earlier work

| Command | What it does |
| --- | --- |
| `/sessions` | Open an earlier conversation |
| `/resume` | Continue where you stopped |
| `/new` | Start a fresh one |
| `/compact` | Shorten a long conversation and keep going |

A new conversation still knows what CyxCode saved about the project. Starting fresh for a new subject keeps answers quick and cheap.

## In the browser

Prefer a window to a terminal? This opens the same chat in your browser:

```bash
cyxcode web
```

## One question, no conversation

For scripts, or a quick answer:

```bash
cyxcode run "Which tests cover the login page?"
```
