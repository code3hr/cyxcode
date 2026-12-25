---
title: On GitHub
short: Ask for a change in an issue or pull request, and get it back there.
group: Reference
order: 11
more: github/README.md
---

> This needs version 3.2.4 or later. It is new: try it in a small repository first.

## What it does

Write a comment that starts with `/cyxcode`:

```text
/cyxcode explain this issue
```

```text
/cyxcode fix this
```

CyxCode reads the conversation and answers in the same place. If it changes files, it opens a pull request, or adds to the one you wrote in. It runs on GitHub's own machines, so your computer can be off.

## Set it up

In your repository, run:

```bash
cyxcode github install
```

It adds a workflow file and names the key to add. Then:

1. Open **Settings → Secrets and variables → Actions** on GitHub.
2. Add your provider's API key as a repository secret, under the name shown.
3. Commit the workflow file.

There is no app to install on GitHub. Your provider bills the model use, and GitHub counts the minutes.

## Who can use it

Only people who can write to the repository should be able to start it, because anyone who can spends your key. The workflow in [CyxCode's own repository](https://github.com/code3hr/cyxcode/blob/dev/.github/workflows/cyxcode.yml) is a careful example: it checks who wrote the comment, refuses pull requests from forks, and gives the agent no shell and no web access.
