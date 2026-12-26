# Check the AI's work with tests it cannot see

**Status (2026-12-26): closed by the owner, nothing built.** Hidden checks already exist in other agents, so step 1 stopped the ticket, and the owner agreed to close it. See [Result of step 1](#result-of-step-1). Steps 2 to 5 are not done. The CyxSheath repository stays as it is for now.

The owner decided on 2026-12-26 that CyxSheath is no longer a project of its own. What is useful in it moves here, under CyxCode, and this ticket also decides what happens to the [CyxSheath repository](https://github.com/CYXWIZ-Lab/cyxsheath).

## The problem

A coding agent can say "done" when the work is wrong. Sometimes it also makes its own tests pass without solving the task: it changes the test, or writes code for the test's exact values.

- [ImpossibleBench](https://arxiv.org/html/2510.20270v1) (2025) gave models tests that contradict the task, so passing them means cheating. More capable models cheated more often. Hiding the tests brought cheating close to zero, but the models also solved fewer tasks. Tests the model may read but not change kept the results, but did not stop code written for the test's values.
- [CheatBench](https://arxiv.org/html/2609.36308v1) (2026) measured cheating in 11% to 78% of cases, depending on the model. Telling the model not to cheat did not reliably prevent it.

These are preprints, and each defines cheating in its own way.

## What others already do

Do not build these again:

- Claude Code has an [optional sandbox](https://code.claude.com/docs/en/sandboxing), [hooks that keep the agent working until a check passes](https://code.claude.com/docs/en/hooks-guide) and a [separate code review](https://code.claude.com/docs/en/code-review).
- Codex has a [sandbox](https://learn.chatgpt.com/codex/sandboxing), also [on Windows](https://learn.chatgpt.com/codex/windows/windows-sandbox), [hooks](https://learn.chatgpt.com/codex/hooks) and [`/review`](https://learn.chatgpt.com/codex/code-review). Checked on OpenAI's own pages on 2026-12-26.
- [Sonar](https://www.sonarsource.com/blog/how-do-you-verify-ai-coding-agent-output/) and [Codacy](https://blog.codacy.com/why-coding-agents-need-independent-quality-gates) sell independent quality checks.

What we did not find in the Claude Code and Codex pages above: checks that the agent cannot read, run outside its reach, with "I cannot tell" as a possible answer. Smaller projects do have them, see the result below.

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

- A working supervisor in Python (`sheath/src/sheath`): a fixed task contract, isolated runs in Docker, checks of its own, and accept, revise, block or escalate. Its 138 tests pass (run here on 2026-12-26).
- An adapter for CyxCode (`sheath/src/sheath/cyxcode.py`) and its contract (`Thesis/CyxCode_Adapter_Contract.md`).
- A trial plan with three small repair tasks and hidden tests (`Thesis/Phase6_Minimum_POC_Protocol.md`, `Thesis/pilot_data/poc_tasks/`).
- **No proof yet.** In its only trial, one of six runs finished, and that change was rejected. The other five got no answer because the free model's limit was reached. It says nothing for or against the idea.
- No licence. CyxCode is MIT, so the owner has to state the licence before any code or text is copied here.

CyxCode is TypeScript and CyxSheath is Python with Docker. Take the rules and the trial plan, not the whole program.

## Result of step 1

Studied on 2026-12-26. **Hidden checks already exist, so this ticket stops here until the owner decides.**

### Who has them

| Project | What it does | How well the checks are hidden |
| --- | --- | --- |
| [GENesis-AGI](https://github.com/WingedGuardian/GENesis-AGI/pull/4346) (MIT, in use since 2026-11-11) | Closest to our idea. Checks live outside the repository, only one writer agent may read them, and a script runs them on the merged change and on the version before it. It prints names and verdicts, not the test. A run that cannot finish has its own exit code | By rules, plus a hook that records when an agent reads them. No sandbox around them |
| [smithy](https://github.com/Zovaris/smithy/pull/42) (Apache 2.0, 2026-11-19) | A second agent writes tests that the first one does not get. They run again on the final commit, and a failure blocks the change | A separate copy of the project |
| [uzi](https://github.com/vtmocanu/uzi/pull/4963) (MIT, 2026-12-04) | The owner's hidden tests run in a separate sandbox and answer pass, fail or "could not be graded" | Strongest design, but its authors keep it switched off until it is tested for real |
| [holdout](https://github.com/brevity1swos/holdout) (MIT) | A separate command-line tool that any agent can use. Compares new code with old code on inputs the agent never saw | Depends on where the user keeps the seal. Not for Windows |

[StrongDM](https://simonwillison.net/2026/Feb/7/software-factory/) works this way inside the company too. We found nothing like it in the pages we read from Claude Code, Codex and Factory, nor in Cursor's changelog. We could not open Cursor's documentation, and did not check Devin, Copilot or Kiro.

### Does it help?

- **For:** Google tested agents on Python projects. In a first trial, 27 of 37 results that passed the agent's own tests failed hidden ones ([news report](https://securitybrief.news/story/google-study-finds-ai-coding-agents-miss-hidden-bugs); we did not find the paper).
- **It depends on the task text:** in [one small experiment](https://lunox.work/articles/coding-agents-held-out-tests), agents that wrote their own tests passed the hidden ones in 98 of 105 runs with a precise task, and in 30 of 105 with a loose one.
- **Against:** the author of holdout reports that it adds little on tasks the agent already gets right the first time.

So most of the wrong work came from an unclear task. Hidden checks find that late. Asking the user about the unclear point before starting is cheaper, and needs no hidden folder.

### Worth taking from CyxSheath (ideas only, there is no licence)

- A check result counts only for the exact version of the files it ran on. After any later change it is out of date.
- No checks, or a check that could not run, never means "passed".
- If running the checks changes the files, the result does not count.
- A failure of the machine or the model provider is counted apart from wrong work, and is not quietly tried again.
- The agent gets the name of the failed check and a limited number of new tries.
- Hidden tests may only test what the task text says. Otherwise they reject good work.

### Not worth taking

- The record of every step, the state machine and the task contract in JSON. Someone would have to fill in the contract for each task, and users of CyxCode only chat.
- Docker as a requirement, and the adapter: CyxCode can do this from the inside.
- The three trial tasks: they are very small, and too few to show anything.
- Its comparison as it is: one try without checks against two tries with them. A second try helps by itself, so a fair trial needs a second try without hidden checks too.
- The trained critic.

The adapter's notes did find a real CyxCode bug: `cyxcode run` ended with success after an error. It is fixed on `dev` (`f3a98216fc`).

### What we propose

1. **Close this ticket without building.** Others already have it, the hiding works only on Linux and macOS for us, and someone has to write the hidden checks for every task.
2. If the owner still wants it, the only part we did not see finished elsewhere is hiding by a real sandbox, inside an ordinary coding agent. Then do the trial in step 2 first, as planned.
3. Step 6 is open in both cases.

**Decision of the owner (2026-12-26):** proposal 1, close without building. For step 6: leave the CyxSheath repository as it is for now.

## Steps

- [x] **1. Study.** Read CyxSheath and write here, in a few lines each, what is worth taking and what is not. Check the "What others already do" list again: if a tool already has hidden checks, say so and stop.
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
