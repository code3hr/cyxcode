---
title: Rules and privacy
short: Decide what the agent may touch, and what never reaches a model.
group: Safety
order: 7
more: docs/USAGE.md
---

CyxWatch is the part of CyxCode that records what the agent does and stops what you do not allow.

## What is blocked from the start

- Private keys, such as those in `.ssh`
- Passwords saved in Chrome, Edge and Firefox
- The internal address where cloud servers keep their keys

CyxCode asks before it reads a `.env` file, before it opens files outside your project, and before a very large upload.

## Add your own rule

Open **Watch → Rules** in the [dashboard](/docs/dashboard) and press **Add a rule**. Say what it covers (files, commands or addresses) and what should happen:

| Choice | Meaning |
| --- | --- |
| Allowed | Carry on |
| Warned | Carry on, and flag it |
| Needs approval | Ask me first |
| Blocked | Never |

Rules are read from top to bottom and the first match counts.

## Keep files and names confidential

Some files should never reach a hosted model. List them once per project:

```bash
cyxcode watch protect docs/ideas src/engine --term "Project Falcon"
```

The files are refused, their lines are removed if they turn up some other way, and the name is replaced by a placeholder. Models on your own computer may still see them. Without arguments, the command shows what is protected.

To allow only certain models in a project:

```bash
cyxcode watch protect --allow "anthropic/*"
```

> **What you type yourself is sent.** Only the names on your list are replaced in your own messages. Do not paste a password or a key into the chat.

## What this is not

Rules stop what CyxCode can see. A command you approve runs with your own rights, and a program it starts can do what you can do. For code you do not trust, work in a container or a virtual machine.

## Look back

```bash
cyxcode watch recent
cyxcode watch alerts
cyxcode watch report
```
