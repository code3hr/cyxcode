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
| The project, its own temporary folder, package downloads | Can be changed |
| Everything else on your computer | Can be read, not changed |
| The usual places for SSH and cloud keys, GitHub and npm sign-ins and browser data; CyxCode's own data | Not visible |
| Variables with names like `..._TOKEN` or `..._API_KEY` | Not visible |
| Git hooks and settings in `.git`, CyxCode's settings in the project | Cannot be changed |

Some commands need more, such as `git push`. The AI then asks you, with a reason, and you decide. To stop being asked for one kind of command, to open a folder, to show a hidden file, or to hide one more:

```json
{
  "sandbox": { "write": ["~/shared"], "read": ["~/.npmrc"], "hide": ["~/private"] },
  "permission": { "sandbox": { "*": "ask", "git push origin main": "allow" } }
}
```

Name the whole command rather than ending it with `*`: an allowed command runs with all your rights. If more is added to it, such as a second command or a file to write to, you are still asked.

- **Linux** needs the package `bubblewrap`. Some systems, such as Ubuntu 24.04, can block it until you allow it in AppArmor. CyxCode then asks before every command.
- **Windows** has no sandbox yet. If you switch it on there, CyxCode asks before every command instead.
- **CyxCode's server** (`cyxcode serve` and `cyxcode web`) needs a password in `CYXCODE_SERVER_PASSWORD`. Without one, a command could use the server to get out, so CyxCode asks before every command.
- Only your own settings count here. A project you download cannot switch the sandbox off or let commands out.
- It covers the commands the AI runs, not the ones you type yourself, and not MCP servers or plugins. Commands can still use the network unless you set `network` to `false`. They can then reach other programs that listen on your computer, and files in the project can be changed or sent. That includes scripts you run later yourself, such as those in `package.json` or in a hooks folder like `.husky`.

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

## Passwords and keys in the chat

*From version 3.3.0.* When you type a password or a key, an online model does not get it. It sees a stand-in such as `SECRET_1a2b3c4d5e`. If the model writes that into a file or a command, CyxCode puts the real value there, so "put this key in `.env`" still works. You need no setting for this. Models on your own computer get what you typed.

Once CyxCode knows a password, it hides it everywhere in that chat, also when the model reads it back from a file. If the real value can no longer be found, nothing is written and you are asked to type it again.

CyxCode recognises the usual key formats, `NAME_TOKEN=...` lines, and sentences such as "my password is ...". It cannot recognise everything: a password of plain letters, or one without a word like "password" near it, is sent. Short passwords and plain words such as `postgres` are only hidden where they are named. A command that uses the real value can also pass it on.

> **Your ideas are sent.** What you describe in a message goes to the model. Only the names on your list are replaced.

## What this is not

Rules stop what CyxCode can see. A command you approve runs with your own rights, and a program it starts can do what you can do. For code you do not trust, work in a container or a virtual machine.

## Look back

```bash
cyxcode watch recent
cyxcode watch alerts
cyxcode watch report
```
