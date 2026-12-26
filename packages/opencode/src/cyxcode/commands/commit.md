---
description: Commit the changes and push them
subtask: true
---

Commit and push.

- Follow the style of this project's recent commit messages, listed below.
- Say why the change was made from a user's point of view, not only what was edited. Be specific: no messages like "improved experience".
- Leave out files that look like secrets or generated output, and say so.
- If there are conflicts, do not fix them. Tell the user.

$ARGUMENTS

## Recent commits

!`git log --oneline -10`

## git diff

!`git diff`

## git diff --cached

!`git diff --cached`

## git status --short

!`git status --short`
