---
title: Commands
short: Everything you can type, for when you prefer to do it by hand.
group: Reference
order: 9
more: docs/USAGE.md
---

You can do all of your work by chatting. This page is for looking things up.

## In the chat

| Command | What it does |
| --- | --- |
| `/connect` | Connect a provider |
| `/models` | Choose a model |
| `/new` | Start a new conversation |
| `/sessions` | Open an earlier one |
| `/resume` | Continue where you stopped |
| `/history` | Browse what CyxCode saved over time |
| `/compact` | Shorten a long conversation |
| `/undo`, `/redo` | Take back a message and its changes, or bring them back |
| `/rename`, `/fork` | Rename a conversation, or branch off from it |
| `/copy`, `/export` | Copy or save the conversation |
| `/review` | Review your changes, a commit, a branch or a pull request |
| `/init` | Write instructions about the project in `AGENTS.md` |
| `/cyxinit` | Create the project's CyxCode folder |
| `/status` | Show connections and their state |
| `/themes` | Change the colours |
| `/update` | Check for a new version |
| `/help`, `/exit` | Get help, or leave |

For everyday work: `/commit`, `/changelog`, `/diagnose`, `/issues`, `/spellcheck` and `/rmslop`, which removes needless AI-written code. They use the model you chose.

For what is learned: `/remember`, `/correct`, `/learn-patterns` and `/dream`. See [Memory](/docs/memory).

## In the terminal

| Command | What it does |
| --- | --- |
| `cyxcode` | Start in this folder |
| `cyxcode web` | Start in the browser |
| `cyxcode serve` | Start without a window, for other programs |
| `cyxcode attach <address>` | Join one that is already running |
| `cyxcode run "…"` | Ask one thing and stop |
| `cyxcode run -c "…"` | The same, continuing the last conversation |
| `cyxcode models` | List the models |
| `cyxcode providers` | Manage connections |
| `cyxcode session list` | List conversations |
| `cyxcode stats` | Tokens and cost |
| `cyxcode pr <number>` | Fetch a pull request and start on it |
| `cyxcode wiki` | Work with project notes |
| `cyxcode watch` | See activity and rules |
| `cyxcode community` | Add packs of known errors made by others |
| `cyxcode mcp` | Connect extra tools and documents |
| `cyxcode github install` | Set up [CyxCode on GitHub](/docs/github) |
| `cyxcode upgrade` | Update |
| `cyxcode uninstall` | Remove |

Add `--help` to any of them for the details.

## Make your own

Save a prompt you use often as a Markdown file in `.cyxcode/command` (`.opencode/command` works too). A file named `release.md` becomes `/release`:

```markdown
---
description: Prepare a release
---

Update the changelog for version $ARGUMENTS, run the tests, and show me the result before you commit.
```
