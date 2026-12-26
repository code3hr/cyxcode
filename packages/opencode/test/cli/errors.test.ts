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
      `--preload=${Bun.resolveSync("@opentui/solid/preload", import.meta.dir)}`,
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
  ["an unknown chat to continue", ["run", "--session", "ses_nope", "hi"], "Session not found"],
  ["a chat ID of the wrong form", ["run", "--session", "nope", "hi"], "Session not found"],
  ["an unknown model", ["run", "-m", "nope/x", "hi"], "Model not found: nope/x"],
  ["an unknown saved command", ["run", "--command", "nope", "hi"], 'Command not found: "nope"'],
  ["a server nobody started", ["run", "--attach", "http://127.0.0.1:1", "hi"], "No CyxCode server answers"],
  ["a server nobody started, for the terminal", ["attach", "http://127.0.0.1:1"], "No CyxCode server answers"],
  ["an address without http", ["run", "--attach", "localhost:4096", "hi"], "The address must start with http://"],
  ["a port that cannot exist", ["serve", "--port=99999"], "The port must be a whole number"],
  ["an export nobody can choose", ["export"], "Name the session to export"],
  ["an unknown command", ["foo-bar"], 'There is no command or folder called "foo-bar"'],
  ["an upgrade nobody can confirm", ["upgrade", "0.0.1"], "Choose how to upgrade with --method"],
]

// Every case starts all of CyxCode, so only three run at a time.
const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve(), Promise.resolve()]

for (const [index, [name, args, text, files]] of cases.entries())
  test.concurrent(
    `${name} is told in one line and reported to the shell`,
    async () => {
      const turn = lanes[index % 3].then(() => cli(args, files))
      lanes[index % 3] = turn.catch(() => {})
      const result = await turn
      expect(result.text.split(text)).toHaveLength(2)
      expect(result.text).not.toMatch(/stack trace|\n\s+at /)
      expect(result.code).toBe(1)
    },
    330000,
  )
