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

## Keep commands inside the project

*From version 3.3.0, on Linux and macOS. New, and off until you switch it on.*

With the sandbox on, the system itself stops a command that the AI runs from changing anything outside your project. It does not depend on the AI behaving well. Put this in `~/.config/cyxcode/config.json` and restart CyxCode:

```json
{
  "sandbox": true
}
```

| A command | In the sandbox |
| --- | --- |
| The project, temporary files, package downloads | Can be changed |
| Everything else on your computer | Can be read, not changed |
| SSH and cloud keys, GitHub sign-in, browser data, CyxCode's own data | Not visible |
| Variables with names like `..._TOKEN` or `..._API_KEY` | Not visible |
| Git hooks, git settings, CyxCode's settings in the project | Cannot be changed |

Some commands need more, such as `git push`. The AI then asks you, with a reason, and you decide. To stop being asked for one kind of command, or to open a folder:

```json
{
  "sandbox": { "write": ["~/shared"], "network": true },
  "permission": { "sandbox": { "*": "ask", "git push *": "allow" } }
}
```

- **Linux** needs the package `bubblewrap`. Some systems, such as Ubuntu 24.04, can block it until you allow it in AppArmor. CyxCode then asks before every command.
- **Windows** has no sandbox yet. If you switch it on there, CyxCode asks before every command instead.
- Only your own settings count here. A project you download cannot switch the sandbox off or let commands out.
- It covers the commands the AI runs, not the ones you type yourself, and not MCP servers or plugins. Commands can still use the network unless you set `network` to `false`, and files in the project itself can be changed or sent.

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
