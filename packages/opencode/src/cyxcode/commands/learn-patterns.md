---
description: Review and approve learned CyxCode patterns
---

Find the project's learned patterns file. Look in the project root and use the first one that exists:

1. `.cyxcode/patterns/learned.json`
2. `.opencode/cyxcode-learned.json` (older projects)

If the file doesn't exist or has no pending entries, say "No pending patterns to review."

Otherwise, show the user all **pending** patterns as a numbered list. For each:
1. **Error** (first 100 chars of errorOutput)
2. **Regex**: the generated regex
3. **Fix**: the suggested fix command or description (`$1` stands for the first captured name)
4. **Learned from**: the failed command

Point out any pattern whose regex looks broad enough to match unrelated errors, or whose fix deletes data.

Then ask the user which patterns to:
- **Approve** (move from pending to approved — active from the next failed command)
- **Reject** (remove from pending)
- **Skip** (leave as pending for later)

Update the JSON file by moving the `generatedPattern` of each approved entry from the `pending` array to the `approved` array, and removing rejected entries.

After updating, summarize what was approved/rejected.

$ARGUMENTS
