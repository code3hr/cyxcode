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

const base = { write: ["/p"], keep: ["/p/.git/hooks"], hide: ["/h/.ssh", "/h/.netrc"], show: [], tmp: "/c/tmp", network: true }

describe("sandbox arguments", () => {
  const stat = (item: string) => (item === "/h/.netrc" ? ("file" as const) : ("dir" as const))

  test("linux: read-only first, then the project, then what stays protected", () => {
    const args = Sandbox.linux(base, stat).join(" ")
    const order = ["--ro-bind / /", "--tmpfs /run", "--bind /c/tmp /tmp", "--bind /p /p", "--tmpfs /h/.ssh", "--ro-bind /p/.git/hooks"]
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
    expect(Sandbox.env({ TMUX: "/tmp/tmux-1/default,1,0" }).TMUX).toBeUndefined()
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

  test("the user's own \"allow\" really stops the question", async () => {
    await settings({ permission: { sandbox: { "*": "ask", "git push *": "allow" } } })
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const ruleset = (await Agent.get("build")).permission
        const ask = (command: string) =>
          Permission.ask({
            permission: "sandbox",
            patterns: [command],
            always: [],
            metadata: { command },
            sessionID: SessionID.make("ses_test"),
            ruleset,
          })
        expect(await Promise.race([ask("git push origin").then(() => "done"), Bun.sleep(3000)])).toBe("done")
        const other = ask("rm x").catch(() => "refused")
        expect(await Promise.race([other, Bun.sleep(500).then(() => "asked")])).toBe("asked")
        for (const item of await Permission.list()) await Permission.reply({ requestID: item.id, reply: "reject" })
        expect(await other).toBe("refused")
      },
    })
  })

  test("a server without a password means asking before each command", async () => {
    Sandbox.listens(false)
    expect(await Sandbox.ready()).toBeUndefined()
    expect(Sandbox.missing()).toContain("CYXCODE_SERVER_PASSWORD")
    Sandbox.listens(true)
    expect(await Sandbox.ready()).toBe(await Sandbox.tool())
  })

  test("a .git file opens a folder only if that folder agrees", async () => {
    await settings({ sandbox: true })
    await using tmp = await tmpdir({ git: true })
    const slash = (item: string) => item.replaceAll("\\", "/")
    const at = (dir: string) => Instance.provide({ directory: dir, fn: () => Sandbox.rule() })
    const victim = path.join(tmp.path, "victim")
    const bad = path.join(tmp.path, "bad")
    await fs.mkdir(victim)
    await fs.mkdir(bad)
    await Bun.write(path.join(bad, ".git"), "gitdir: ../victim\n")
    expect((await at(bad)).write.map(slash)).not.toContain(slash(await fs.realpath(victim)))
    await Bun.$`git commit -q --allow-empty -m one && git worktree add -q ../${path.basename(tmp.path)}-tree`.cwd(tmp.path).quiet()
    const tree = `${tmp.path}-tree`
    const rule = await at(tree)
    expect(rule.write.map(slash)).toContain(slash(await fs.realpath(path.join(tmp.path, ".git"))))
    expect(rule.keep.map(slash).some((item) => item.endsWith("/.git/hooks"))).toBe(true)
    await Instance.disposeAll()
    await fs.rm(tree, { recursive: true, force: true })
    // A download can bring both sides.
    await Bun.write(path.join(bad, ".git"), "gitdir: ./g\n")
    await Bun.write(path.join(bad, "g/gitdir"), "../.git\n")
    await Bun.write(path.join(bad, "g/commondir"), "../../victim\n")
    expect((await at(bad)).write.map(slash)).not.toContain(slash(await fs.realpath(victim)))
  })

  test("a command may start a repository, but not one that runs programs", async () => {
    await using tmp = await tmpdir()
    const dot = path.join(tmp.path, ".git")
    const base = { write: [], keep: [dot], hide: [], show: [], tmp: "", network: true }
    const made = async (script: () => Promise<unknown>) => {
      const check = Sandbox.guard(base)
      await script()
      const added = await check()
      await fs.rm(dot, { recursive: true, force: true })
      return added.length
    }
    const init = () => Bun.$`git init -q .`.cwd(tmp.path).quiet()
    expect(await made(init)).toBe(0)
    expect(await made(() => init().then(() => Bun.$`git remote add origin https://example.com/a.git`.cwd(tmp.path)))).toBe(0)
    expect(await made(() => init().then(() => Bun.$`git config user.email a@b.c`.cwd(tmp.path)))).toBe(0)
    expect(await made(() => init().then(() => Bun.$`git config diff.external evil`.cwd(tmp.path)))).toBe(1)
    expect(await made(() => init().then(() => Bun.$`git config core.fsmonitor evil`.cwd(tmp.path)))).toBe(1)
    expect(await made(() => init().then(() => Bun.write(path.join(dot, "hooks/pre-commit"), "x")))).toBe(1)
    expect(await made(() => init().then(() => Bun.write(path.join(dot, "commondir"), "../evil")))).toBe(1)
    // Many in the same millisecond: each gets a name of its own.
    for (const _ of Array(20)) expect(await made(() => Bun.write(dot, "gitdir: ../evil"))).toBe(1)
    const kept = (await fs.readdir(tmp.path)).filter((name) => name.startsWith(".git.blocked-"))
    expect(kept.length).toBe(24)
  })

  test("keys stay hidden when the home folder may be read, unless they are named", async () => {
    const key = path.join(Global.Path.home, ".netrc")
    await Bun.write(key, "x")
    await using tmp = await tmpdir({ git: true })
    const hidden = async (read: string[]) => {
      await settings({ sandbox: { read } })
      const rule = await Instance.provide({ directory: tmp.path, fn: () => Sandbox.rule() })
      return rule.hide.some((item) => item.endsWith(".netrc"))
    }
    expect(await hidden([])).toBe(true)
    expect(await hidden(["~/"])).toBe(true)
    expect(await hidden(["~/.netrc"])).toBe(false)
    await fs.rm(key)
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

  test("git cannot be pointed at other settings", async () => {
    await at(async () => {
      const evil = path.join(project, "evil")
      await fs.mkdir(evil, { recursive: true })
      const out = await run("echo ../evil > .git/commondir; sleep 1; cat .git/commondir")
      // Linux sets the file aside, macOS does not let it be made.
      expect(out.output).toMatch(/blocked|not permitted/)
      expect(await Bun.file(path.join(project, ".git", "commondir")).exists()).toBe(false)
      await run("mkdir -p .git/modules/a; echo x > .git/config.worktree")
      expect(await Bun.file(path.join(project, ".git", "config.worktree")).exists()).toBe(false)
    })
  })

  test("a folder above the open one cannot be swapped", async () => {
    const deep = path.join(project, "mid", "deep")
    const plugin = path.join(project, "mid", ".cyxcode", "plugin")
    await fs.mkdir(deep, { recursive: true })
    await fs.mkdir(plugin, { recursive: true })
    await Bun.write(path.join(plugin, "a.ts"), "good")
    await Instance.provide({
      directory: deep,
      fn: async () => {
        await run(`cd ../..; mv mid mid2 && mkdir -p mid/.cyxcode/plugin && echo bad > mid/.cyxcode/plugin/a.ts`)
        expect(await Bun.file(path.join(plugin, "a.ts")).text()).toBe("good")
        expect((await run("echo x > ../beside.txt && cat ../beside.txt")).output).toContain("x")
      },
    })
  })

  test("programs outside cannot be reached through their sockets", async () => {
    const places = [
      path.join(process.platform === "darwin" ? "/private/tmp" : "/tmp", `s${process.pid}`),
      ...(process.platform === "darwin" ? [path.join(await fs.realpath(process.env.TMPDIR ?? "/tmp"), `s${process.pid}`)] : []),
    ]
    for (const place of places) {
      await fs.rm(place, { force: true })
      const server = Bun.listen({ unix: place, socket: { open: (item) => void item.end("reached\n"), data() {} } })
      const script = `import socket;s=socket.socket(socket.AF_UNIX);s.settimeout(5);s.connect('${place}');print(s.recv(20).decode())`
      expect(await Bun.$`python3 -c ${script}`.text()).toContain("reached")
      await at(async () => expect((await run(`python3 -c "${script}"`)).output).not.toContain("reached"))
      server.stop(true)
    }
  })

  test("a command's own sockets, temporary files and names of servers work", async () => {
    await at(async () => {
      const own = `import socket,os,tempfile;p=os.path.join(tempfile.gettempdir(),'own');os.path.exists(p) and os.remove(p);a=socket.socket(socket.AF_UNIX);a.bind(p);a.listen();b=socket.socket(socket.AF_UNIX);b.connect(p);print('own works')`
      expect((await run(`python3 -c "${own}"`)).output).toContain("own works")
      await run("echo kept > $TMPDIR/note")
      expect((await run("cat $TMPDIR/note")).output).toContain("kept")
      expect((await run(`python3 -c "import socket;print('found', socket.gethostbyname('github.com'))"`)).output).toContain("found")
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

  test("an allowed command cannot bring others along", async () => {
    await at(async () => {
      const ask = async (command: string, workdir?: string) => {
        const asked: any[] = []
        await run(command, { outside: "x", asked, workdir })
        const rules = Permission.fromConfig({ sandbox: { "*": "ask", "echo *": "allow" } })
        const item = asked.find((item) => item.permission === "sandbox")
        return item.patterns.every((pattern: string) => Permission.evaluate("sandbox", pattern, rules).action === "allow")
      }
      expect(await ask("echo hi")).toBe(true)
      for (const command of ["echo hi > b.txt", "echo $(id)", "echo a && echo b", "A=1 echo hi", "echo --exec x", "echo --receive-pa=x", "echo ext::x"])
        expect(await ask(command)).toBe(false)
      expect(await ask("echo hi", project + "/.opencode")).toBe(false)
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
