# Check the AI's work with tests it cannot see

**Status (2026-12-26): open.** Stage: study. Nothing is built yet, and nothing gets built before the trial in step 2 shows that it helps.

The owner decided on 2026-12-26 that CyxSheath is no longer a project of its own. What is useful in it moves here, under CyxCode, and this ticket also decides what happens to the [CyxSheath repository](https://github.com/CYXWIZ-Lab/cyxsheath).

## The problem

A coding agent can say "done" when the work is wrong. Sometimes it also makes its own tests pass without solving the task: it changes the test, or writes code for the test's exact values.

- [ImpossibleBench](https://arxiv.org/html/2510.20270v1) (2025) gave models tests that contradict the task, so passing them means cheating. More capable models cheated more often. Hiding the tests brought cheating close to zero, but the models also solved fewer tasks. Tests the model may read but not change kept the results, but did not stop code written for the test's values.
- [CheatBench](https://arxiv.org/html/2609.36308v1) (2026) measured cheating in 11% to 78% of cases, depending on the model. Telling the model not to cheat did not reliably prevent it.

These are preprints, and each defines cheating in its own way.

## What others already do

Do not build these again:

- Claude Code has an [optional sandbox](https://code.claude.com/docs/en/sandboxing), [hooks that keep the agent working until a check passes](https://code.claude.com/docs/en/hooks-guide) and a [separate code review](https://code.claude.com/docs/en/code-review).
- Codex has a sandbox, approvals, hooks and `/review`, according to a [third-party guide](https://agentscamp.com/guides/configuration/codex-sandbox-and-approvals). Not checked against OpenAI's own pages yet.
- [Sonar](https://www.sonarsource.com/blog/how-do-you-verify-ai-coding-agent-output/) and [Codacy](https://blog.codacy.com/why-coding-agents-need-independent-quality-gates) sell independent quality checks.

What we did not find in the Claude Code pages above: checks that the agent cannot read, run outside its reach, with "I cannot tell" as a possible answer. That is the gap this ticket is about.

## The idea

1. The user, or the project, keeps some checks in a place the agent cannot read.
2. The agent does its work as usual and says that it is done.
3. CyxCode copies the result to a separate folder and runs the hidden checks there.
4. The user gets one of three answers: **passed**, **failed** or **cannot tell**. Anything missing, broken or out of time is "cannot tell", never "passed".
5. After a failure the agent learns which kind of check failed. It does not get the test or its output.

## What CyxCode already has

| Piece | Where | Note |
| --- | --- | --- |
| Separate copy of the project | `packages/opencode/src/worktree/index.ts` | |
| Sandbox for shell commands | `packages/opencode/src/cyxcode/sandbox.ts` | Linux and macOS only. It does not cover MCP servers or plugins |
| Files kept from a model | `cyxcode watch protect`, `docs/security_layer.md` | For models that are not trusted. Hidden checks must be kept from every model |
| Review by a model | `packages/opencode/src/command/template/review.txt` | An opinion, not a test |

## What CyxSheath has

- A working supervisor in Python (`sheath/src/sheath`): a fixed task contract, isolated runs in Docker, checks of its own, and accept, revise, block or escalate. Its README reports 138 passing tests.
- An adapter for CyxCode (`sheath/src/sheath/cyxcode.py`) and its contract (`Thesis/CyxCode_Adapter_Contract.md`).
- A trial plan with three small repair tasks and hidden tests (`Thesis/Phase6_Minimum_POC_Protocol.md`, `Thesis/pilot_data/poc_tasks/`).
- **No proof yet.** In its only trial, one of six runs finished, and that change was rejected. The other five got no answer because the free model's limit was reached. It says nothing for or against the idea.
- No licence. CyxCode is MIT, so the owner has to state the licence before any code or text is copied here.

CyxCode is TypeScript and CyxSheath is Python with Docker. Take the rules and the trial plan, not the whole program.

## Steps

- [ ] **1. Study.** Read CyxSheath and write here, in a few lines each, what is worth taking and what is not. Check the "What others already do" list again: if a tool already has hidden checks, say so and stop.
- [ ] **2. Trial, before building anything in CyxCode.** A script outside the product is enough.
  - About 30 real, small tasks from projects we may use, each with visible tests and hidden tests written before the run.
  - Use at least two models, one strong and one small. A free model that reaches its limit ruined the first trial, so choose models that can finish.
  - Count: how often the agent says "done" and the visible tests pass, but the hidden tests fail; how often good work is rejected; the extra time and cost.
- [ ] **3. Decide with the owner.** Proposed limit, to be confirmed before the trial starts: go on only if hidden checks catch wrong work in at least 3 of 30 tasks, and reject good work in at most 1. Otherwise close this ticket and write down why.
- [ ] **4. Design.** Show the owner how it looks in the terminal and in the dashboard before building it.
- [ ] **5. Build, test, document** in the user guide.
- [ ] **6. CyxSheath repository.** Ask the owner: archive it with a link to CyxCode, make it private, or leave it. Do not change or delete it before that.

## Questions for the owner

1. Who writes the hidden checks: the user, or a second model that sees only the task? A second model is easier to use, but its checks can be wrong too.
2. Where are they kept? The agent's shell can read what the user can read, so a folder outside the project is not enough without the sandbox.
3. Windows has no sandbox yet (it waits for Git for Windows 2.98). Should the feature wait there, or run with a clear note that the checks are not fully hidden?

## Not part of this ticket

- Training our own critic model.
- A general code-quality scanner.
- A separate product, website or name.
- Any claim in the README or on the website before the trial has a result.
