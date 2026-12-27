# Where CyxCode stands

Updated: 2026-12-27. Read `AGENTS.md` first, then this file. History is in Git and in the [release notes](https://github.com/code3hr/cyxcode/releases).

## Now

- Latest release: **v3.6.0** (2026-12-27). The published packages start on all five systems. Fixes are collected on `dev` for the next version; there is no release for each small fix.
- Work happens on `sync/mcp-oauth-upstream-2026-06-28` and is pushed there and to `dev`.
- `docs/tofix.md` is closed. OpenCode is followed by its `v1.*` tags; the rules and the record are in `docs/UPSTREAM-AUDIT.md`.

Collected since v3.6.0:

- The program is split into parts that are read when they are needed (`splitting` in `packages/opencode/script/build.ts`), instead of one file of 19 MB. `cyxcode --version` takes about 1 second instead of 2 on the owner's Windows PC, and the program is 22 MB smaller.
- Folders without Git history no longer share one chat list: `cyxcode -c`, `cyxcode session list` and the terminal version show the chats of the opened folder.
- Terminal version: a `!command` typed while an answer is running stays in the input box, with a message. It used to disappear.
- Web version: names of extension tools no longer show stray backticks.
- `nix-build` builds on an Intel Mac only when started by hand, because GitHub rarely has one free. Start it before a release.
- The test of the memory model's runtime (`test/cyxcode/recall/quiet.test.ts`) hung once on GitHub's Windows machine, on 2026-12-27. 80 repeats on the owner's PC did not. Each program in it now has its own time limit.
- The split program was started on Windows and Linux, not yet on a Mac. Do that before the next release.
- The browser test "changing new session keybind" waits for the page instead of a fixed 0.2 seconds.

## Open

- `docs/tofix-hidden-checks.md` is closed without building: other agents already have hidden checks. The CyxSheath repository stays as it is until the owner decides otherwise.
- A live test with Claude and with a signed-in Zen account needs the owner's key. Never ask for a key in chat; the owner saves it as a repository secret.
- The Windows sandbox waits for Git for Windows 2.98. Until then CyxCode asks before every command there.
- Mac builds are signed only for themselves ("ad hoc"), not with an Apple account, so macOS may warn about them. A real signature needs an Apple developer account.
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

- The start of the terminal version was measured and shortened for v3.6.0. The worker loads together with the program (`src/cli/cmd/tui/early.ts`, only for `cyxcode` and `cyxcode -c`), and the libraries of the AI providers load on use: `test/provider/bundled.test.ts` loads each once, because a mistake there would otherwise first show up in a chat. `minify` and `bytecode` do not help the start; splitting the program does. A part that loads on use can fail in the built program although its test passes on the source ("undici is not defined"), so ask every provider library in a built program after a change there.
- When testing CyxCode with a made-up home folder, put the test project in its own Git repository. Otherwise it finds the real `~/.cyxcode` further up and writes there. Set `PWD` to the test project too: the terminal version opens that folder.
- The logo is the ASCII logo of the terminal, drawn as shapes in `packages/ui/src/components/logo.tsx` and `WEB/src/data/logo.ts`. As text, its look depends on the fonts of the browser.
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
