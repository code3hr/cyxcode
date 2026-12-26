---
description: Remove needless AI-written code from this branch
---

Check the changes of this branch against the project's default branch, including uncommitted ones, and remove what a careful author would not have written:

- Comments that a human would not add or that do not fit the rest of the file
- Extra defensive checks or try/catch blocks that are unusual for that part of the code, especially on paths that are already validated
- Casts to `any` that only hide a type error
- Any other style that does not fit the file
- Unnecessary emoji

Do not change behavior. Report at the end in 1-3 sentences what you changed.

$ARGUMENTS
