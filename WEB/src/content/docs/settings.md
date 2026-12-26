---
title: Settings
short: Where settings live, and the ones people change most.
group: Reference
order: 11
more: docs/USAGE.md
---

## Where they live

| For | File |
| --- | --- |
| All your projects | `~/.config/cyxcode/config.json` |
| One project | `opencode.json` in the project folder |

On Windows, `~` is your user folder, such as `C:\Users\you`. A project's settings win over your own. The file name `opencode.json` is kept so that projects made with OpenCode work as they are.

Start the file with this line and most editors will suggest and check settings as you type:

```json
{
  "$schema": "https://cyxcode.cyxwiz.ai/config.json"
}
```

## Common settings

| Setting | What it does |
| --- | --- |
| `model` | The model to start with, as `provider/model` |
| `small_model` | A cheaper model for titles and other small jobs |
| `provider` | Extra providers, such as a [model on your computer](/docs/models) |
| `enabled_providers` | Use only these providers |
| `disabled_providers` | Hide these providers |
| `permission` | What to allow, ask or deny |
| `sandbox` | `true` keeps the AI's commands [inside the project](/docs/rules) |
| `autoupdate` | `true`, `false` or `"notify"` |
| `snapshot` | `false` turns off the copies that `/undo` needs |
| `server` | Port, address, name and password of the web version |

## Permissions

Most actions run without asking. To be asked before every command and every change:

```json
{
  "permission": {
    "bash": "ask",
    "edit": "ask"
  }
}
```

You can be more precise. Later lines win:

```json
{
  "permission": {
    "bash": {
      "*": "ask",
      "git status*": "allow",
      "rm *": "deny"
    }
  }
}
```

[Rules](/docs/rules) work next to these, and also cover addresses and file locations.

## Colours

Type `/themes` in the terminal and pick one. CyxCode remembers it. `system` follows the colours of your terminal.

To fix one theme, put this in `~/.config/cyxcode/tui.json`:

```json
{
  "$schema": "https://cyxcode.cyxwiz.ai/tui.json",
  "theme": "tokyonight"
}
```

You can also make your own. Save it as a `.json` file in `~/.config/cyxcode/themes`, or in `.opencode/themes` for one project, and start it with `"$schema": "https://cyxcode.cyxwiz.ai/theme.json"` so that your editor can help.

## Environment variables

| Variable | What it does |
| --- | --- |
| `CYXCODE_CONFIG` | Use this settings file as well |
| `CYXCODE_SERVER_PASSWORD` | Password for the web version |
| `CYXCODE_SERVER_USERNAME` | Name for the web version. If not set, it is `cyxcode` from version 3.5.0 and `opencode` before |
| `CYXCODE_DISABLE_AUTOUPDATE` | Do not update automatically |
| `CYXCODE_DISABLE_MODELS_FETCH` | Do not fetch the list of models |
| `CYXCODE_DISABLE_PATTERN_MATCHING` | Do not check errors against known fixes |
| `CYXCODE_GIT_BASH_PATH` | Where Git Bash is, on Windows |

Set one to `1` to switch it on.
