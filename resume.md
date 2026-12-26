# Where CyxCode stands

Updated: 2026-12-26. Read `AGENTS.md` first, then this file. History is in Git and in the [release notes](https://github.com/code3hr/cyxcode/releases).

## Now

- Latest release: **v3.4.0**. Fixes are collected on `dev` for **v3.5.0**; there is no release for each small fix.
- Work happens on `sync/mcp-oauth-upstream-2026-06-28` and is pushed there and to `dev`.
- `docs/tofix.md` is closed. OpenCode is followed by its `v1.*` tags; the rules and the record are in `docs/UPSTREAM-AUDIT.md`.

Collected since v3.4.0:

- `cyxcode run` reports a failed answer to the shell.
- The model can list and read the documents an MCP server offers.
- Language servers are downloaded without GitHub's limited API; the Kotlin server comes from its new address.
- The built-in commands work in any project and with any model. Projects get no copies any more, and unchanged old copies give way to the built-in ones.
- `/remember --global` and `/correct --global` really save for every project, after asking.
- `.cyxcode` wins over `.opencode` when both set the same thing.
- `cyxcode init` and `/cyxinit` do the same.
- `cyxcode run "…"` sends the question as typed, without added quotation marks.
- `cyxcode pr` starts CyxCode after checking out; it tried to start `opencode`. `uninstall` through Homebrew, Chocolatey or Scoop removes CyxCode, not OpenCode. Messages name `cyxcode` commands that exist.
- Ctrl+C at "Install anyways?" of `cyxcode upgrade` cancels; it went on and installed. Without a terminal, `upgrade` explains `--method` instead of waiting for ever.
- `models`, `import`, `export`, `session delete`, `upgrade`, `mcp` and `auth` say what is wrong in one line and report it to the shell.
- The web version accepts the name `cyxcode`, as documented, and still `opencode`. `attach` uses `CYXCODE_SERVER_USERNAME`.
- The SDK starts `cyxcode` instead of `opencode`.
- OpenCode's own website and services are gone from the repository (about 1,270 files). No package we keep changed version. Help links in the app now open our website, which has new pages about agents and colours.
- The Nix package builds again on Linux, and now brings the web version, the dashboard and the skills; before, it installed only the program. When packages change, the `hashes` job of `nix-build` shows the right values for `nix/hashes.json`, for all systems at once. Intel Macs take more than 45 minutes there, because they compile most tools themselves.

## Open

- `docs/tofix-hidden-checks.md` is closed without building: other agents already have hidden checks. The CyxSheath repository stays as it is until the owner decides otherwise.
- A live test with Claude and with a signed-in Zen account needs the owner's key. Never ask for a key in chat; the owner saves it as a repository secret.
- The Windows sandbox waits for Git for Windows 2.98. Until then CyxCode asks before every command there.
- Mac builds are not signed; that needs an Apple developer account.
- Active monitors do not start with CyxCode: nothing calls `Scheduler.initialize()`. Starting them would run overdue scans at once, so the owner decided to leave them off.
- OpenCode's own services (`packages/web`, `console`, `enterprise`, `function`, `slack`, `identity`, `containers`, `storybook`, `extensions`, `infra/`, SST) were removed on 2026-12-26, with the owner's yes. Do not bring them back when porting from upstream. The parts that only served them went the same day: `packages/docs`, the component stories in `packages/ui`, the translator agent with its glossary, and the download statistics script.

## Where things are

- **Errors:** `src/cyxcode/diagnose.ts` turns a failed command into a diagnosis, for the bash tool and for shell mode. `test/cyxcode/fixture/errors.ts` holds the realistic failures the patterns are tuned on; add new real ones there. Broad patterns have `hint: true`.
- **Memory:** the `remember` tool saves; rules, fixes and anything for every project ask first. What CyxCode learns stays out of the change list and survives undo (`src/snapshot/index.ts`).
- **Models:** `src/plugin/entitled.ts` asks a ChatGPT or Copilot account which models it may use. The catalog refreshes hourly.
- **CyxWatch:** `Filesystem.internal` is for CyxCode's own files, which are not recorded. `note()` in `watch.ts` may return nothing. See `docs/security_layer.md`.
- **Dashboard:** `src/dashboard`. It shows the project in `?directory=`, kept per browser tab. Scanners that run repeatedly use `Findings.record`, not `create`. Colours are `light-dark()` pairs at the top of `src/styles/dashboard.css`.
- **Website:** `WEB/`, published from `dev`. Read `WEB/README.md`. Documentation pages are `WEB/src/content/docs/*.md`; describe only what the code does. Pictures use sample projects, never a real one.
- **Ignored files:** `src/cyxcode/ignore.ts` lists the generated files Git should ignore.
- **GitHub:** `/cyxcode` in a comment stays off until the owner adds a key as a repository secret and sets `CYXCODE_MODEL`.

## Lessons

- Startup must stay without top-level `await` in `src/global/index.ts`; on a new machine modules could run before their dependencies.
- Always pass options to `matter()`: without them `gray-matter` caches, and a file with invalid YAML keeps its settings only on the first read.
- Bun ignores `maxRetries` and `retryDelay` of `fs.rm`; retry in code. In browser tests, close a project on the server before deleting its folder.
- Resetting a workspace keeps `cyxwatch/` and empties `recall.db` in place, because an open page holds both. Files an open project writes again belong in `made` in `src/worktree/index.ts`.
- `LSPServer` is looped over as the list of servers: never export a helper from it.
- Do not say that anonymous OpenCode Zen works, or that a header brings it back. The service refuses it.

## Tests and releases

- Run tests and `bun typecheck` from a package directory. Do not upgrade Bun beyond the pinned version.
- Tests that start a whole session create their own project and home folder and check the resolved path before writing. `test/mcp` replaces the MCP client for the whole process, so a test with a real server needs its own.
- CyxWatch blocks localhost in tests unless a policy allows it.
- A tag starts the release workflow, which takes the version from the tag. Run `release-check` afterwards; it starts the download on five systems. `cancelled` there means that no machine was free, `failure` is a real error.
- Pass `--repo code3hr/cyxcode` to `gh`, which may otherwise use OpenCode's repository.

## Leave alone

`docs/plantofix.md`, `demo/` and `.opencode/wiki/` belong to the owner and are not in Git. Never stage everything at once.
