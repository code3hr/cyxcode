---
title: When something goes wrong
short: Quick answers to the usual problems.
group: Reference
order: 13
more: docs/FAQ.md
---

## The command `cyxcode` is not found

Open a new terminal first. If that does not help, the folder is missing from your path. Add it:

```bash
export PATH="$HOME/.opencode/bin:$PATH"
```

To keep it, put that line in `~/.bashrc` or `~/.zshrc`.

## My Mac says the app cannot be checked

The Mac version is not registered with Apple yet, so macOS can warn about a file you downloaded in a browser. The install command on [Get started](/docs/start) avoids this.

## No model answers

- Type `/connect`. Without a connected provider there is nothing to answer.
- Type `/models` and choose another model. Some appear in the list although your account may not use them.
- "429" means the provider says you reached a limit. Wait, or choose another model.
- "OpenCode Zen" needs your own Zen key.

## My local model stops halfway or ignores tools

Give it more room: at least 16,000 tokens of context. In Ollama and LM Studio this is a setting of the model. If it still ignores tools, choose a larger model that supports them.

## It keeps making the same mistake

Say what you want as a rule: "Always run the tests with Bun." CyxCode asks to save it, and later sessions follow it. If an old rule is in the way, ask CyxCode to remove it, or delete its file in the `history/corrections` folder inside `.cyxcode` or `.opencode`.

## The dashboard does not open

It exists only while CyxCode runs. Start it with `cyxcode web --port 4096` and open `http://127.0.0.1:4096/dashboard/`. If the port is taken, choose another number.

## It asks too often, or not often enough

Change the [permissions](/docs/settings) or add a [rule](/docs/rules).

## Something else

Collect the details with:

```bash
cyxcode debug paths
```

It shows where the log files are. Then [open an issue](https://github.com/code3hr/cyxcode/issues). Read a log before you share it, and take out names and keys.
