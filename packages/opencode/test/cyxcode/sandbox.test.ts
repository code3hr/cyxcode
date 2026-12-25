import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Agent } from "../../src/agent/agent"
import { Config } from "../../src/config/config"
import { Sandbox } from "../../src/cyxcode/sandbox"
import { Global } from "../../src/global"
import { Permission } from "../../src/permission"
import { Instance } from "../../src/project/instance"
import { MessageID, SessionID } from "../../src/session/schema"
import { BashTool } from "../../src/tool/bash"
import { tmpdir } from "../fixture/fixture"

const works = !!(await Sandbox.tool())
// CI sets this where the sandbox must work, so that these tests cannot be skipped there unnoticed.
if (process.env.CYXCODE_TEST_SANDBOX && !works) throw new Error(Sandbox.missing())

const file = path.join(Global.Path.config, "config.json")

async function settings(value: unknown) {
  await fs.mkdir(Global.Path.config, { recursive: true })
  await Bun.write(file, JSON.stringify(value))
  Config.global.reset()
}

async function run(command: string, opts: { outside?: string; workdir?: string; asked?: any[] } = {}) {
  const bash = await BashTool.init()
  const { asked, ...rest } = opts
  return bash.execute({ command, description: "test", ...rest } as any, {
    sessionID: SessionID.make("ses_test"),
    messageID: MessageID.make(""),
    callID: "",
    agent: "build",
    abort: AbortSignal.any([]),
    messages: [],
    metadata: () => {},
    ask: async (req) => void asked?.push(req),
  })
}

const base = { write: ["/p"], keep: ["/p/.git/hooks"], hide: ["/h/.ssh", "/h/.netrc"], show: [], network: true }

describe("sandbox arguments", () => {
  const stat = (item: string) => (item === "/h/.netrc" ? ("file" as const) : ("dir" as const))

  test("linux: read-only first, then the project, then what stays protected", () => {
    const args = Sandbox.linux(base, stat).join(" ")
    const order = ["--ro-bind / /", "--tmpfs /run", "--bind /p /p", "--tmpfs /h/.ssh", "--ro-bind /p/.git/hooks"]
    const found = order.map((item) => args.indexOf(item))
    expect(found.every((item) => item >= 0)).toBe(true)
    expect(found).toEqual(found.toSorted((a, b) => a - b))
    expect(args).toContain("--ro-bind /dev/null /h/.netrc")
    expect(args).not.toContain("--unshare-net")
    expect(Sandbox.linux({ ...base, network: false }, stat)).toContain("--unshare-net")
  })

  test("linux: a project inside a hidden folder is still there", () => {
    const args = Sandbox.linux({ ...base, write: ["/h/.ssh/p"] }, stat).join(" ")
    expect(args.lastIndexOf("--bind /h/.ssh/p")).toBeGreaterThan(args.indexOf("--tmpfs /h/.ssh"))
    expect(args.indexOf("--remount-ro /h/.ssh")).toBeGreaterThan(args.lastIndexOf("--bind /h/.ssh/p"))
  })

  test("mac: a folder name cannot add a rule", () => {
    expect(Sandbox.mac({ ...base, write: ['/p") (allow file-write*'] })).toContain('(subpath "/p\\") (allow file-write*")')
  })

  test("keys are not passed on", () => {
    const env = Sandbox.env({
      PATH: "/bin",
      ANTHROPIC_API_KEY: "a",
      GITHUB_TOKEN: "b",
      AWS_SECRET_ACCESS_KEY: "c",
      SSH_AUTH_SOCK: "d",
      KEYBOARD: "us",
    })
    expect(env.PATH).toBe("/bin")
    expect(env.KEYBOARD).toBe("us")
    expect(Object.values(env).filter((item) => ["a", "b", "c", "d"].includes(item!))).toEqual([])
  })
})

describe("sandbox settings", () => {
  afterAll(() => fs.rm(file, { force: true }).then(() => Config.global.reset()))

  test("off unless the user switches it on, whatever a project says", async () => {
    await fs.rm(file, { force: true })
    Config.global.reset()
    await using tmp = await tmpdir({ git: true, config: { sandbox: { write: ["/"] } } })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        expect(await Sandbox.enabled()).toBe(false)
        await settings({ sandbox: true })
        expect(await Sandbox.enabled()).toBe(true)
        await settings({ sandbox: { enabled: false } })
        expect(await Sandbox.enabled()).toBe(false)
      },
    })
  })

  test("a project cannot allow commands to leave the sandbox", async () => {
    await settings({ sandbox: true })
    await using tmp = await tmpdir({ git: true, config: { permission: { "*": "allow", sandbox: "allow" } } })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const build = await Agent.get("build")
        expect(Permission.evaluate("sandbox", "git push", build.permission).action).toBe("ask")
        expect(Permission.evaluate("bash", "git push", build.permission).action).toBe("allow")
      },
    })
  })

  test("the user can allow it for some commands", async () => {
    await settings({ permission: { sandbox: { "*": "ask", "git push *": "allow" } } })
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const build = await Agent.get("build")
        expect(Permission.evaluate("sandbox", "git push origin", build.permission).action).toBe("allow")
        expect(Permission.evaluate("sandbox", "rm x", build.permission).action).toBe("ask")
      },
    })
  })

  test.skipIf(works)("without a working sandbox the user is asked before each command", async () => {
    await settings({ sandbox: true })
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const asked: any[] = []
        await run("echo hi", { asked })
        expect(asked.map((item) => item.permission)).toContain("sandbox")
      },
    })
  })
})

describe.skipIf(!works)("sandbox at work", () => {
  const home = path.join(Global.Path.home, `sandbox-test-${process.pid}`)
  const other = path.join(home, "other")
  const project = path.join(home, "project")
  const secret = path.join(home, "secret")

  beforeAll(async () => {
    await fs.mkdir(other, { recursive: true })
    await fs.mkdir(secret, { recursive: true })
    await fs.mkdir(path.join(project, ".opencode", "memory"), { recursive: true })
    await Bun.write(path.join(other, "file"), "mine")
    await Bun.write(path.join(secret, "key"), "hunter2")
    await Bun.$`git init -q . && git config user.email t@example.com && git config user.name t`.cwd(project).quiet()
    // The test home can be in the temporary folder, which commands may change: reach past it with rules of our own.
    await settings({ sandbox: { hide: [secret] } })
  })
  afterAll(async () => {
    await fs.rm(home, { recursive: true, force: true })
    await fs.rm(file, { force: true })
    Config.global.reset()
  })

  const at = <T>(fn: () => Promise<T>) => Instance.provide({ directory: project, fn })

  test("ordinary work goes on", async () => {
    await at(async () => {
      const out = await run("echo hi > a.txt && git add -A && git commit -qm one && git log --oneline && cat a.txt")
      expect(out.output).toContain("one")
      expect(out.metadata.exit).toBe(0)
    })
  })

  test("nothing outside the project changes", async () => {
    await at(async () => {
      const target = path.join(process.env.CYXCODE_TEST_OUTSIDE ?? "/usr/local", `sandbox-${process.pid}`)
      const out = await run(`echo bad > "${target}"`)
      expect(out.metadata.exit).not.toBe(0)
      expect(out.output).toContain("`outside`")
      expect(await Bun.file(target).exists()).toBe(false)
    })
  })

  test("hidden files cannot be read, moved or replaced", async () => {
    await at(async () => {
      expect((await run(`cat "${secret}/key"`)).output).not.toContain("hunter2")
      await run(`mv "${secret}" "${project}/s"; cat "${project}/s/key"; ln "${secret}/key" k; cat k`).then((out) =>
        expect(out.output).not.toContain("hunter2"),
      )
      expect(await Bun.file(path.join(secret, "key")).text()).toBe("hunter2")
    })
  })

  test("git hooks, git settings and CyxCode's settings stay as they are", async () => {
    await at(async () => {
      const before = await Bun.file(path.join(project, ".git", "config")).text()
      await run("echo x > .git/hooks/pre-commit; git config core.hooksPath /tmp; mv .git g; echo x > g/hooks/pre-commit; mv g .git")
      expect(await Bun.file(path.join(project, ".git", "config")).text()).toBe(before)
      expect(await Bun.file(path.join(project, ".git", "hooks", "pre-commit")).exists()).toBe(false)
      await run("mkdir -p .opencode/plugin && echo x > .opencode/plugin/a.ts; echo '{}' > opencode.json")
      expect(await Bun.file(path.join(project, ".opencode", "plugin", "a.ts")).exists()).toBe(false)
      expect(await Bun.file(path.join(project, "opencode.json")).exists()).toBe(false)
    })
  })

  test("keys in the environment are not visible", async () => {
    process.env.SANDBOX_TEST_API_KEY = "hunter2"
    await at(async () => expect((await run("env")).output).not.toContain("hunter2"))
    delete process.env.SANDBOX_TEST_API_KEY
  })

  test("processes outside cannot be stopped", async () => {
    const proc = Bun.spawn(["sleep", "30"])
    await at(async () => expect((await run(`kill ${proc.pid}`)).metadata.exit).not.toBe(0))
    expect(proc.exitCode).toBe(null)
    proc.kill()
  })

  test.skipIf(process.platform !== "darwin")("a Mac's own services cannot do it either", async () => {
    await at(async () => {
      const mark = path.join(other, "escaped")
      await run(
        [
          `launchctl submit -l cyxcode.test.$$ -- /usr/bin/touch "${mark}1"`,
          `osascript -e 'tell application "Finder" to activate' -e 'do shell script "touch ${mark}2"'`,
          `printf '#!/bin/sh\\ntouch "${mark}3"\\n' > go.command; chmod +x go.command; open go.command`,
          `echo "touch ${mark}4" | at now`,
          `echo "* * * * * touch ${mark}5" | crontab -`,
        ].join("; "),
      )
      await Bun.sleep(3000)
      expect((await fs.readdir(other)).filter((item) => item !== "file" && item !== "escaped2")).toEqual([])
    })
  })

  test("leaving the sandbox asks the user and gives the reason", async () => {
    await at(async () => {
      const asked: any[] = []
      const out = await run(`cat "${secret}/key"`, { outside: "Needs the key", asked })
      expect(asked.find((item) => item.permission === "sandbox")?.metadata.reason).toBe("Needs the key")
      expect(out.output).toContain("hunter2")
    })
  })

  test("a slow command still stops in time", async () => {
    await at(async () => {
      const bash = await BashTool.init()
      const start = Date.now()
      const out = await bash.execute({ command: "sleep 20", timeout: 500, description: "t" }, {
        sessionID: SessionID.make("ses_test"),
        messageID: MessageID.make(""),
        callID: "",
        agent: "build",
        abort: AbortSignal.any([]),
        messages: [],
        metadata: () => {},
        ask: async () => {},
      } as any)
      expect(out.output).toContain("exceeding timeout")
      expect(Date.now() - start).toBeLessThan(10_000)
    })
  })
})
