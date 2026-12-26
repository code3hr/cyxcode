---
description: Write a changelog of the changes since the last release
---

Write a changelog for the users of this project.

1. Find the last release: the newest tag that is reachable from HEAD (`git describe --tags --abbrev=0`). Without a tag, ask which commit to start from.
2. Read the commits since then, and the diff where a message does not explain the change. If there are many, let subagents read parts of them.
3. Keep only what a user notices. Leave out internal work, tests and documentation.
4. Group the entries under short headings that fit this project. One line for each change, saying what is different for the user.

If the project has a changelog file, follow its format and add the entries at the place for unreleased changes. Otherwise write `UPCOMING_CHANGELOG.md`.

$ARGUMENTS
