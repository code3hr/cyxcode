# Where CyxCode stands

Updated: 2026-12-27. Read `AGENTS.md` first, then this file. History is in Git and in the [release notes](https://github.com/code3hr/cyxcode/releases).

## Now

- Latest release: **v3.5.1** (2026-12-26). The published packages start on all five systems. Fixes are collected on `dev` for the next version; there is no release for each small fix.
- Work happens on `sync/mcp-oauth-upstream-2026-06-28` and is pushed there and to `dev`.
- `docs/tofix.md` is closed. OpenCode is followed by its `v1.*` tags; the rules and the record are in `docs/UPSTREAM-AUDIT.md`.

Collected since v3.5.1:

- The Nix package shows the real version. It said 2.3.8, because it reads `packages/opencode/package.json`.
- `cyxcode run` says once, in plain words, what went wrong, for example a wrong model or chat, without a raw error dump. A client of the server gets the reason in the answer instead of an empty one.
- `run --attach` and `attach` say when no server answers or the password is wrong. A busy or impossible port and `export` without a terminal get a plain message too. `--port=80` now wins over the settings file, like `--port 80`.
- Web version: no empty strip beside the review panel in windows under about 1500 pixels, a deleted chat is told and leads to a new one, and an address without a page leads home. The icons of the VS Code extension are real files again.
- Opening a project folder that is gone no longer creates it again: the server answers 404 and the web version says so and goes home. A folder without Git history shows its own path, not that of another project, and long paths are no longer cut off.
- Terminal version: a command pasted or typed quickly with its arguments, such as `/commit fix the login`, no longer disappears when the list of commands closes.
- The logo is the ASCII logo of the terminal everywhere: start page, error page, loading screen, browser tab and website. It is drawn as shapes in `packages/ui/src/components/logo.tsx` and `WEB/src/data/logo.ts`; OpenCode's mark is gone.
- Terminal version in narrow windows: hints without room are left out instead of running into `esc interrupt`. A failed command in shell mode ends with its exit code, and the AI is told when a command fails without printing anything. `cyxcode run` with a wrong model no longer leaves a chat behind.
- Projects with a very large wiki: every message waited while the whole page list was checked. With 19,000 pages that took 3.6 seconds each time, now 0.55. Projects with a small wiki notice no difference.
- The terminal version starts a third faster: on the owner's Windows PC the input box shows after 3.7 instead of 5.5 seconds, and with `cyxcode -c` the old messages after 4.7 instead of 8.2 (measured in turn). On Windows, looking for a list of programs such as the code formatters tried every file ending in every folder of `PATH` and held up everything for about two seconds; `src/util/which.ts` now reads each folder once. The worker now loads together with the program instead of after it (`src/cli/cmd/tui/early.ts`, only for `cyxcode` and `cyxcode -c`), the question for the terminal's background color no longer holds everything up, and the list of all providers loads after the first screen. The libraries of the AI providers, GitLab and GitHub load only when they are used; `test/provider/bundled.test.ts` loads every provider library once, because a mistake there would otherwise first show up in a chat.
- What is left of the start is mostly the program loading itself, over a second. A smaller or precompiled program (`minify`, `bytecode`) does not help. When testing CyxCode with a made-up home folder, put the test project in its own Git repository: otherwise it finds the real `~/.cyxcode` further up and writes there.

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
- Git on a Windows PC turns links into small text files. Import the real file, as `packages/ui/src/components/font.tsx` does; `build.ts` replaces the links in `packages/app/public`.
- `LSPServer` is looped over as the list of servers: never export a helper from it.
- Do not say that anonymous OpenCode Zen works, or that a header brings it back. The service refuses it.

## Tests and releases

- Run tests and `bun typecheck` from a package directory. Do not upgrade Bun beyond the pinned version.
- Tests that start a whole session create their own project and home folder and check the resolved path before writing. `test/mcp` replaces the MCP client for the whole process, so a test with a real server needs its own.
- CyxWatch blocks localhost in tests unless a policy allows it.
- Before a tag, set the same version in `packages/opencode/package.json` and its entry in `bun.lock`, or the release stops. A tag starts the release workflow, which takes the version from the tag. Run `release-check` afterwards; it starts the download on five systems. `cancelled` there means that no machine was free, `failure` is a real error.
- When packages change, the `hashes` job of `nix-build` shows the right values for `nix/hashes.json`, for all systems at once.
- GitHub can be out of Macs for hours: v3.5.1 waited more than four. Since v3.6.0 Linux builds both Mac packages and signs them with `rcodesign`, fixed to one version and checksum in `release.yml`. Only `release-check` still needs Macs, after the release: it verifies the signature with Apple's tool and starts the packages. A Mac program without a valid signature does not start.
- The Nix package builds and starts on all four systems. An Intel Mac takes about an hour there, because it compiles most tools itself.
- Pass `--repo code3hr/cyxcode` to `gh`, which may otherwise use OpenCode's repository.

## Leave alone

`docs/plantofix.md`, `demo/` and `.opencode/wiki/` belong to the owner and are not in Git. Never stage everything at once.
