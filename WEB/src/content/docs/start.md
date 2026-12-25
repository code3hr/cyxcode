---
title: Get started
short: Install CyxCode, connect a model and have your first chat.
group: Basics
order: 1
more: README.md
---

## Install

On macOS, Linux, or Windows with Git Bash or WSL, run this in a terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/code3hr/cyxcode/HEAD/install | bash
```

It puts the `cyxcode` program in `~/.opencode/bin` and adds that folder to your path. Open a new terminal afterwards.

On Windows without Git Bash, download the Windows archive from [the releases page](https://github.com/code3hr/cyxcode/releases/latest), extract it and run `cyxcode.exe`.

## Connect a model

CyxCode does not come with a model of its own. You bring an account you already have, an API key, or a model that runs on your computer.

1. Open a terminal in your project and type `cyxcode`.
2. Type `/connect` and pick your provider.
3. Type `/models` and pick a model.

[Models](/docs/models) explains the choices, including the free ones.

## Say what you need

There are no commands to learn first. Write the way you would to a colleague:

```text
Read this project's README and explain how it is built. Don't change anything yet.
```

```text
The order totals are one cent off. Find out why, fix it, and run the tests.
```

CyxCode reads your files, makes changes, runs commands and tells you what it did. When it learns something worth keeping about your project, it saves it for next time. See [Memory](/docs/memory).

## Update

Type `/update` inside CyxCode, or run this in a terminal:

```bash
cyxcode upgrade
```

## Remove it

See what would be removed, then remove it:

```bash
cyxcode uninstall --dry-run
cyxcode uninstall
```

Add `--keep-config` or `--keep-data` to keep your settings or your sessions.
