# CyxCode session resume

Updated: 2026-12-25 (Asia/Dubai).

## Checkpoint 2026-12-25: chat first (release v3.2.2)

- The `remember` tool lets the AI save memories by itself; rules and fixes ask first. When a memory shapes an answer, the answer says so.
- A recognised error no longer ends the AI's turn: it applies the known fix and finishes the request. `CYXCODE_SHORT_CIRCUIT=1` brings the old stop back.
- Models: `src/plugin/entitled.ts` asks the signed-in ChatGPT or Copilot account which models it may use. The catalog refreshes hourly, on servers too.
- `Filesystem.internal` is for CyxCode's own files. CyxWatch does not record those, but still records the agent opening the same file.
- What CyxCode learns stays out of the change list and survives undo (`src/snapshot/index.ts`).
- The website lives at https://cyxcode.cyxwiz.ai. Its session pictures are real recordings of a sample shop, its dashboard pictures use sample data. The look is set by the colours at the top of `WEB/src/styles/globals.css`: a light page, black `.dark` stages, one orange `.loud` block and one accent. The documentation pages are `WEB/src/content/docs/*.md`; describe only what the code does.
- The app's own pages (`packages/opencode/src/dashboard`) share that look. Every colour is a `light-dark()` pair at the top of `src/styles/dashboard.css`; the graph reads its colours from there.
- The `/cyxcode` GitHub comment feature stays off until the owner adds a key as a repository secret and sets `CYXCODE_MODEL`.

## Checkpoint 2026-12-25: dashboard (release v3.2.0)

- The dashboard has five areas (Overview, Watch, Knowledge, Security, Usage) instead of eleven tabs. Old addresses redirect in `src/dashboard/src/App.tsx`. The pages share `ui.tsx` and one stylesheet; there is no Tailwind.
- It shows the project in `?directory=`, kept per browser tab. The web app's Knowledge button uses this, and the app's own knowledge page is gone.
- `Findings.record` updates a known finding on a rescan and `Findings.unique` hides old copies. Use `record`, not `create`, in scanners that run repeatedly.
- `note()` in `watch.ts` skips CyxCode's own storage files when no chat is active, and may return nothing.
- Active monitors do not start with CyxCode: nothing calls `Scheduler.initialize()`. Starting them would run overdue scans at once, so this waits for the owner's decision.
- The website's dashboard pictures use sample data. Never publish pictures of a real project.

## Checkpoint 2026-12-24: pattern engine

- `src/cyxcode/diagnose.ts` is the one place that turns a failed command into a diagnosis. The bash tool and shell mode both use it.
- Only a specific match with a complete fix ends the AI's turn. Broad patterns have `hint: true` and let the AI continue.
- `test/cyxcode/fixture/errors.ts` holds 84 realistic failures. The old engine got 30 right and wrongly stopped the AI on 31; the new one gets all 84. The patterns were tuned on this set, so add new real failures to it.
- Bundled Bun, Go, Rust, and Ruby packs are now compiled into releases. Before, a compiled binary could not find them.
- Learned fixes follow the name in the new error, `/learn-patterns` looks in the right file, and match counters are saved when a project closes.

- Learned patterns reload when their file changes, so an approved pattern works at once. Learned, memory, and dream files are locked between CyxCode processes.

## Checkpoint 2026-12-24: fixes, upstream, and CI (release v3.1.1)

- **Security, Windows:** a path on another drive counted as inside the project, so tools skipped the outside-the-project approval. Fixed in `Filesystem.contains`.
- Config folders install the plugin package from a pinned, published version, so custom tools with dependencies work again.
- `apply_patch` checks every write before writing anything and uses the `Filesystem` wrapper.
- An open worktree can be removed on Windows, also while it is being set up.
- Upstream `v1.19.6` fixes are ported; see the top of `docs/UPSTREAM-AUDIT.md`.
- Startup no longer uses top-level `await` in `src/global/index.ts`; on a new machine it could run modules before their dependencies. Keep it synchronous.
- An agent or command file with invalid YAML kept its settings only on the first read (`gray-matter` cache). Always pass options to `matter()`.
- Bun ignores `maxRetries` and `retryDelay` of `fs.rm`; retry in code.
- Resetting a workspace keeps `cyxwatch/` and empties `recall.db` in place, because an open page holds both. Files that an open project writes again must be listed in `made` in `src/worktree/index.ts`.
- `src/cyxcode/ignore.ts` is the one place that lists generated files git should ignore.
- In browser tests, close a project on the server before deleting its folder, and do not use `maxRetries` with Node's `fs.rm`: it retries at every folder level.
- Browser tests that need a live model are skipped unless `CYXCODE_E2E_LIVE_MODEL` is set.
- Sharing was removed on 2026-12-25 because its service is gone; see `d320177aa4` in `docs/UPSTREAM-AUDIT.md`. Released in v3.2.0.
- The `v3.1.0` tag has no release: GitHub had no free Apple Silicon runner. That package is now built on an Intel Mac, which cannot start it, so run the `release-check` workflow after each release.
- CI: `test`, `typecheck`, `vulnscan`, and `nix-eval` asked for runners that belong to upstream, so they never ran. They now use GitHub's runners. `publish`, `generate`, and the scheduled jobs that asked for the old runners were deleted on 2026-12-25 (with `script/release`, which only started `publish`). Others, such as `containers`, `storybook`, and `triage`, still ask for them when their trigger fires.

## Checkpoint 2026-12-15

This work was released in v3.1.1. Where it conflicts with the older notes below, this section is right.

- `0ea5c4c933`: recall, memory capture, dream, and versioning belong to each open project. Before this, one project's search could return another project's notes.
- `056e7671bf`: CyxWatch honors approvals and no longer blocks local model servers. In v3.0.5 every localhost model request failed with `CyxWatchBlockedError`.
- `5a75aaf351`: data-loss fixes (memory, wiki, policy), one shared secret detector, and tool patterns that apply only to commands using the tool.
- `c715d0073a`: confidential files and names (the task at the top of `docs/tofix.md`). See `docs/security_layer.md`.

Checks: the affected suites pass except for failures that were there before this work. Those are `tool.bash truncation > does not truncate small output` (line endings on Windows), `tool.registry` (missing `cowsay` package), and session/server tests that need the model catalog (`ProviderModelNotFoundError`). A live reply from LM Studio worked.

Not verified: authenticated Zen access, and tool use with a local model beyond a 7B test that did not use tools reliably.

Open items:

1. Done 2026-12-24: merged to `dev` and released as v3.1.1.
2. Done 2026-12-24: `apply_patch` uses the `Filesystem` wrapper.
3. Done in v3.3.0: passwords and keys typed in a message are replaced before a model sees them.
4. Done in v3.2.0: the dashboard has a form for the `confidential` section.

## Earlier checkpoint: 2026-10-01

The website redesign and v3.0.5 publication are complete. Continue **CyxCode core stabilization**, starting with recall/database isolation and background-service ownership across projects. Further upstream backports remain paused by user decision.

1. Read `AGENTS.md`, this file, `docs/PROJECT.md`, and the paused-work section of `docs/UPSTREAM-AUDIT.md`.
2. Check `git status --short` and branch/remote revisions before editing. Preserve existing local work.
3. Inspect recall database handles, memory/recall initialization, and subscriptions for process-global state. Reproduce any cross-project leak with isolated fixtures before changing ownership.
4. Make the smallest verified fix, run focused package tests and `bun typecheck`, and update the checkpoint.

This file supersedes older statements in the project/upstream notes that the sync branch has not reached `dev` or that no release includes the stabilization fixes. Those documents still contain useful historical checkpoints and the pending audit.

## Repository and published baseline

- Workspace: `D:\Dev\cyxcode\cyxcode`.
- Current local branch: `sync/mcp-oauth-upstream-2026-06-28`.
- Released commit: `1c61b5620fcb37ccd3a8b1da25584a1229e34b99` (`feat(web): redesign CyxCode website and clarify setup`).
- `origin/dev` and `origin/sync/mcp-oauth-upstream-2026-06-28` both pointed to that commit at publication; the subsequent handoff documentation commit advances both branches. Default branch is `dev`; local `dev` may need refreshing.
- Published tag: **v3.0.5**, following v3.0.4. Recheck releases before choosing any future tag; do not recreate this release.
- [Live website](https://code3hr.github.io/cyxcode/).
- [Release and downloads](https://github.com/code3hr/cyxcode/releases/tag/v3.0.5).
- [Successful Pages deployment](https://github.com/code3hr/cyxcode/actions/runs/36843827570).
- [Successful release workflow](https://github.com/code3hr/cyxcode/actions/runs/36844547663).
- Always pass `--repo code3hr/cyxcode` to `gh run` and `gh release`; the CLI may otherwise target upstream OpenCode.

## Completed and verified

### Public website

The public GitHub Pages site lives in **`WEB/`**. Read `WEB/README.md` for development and deployment instructions; the separate `packages/web` package is not this website.

- Redesigned homepage, navigation, footer, feature sections, workflow examples, and installation guidance while retaining CyxCode branding.
- Added interactive Recover/Remember/Review examples, truthful model-access guidance, clipboard failure feedback, keyboard navigation, mobile layouts, and a poster for the existing demo recording.
- Removed the simulated live token-savings counter and misleading hosted-service claims.
- Fixed Windows path-casing build behavior and added a generated CSS asset check, including the `/cyxcode` Pages base path.
- Verified all eight pages at 1440, 768, 390, and 320 pixel widths; 36 internal links/anchors; interactions; keyboard handling; and navigation without JavaScript. Automated accessibility checks reported no violations in the checks run.
- Production build passed. Live Pages homepage, styles, interactive workflow, and installation route passed after deployment.

### Core fixes included in v3.0.5

- Pattern captures substitute consistently in suggestions, approval prompts, and executed commands.
- Learned errors remain associated with the originating session and user turn.
- Project paths respect active instances and Git/workspace boundaries.
- Routers, loaded patterns, readiness, and counters belong to each project instance.
- Learning additions, approvals, rejections, and maintenance serialize complete storage operations within one process; temporary-file writes/rename and propagated storage errors replace silent success.
- Previously completed provider compatibility, configurable MCP OAuth callback ports, and ACP model/mode/reasoning selection and persistence updates are included.
- Detailed source validation is recorded in `docs/PROJECT.md` and `docs/UPSTREAM-AUDIT.md`. Test totals from successive checkpoints overlap; do not add them together.

### Release verification

- All five native builds passed: Linux x64/ARM64, macOS Intel/Apple Silicon, Windows x64.
- Five archives plus `checksums.sha256` are published; all archive checksum entries match GitHub asset digests.
- Release code-only vulnerability gate passed. This is not a full dependency vulnerability audit.
- All 13 push-hook typecheck tasks passed (cached results).
- Downloaded Windows archive checksum verified; binary reports `3.0.5`.
- Isolated Windows package smoke passed: `/path`, `/app/`, `/dashboard/`, and `/experimental/codegraph/graph` all returned HTTP 200.
- Release notes explain changes, model-access limits, and remaining stabilization work.
- The user's installed local CLI was **not replaced** during publication. Last recorded installed build is `3.0.4-upstream.20260930.1`; inspect the actual executable before assuming it is current.

## Pending work, in priority order

1. **Done 2026-12-15.** Recall/database and background-service isolation: database handles, memory/recall initialization, subscriptions, and disposal across concurrent project instances.
2. **Learning correctness:** coordination between separate CyxCode processes (current locks are in-process only); generalized error matching versus commands containing the original literal; application restart/persistence; suggestion versus execution behavior and token-savings claims.
3. **Partly done 2026-12-15** (see `docs/security_layer.md`). Privacy requirements: turn the ideas in the user's local planning files into explicit requirements and acceptance checks before claiming guarantees. Verify memory, recall, and state restoration using persisted fixtures.
4. **Live integrations:** authenticated model generation, multi-step tools, and an external ACP editor remain to be verified. The last recorded OpenAI token-refresh attempt failed with 401 and needs reauthentication if still applicable. No successful live Muse or authenticated free Zen access is established.
5. **Local testing:** install/rebuild the current CLI when resuming hands-on testing if the user wants to test the installed command. The released Windows artifact has already passed the isolated smoke above.
6. **Upstream, only after stabilization:** revisit `docs/UPSTREAM-AUDIT.md`; unfinished work includes reasoning adapters, Claude/Kimi thinking, Cloudflare routing, OpenAI modes/filtering, prompt caching, Muse prompt review, and the remaining release delta. Integration into `dev` and publication of the completed work are now done; the full upstream audit is still incomplete.

Preserve CyxCode features, names, commands, CyxWatch, memory/state behavior, and update identity. Retain OpenCode compatibility internals where renaming would break compatibility or create unnecessary merge churn.

## Model-access facts to preserve

Anonymous OpenCode Zen requests were rejected by the service. Do not claim that changing a signature/header restores access or that the exact server-side enforcement mechanism was verified. CyxCode's README and website explain `/connect`, then `/models`, using supported credentials or a configured local model. Authenticated access to hosted free models depends on the service and remains unverified in CyxCode.

## Working-tree and test precautions

- At handoff, `docs/tofix.md` is user-modified. Untracked work includes `docs/plantofix.md`, `demo/`, `.opencode/wiki/`, `lean-software-guardrails/`, temporary test directories, and logs. Do not overwrite, delete, or stage these wholesale.
- Run tests and `bun typecheck` from package directories, especially `packages/opencode`; root-level tests are guarded.
- Full-session fixtures must use isolated home/XDG paths, database paths, and explicit project markers, and assert resolved paths before writing. An earlier test touched home state; that incident was corrected. Avoid repeating it.
- Read the learning-test environment instructions in `docs/PROJECT.md` to disable inherited external skills/prompts and model catalog refresh.
- The release build derives its version from the tag via `CYXCODE_VERSION`; the source package version is not the public release version. Use `.github/workflows/release.yml` for cross-platform releases.
- Temporary verification artifacts may remain under `%TEMP%\cyxcode-release-v3.0.5` (downloaded archive, extracted binary, isolated smoke logs) and `%TEMP%\cyxcode-v3.0.5-notes.md`. These are conveniences, not durable project documentation.

## Handoff file status

This `resume.md` is maintained in a documentation commit after v3.0.5 publication. The release tag remains on the tested release commit above.
