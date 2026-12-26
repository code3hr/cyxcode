import { expect, test } from "bun:test"
import path from "path"
import { tmpdir } from "../fixture/fixture"

async function cli(args: string[], files: Record<string, string> = {}) {
  await using tmp = await tmpdir({ git: true, config: { enabled_providers: ["local"] } })
  await Promise.all(Object.entries(files).map(([name, text]) => Bun.write(path.join(tmp.path, name), text)))
  const home = path.join(tmp.path, "home")
  const child = Bun.spawn(
    [
      process.execPath,
      "run",
      "--conditions=browser",
      `--preload=${path.resolve(import.meta.dir, "../../node_modules/@opentui/solid/scripts/preload.ts")}`,
      path.resolve(import.meta.dir, "../../src/index.ts"),
      ...args,
    ],
    {
      cwd: tmp.path,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        PWD: tmp.path,
        CYXCODE_DISABLE_AUTOUPDATE: "true",
        CYXCODE_DISABLE_MODELS_FETCH: "true",
        CYXCODE_TEST_HOME: home,
        XDG_CONFIG_HOME: path.join(home, "config"),
        XDG_DATA_HOME: path.join(home, "data"),
        XDG_STATE_HOME: path.join(home, "state"),
      },
    },
  )
  const timer = setTimeout(() => child.kill(), 80000)
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  clearTimeout(timer)
  return { code, text: stdout + stderr }
}

const cases: [string, string[], string, Record<string, string>?][] = [
  ["an unknown provider", ["models", "nope"], "Provider not found: nope"],
  ["a missing file", ["import", "nope.json"], "File not found: nope.json"],
  ["a file that is no chat", ["import", "other.json"], "Not an exported chat: other.json", { "other.json": "{}" }],
  ["an unknown chat to export", ["export", "nope"], "Session not found: nope"],
  ["an unknown chat to delete", ["session", "delete", "nope"], "Session not found: nope"],
  ["an unknown command", ["foo-bar"], 'There is no command or folder called "foo-bar"'],
  ["an upgrade nobody can confirm", ["upgrade", "0.0.1"], "--method"],
]

for (const [name, args, text, files] of cases)
  test.concurrent(
    `${name} is told in one line and reported to the shell`,
    async () => {
      const result = await cli(args, files)
      expect(result.text).toContain(text)
      expect(result.text).not.toContain("stack trace")
      expect(result.code).toBe(1)
    },
    90000,
  )
