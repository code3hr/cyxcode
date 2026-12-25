/**
 * Runs the AI's shell commands where they can only change the project.
 *
 * Linux uses bubblewrap (`bwrap`), macOS the built-in `sandbox-exec`. A command can write to the project, a
 * temporary folder and its own package caches, and cannot see keys and sign-ins. Everything else is read-only.
 *
 * Only the user's own settings switch this on or widen it: a cloned project must not decide how it is confined.
 */

import { execFile } from "child_process"
import fs from "fs/promises"
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "fs"
import path from "path"
import { Config } from "@/config/config"
import { Global } from "@/global"
import { Instance } from "@/project/instance"
import { lazy } from "@/util/lazy"
import { Log } from "@/util/log"
import { which } from "@/util/which"

export namespace Sandbox {
  const log = Log.create({ service: "sandbox" })

  export type Rule = {
    /** Can be changed */
    write: string[]
    /** Inside `write`, but cannot be changed */
    keep: string[]
    /** Cannot be seen */
    hide: string[]
    /** Inside `hide`, but can be read */
    show: string[]
    /** Stands in for the temporary folder: sockets in the real one lead to programs outside, such as tmux */
    tmp: string
    network: boolean
  }

  // Keys and sign-ins, relative to the home folder.
  const SECRETS = [
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".docker",
    ".password-store",
    ".netrc",
    ".git-credentials",
    ".npmrc",
    ".yarnrc.yml",
    ".pypirc",
    ".gem/credentials",
    ".m2/settings.xml",
    ".terraform.d/credentials.tfrc.json",
    ".1password",
    ".claude/.credentials.json",
    ".codex/auth.json",
    ".gemini",
    ".local/share/opencode/auth.json",
    ".config/op",
    ".config/rclone",
    ".config/gh",
    ".config/gcloud",
    ".config/git/credentials",
    ".local/share/keyrings",
    ".cargo/credentials.toml",
    ".Xauthority",
    ".mozilla",
    ".config/google-chrome",
    ".config/chromium",
    ".config/BraveSoftware",
    ".config/microsoft-edge",
    ".config/vivaldi",
    "snap/firefox",
    "snap/chromium",
    ".var/app/org.mozilla.firefox",
    ".var/app/com.google.Chrome",
    ".var/app/org.chromium.Chromium",
    ".var/app/com.brave.Browser",
    "Library/Keychains",
    "Library/Cookies",
    "Library/Application Support/Google/Chrome",
    "Library/Application Support/Firefox",
    "Library/Application Support/BraveSoftware",
    "Library/Application Support/Microsoft Edge",
    "Library/Application Support/Arc",
    "Library/Safari",
  ]

  const TEMP = ["/tmp", "/var/tmp"]

  // Programs the project starts later would read these, outside the sandbox.
  const SETTINGS = [".cyxcode", ".opencode", "opencode.json", "opencode.jsonc"]

  // In a settings folder, these run code or steer the AI. CyxCode itself adds memories and notes next to them.
  const CODE = [
    "opencode.json",
    "opencode.jsonc",
    ...["plugin", "tool", "command", "agent", "mode", "skill"].flatMap((name) => [name, name + "s"]),
  ]

  // Sockets in /run start programs outside the sandbox (D-Bus, Docker, WSL). These are needed and harmless.
  const RUN = [
    "/run/systemd/resolve",
    "/run/resolvconf",
    "/run/NetworkManager/resolv.conf",
    "/run/current-system",
    "/run/opengl-driver",
  ]

  const PRIVATE = /(^|_)(api_?key|key|token|secret|password|passwd|pwd|credentials?|auth)$/i
  const LINKS = ["TMUX", "STY", "SSH_AUTH_SOCK", "GPG_AGENT_INFO", "DBUS_SESSION_BUS_ADDRESS", "WSL_INTEROP", "DOCKER_HOST"]

  export async function settings() {
    const cfg = (await Config.getGlobal()).sandbox
    if (cfg === true) return { enabled: true }
    return cfg || { enabled: false }
  }

  export async function enabled() {
    return (await settings()).enabled !== false
  }

  /** The program that confines commands here, if it works. */
  export const tool = lazy(async () => {
    const file = {
      linux: ["/usr/bin/bwrap", "/run/current-system/sw/bin/bwrap"].find((item) => existsSync(item)) ?? which("bwrap"),
      darwin: "/usr/bin/sandbox-exec",
    }[process.platform as string]
    if (!file) return
    const args =
      process.platform === "darwin"
        ? ["-p", "(version 1)(allow default)", "/usr/bin/true"]
        : ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-pid", "--", "/bin/sh", "-c", "true"]
    const ok = await new Promise<boolean>((resolve) =>
      execFile(file, args, { timeout: 10_000 }, (err) => {
        if (err) log.warn("sandbox does not work here", { file, error: err.message })
        resolve(!err)
      }),
    )
    return ok ? file : undefined
  })

  // A command could ask CyxCode's own server to run something outside.
  const server = { open: false }
  export const listens = (password: boolean) => void (server.open = !password)

  /** The program to use now, if commands can be confined. */
  export const ready = async () => (server.open ? undefined : tool())

  /** Why there is no sandbox, for the user. */
  export function missing() {
    if (server.open)
      return "The sandbox needs a password on CyxCode's server, or commands could use the server to get out. Set CYXCODE_SERVER_PASSWORD."
    if (process.platform === "linux")
      return "The sandbox needs the program bubblewrap (bwrap), and it is missing or not allowed to run here."
    if (process.platform === "darwin") return "The sandbox does not work on this Mac."
    return "The sandbox does not work on Windows yet."
  }

  const real = (file: string) => {
    if (!existsSync(file)) return path.resolve(file)
    // Bun on macOS cannot resolve a socket itself, only the folder it is in.
    if (statSync(file).isSocket()) return path.join(realpathSync(path.dirname(file)), path.basename(file))
    return realpathSync(file)
  }
  const inside = (root: string, file: string) => file === root || file.startsWith(root === "/" ? root : root + "/")
  const uniq = (list: string[]) => [...new Set(list)]
  const expand = (file: string) => (file.startsWith("~/") ? path.join(Global.Path.home, file.slice(2)) : file)

  /** From the current folder up to the top of the project: settings are read from each of them. */
  function levels(dir: string, top: string): string[] {
    if (dir === top || !inside(top, dir)) return [dir]
    return [dir, ...levels(path.dirname(dir), top)]
  }

  /**
   * Git's own folders for this project: a linked worktree or a submodule keeps them elsewhere. The `.git` file that
   * says where can come with a download or from a command, so the other side has to confirm it.
   */
  async function git(top: string) {
    const dot = path.join(top, ".git")
    const stat = await fs.stat(dot).catch(() => undefined)
    if (!stat) return { write: [], keep: [] }
    if (stat.isDirectory()) return { write: [dot], keep: guarded(dot) }
    const text = (file: string) => fs.readFile(file, "utf8").then((data) => data.trim(), () => "")
    const dir = path.resolve(top, (await text(dot)).replace(/^gitdir:\s*/, ""))
    const back = await text(path.join(dir, "gitdir"))
    const home = (await text(path.join(dir, "config"))).match(/^\s*worktree\s*=\s*(.+?)\s*$/m)?.[1]
    const common = back ? path.resolve(dir, (await text(path.join(dir, "commondir"))) || ".") : dir
    // Its place counts too: only the owner of a repository can put something in its `worktrees` folder.
    const linked =
      back !== "" &&
      real(path.resolve(dir, back)) === real(dot) &&
      path.dirname(real(dir)) === path.join(real(common), "worktrees")
    const module = !back && home !== undefined && real(path.resolve(dir, home)) === real(top)
    if (!linked && !module) return { write: [], keep: [dot] }
    const own = ["config.worktree", "commondir", "gitdir"].map((name) => path.join(dir, name))
    return { write: [dir, common], keep: [dot, ...guarded(common), ...own] }
  }

  // What git reads to decide which programs it starts.
  const guarded = (dir: string) =>
    ["hooks", "config", "config.worktree", "commondir", "modules"].map((name) => path.join(dir, name))

  /** A `.git` folder that a command made: only what `git init` and `git clone` write there. */
  function harmless(dir: string) {
    if (!lstatSync(dir).isDirectory()) return false
    if (["config.worktree", "commondir", "modules"].some((name) => existsSync(path.join(dir, name)))) return false
    const hooks = path.join(dir, "hooks")
    const file = path.join(dir, "config")
    if ([hooks, file].some((item) => lstatSync(item, { throwIfNoEntry: false })?.isSymbolicLink())) return false
    if (existsSync(hooks) && readdirSync(hooks).some((name) => !name.endsWith(".sample"))) return false
    if (!existsSync(file)) return true
    return readFileSync(file, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .every(
        (line) =>
          /^\[(?:core|user|(?:remote|branch) "[^"\\]+")\]$/.test(line) ||
          /^(?:repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|precomposeunicode|fetch|merge|remote|name|email) = [^\\"]*$/.test(line) ||
          /^url = (?:https?:\/\/|git@|ssh:\/\/|[.\/])(?!.*::)[^\\"]*$/.test(line),
      )
  }

  export const box = () => path.join(Global.Path.cache, "sandbox")

  /** Files that earlier commands left in the sandbox's own temporary folder. */
  const tidy = lazy(async (): Promise<string> => {
    const dir = path.join(box(), "tmp")
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    const old = Date.now() - 7 * 24 * 60 * 60 * 1000
    await Promise.all(
      (await fs.readdir(dir)).map(async (name) => {
        const file = path.join(dir, name)
        const stat = await fs.lstat(file).catch(() => undefined)
        if (stat && stat.mtimeMs < old) await fs.rm(file, { recursive: true, force: true }).catch(() => {})
      }),
    )
    return real(dir)
  })

  /**
   * What a command may do. Only the user's own settings widen it: an answer about one folder is no answer about
   * everything a command may change.
   */
  export async function rule(): Promise<Rule> {
    const cfg = await settings()
    const top = Instance.worktree === "/" ? Instance.directory : Instance.worktree
    const repo = await git(top)
    const list = levels(Instance.directory, top)
    const write = (cfg.write ?? []).map(expand)
    const read = (cfg.read ?? []).map(expand)
    const seen = [...write, ...read].map(real)
    const tmp = await tidy()
    return {
      // Each folder up to the top is listed on its own: Linux then refuses to move it away with what it protects.
      write: uniq(
        [
          ...list,
          top,
          ...repo.write,
          box(),
          // A Mac cannot give a command its own /tmp.
          ...(process.platform === "darwin" ? TEMP : []),
          ...write,
        ].map(real),
      ).filter((item) => existsSync(item)),
      keep: uniq([
        ...list.flatMap((dir) => SETTINGS.map((name) => path.join(dir, name))),
        ...list.filter((dir) => dir !== top || !existsSync(path.join(top, ".git"))).map((dir) => path.join(dir, ".git")),
        ...repo.keep,
      ]).map(real),
      hide: uniq(
        [
          ...SECRETS.map((item) => path.join(Global.Path.home, item)),
          Global.Path.data,
          Global.Path.state,
          Global.Path.config,
          process.env.SSH_AUTH_SOCK ?? "",
          ...(cfg.hide ?? []).map(expand),
        ]
          .filter(Boolean)
          .map(real),
        // Opening the home folder does not open the keys in it. Those have to be named.
      ).filter((item) => existsSync(item) && !seen.includes(item)),
      show: uniq([path.join(Global.Path.data, "tool-output"), path.join(Global.Path.data, "plans"), ...read])
        .map(real)
        .filter((item) => existsSync(item)),
      tmp,
      network: cfg.network !== false,
    }
  }

  /** The environment without keys, and with package caches the sandbox may fill. */
  export function env(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const dir = (name: string) => path.join(box(), name)
    return {
      ...Object.fromEntries(Object.entries(input).filter(([key]) => !PRIVATE.test(key) && !LINKS.includes(key))),
      npm_config_cache: dir("npm"),
      npm_config_store_dir: dir("pnpm"),
      YARN_CACHE_FOLDER: dir("yarn"),
      BUN_INSTALL_CACHE_DIR: dir("bun"),
      PIP_CACHE_DIR: dir("pip"),
      UV_CACHE_DIR: dir("uv"),
      CARGO_HOME: dir("cargo"),
      GOCACHE: dir("go-build"),
      GOMODCACHE: dir("go-mod"),
      GRADLE_USER_HOME: dir("gradle"),
      CCACHE_DIR: dir("ccache"),
      ...Object.fromEntries(
        ["TMPDIR", "TMP", "TEMP"].map((name) => [name, process.platform === "darwin" ? dir("tmp") : "/tmp"]),
      ),
      CYXCODE_SANDBOX: "1",
    }
  }

  export function linux(rule: Rule, stat: (file: string) => "dir" | "file" | undefined) {
    const veiled = (file: string) => rule.hide.some((dir) => dir !== file && inside(dir, file))
    const sort = (list: string[]) => list.toSorted((a, b) => a.length - b.length)
    const dirs = rule.hide.filter((item) => stat(item) === "dir")
    return [
      ...["--die-with-parent", "--new-session", "--unshare-pid", "--unshare-ipc"],
      ...(rule.network ? [] : ["--unshare-net"]),
      ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/run"],
      ...TEMP.flatMap((item) => ["--bind", rule.tmp, item]),
      ...RUN.flatMap((item) => ["--ro-bind-try", item, item]),
      ...sort(rule.write).flatMap((item) => ["--bind", item, item]),
      ...sort(dirs).flatMap((item) => ["--tmpfs", item]),
      ...rule.hide.filter((item) => !dirs.includes(item)).flatMap((item) => ["--ro-bind", "/dev/null", item]),
      // The project itself can be in a hidden folder: CyxCode keeps its worktrees with its data.
      ...sort(rule.show.filter(veiled)).flatMap((item) => ["--ro-bind", item, item]),
      ...sort(rule.write.filter(veiled)).flatMap((item) => ["--bind", item, item]),
      ...sort(dirs).flatMap((item) => ["--remount-ro", item]),
      ...rule.keep.filter((item) => stat(item)).flatMap((item) => ["--ro-bind", item, item]),
    ]
  }

  export function mac(rule: Rule) {
    const text = (file: string) => `"${file.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
    const tree = (list: string[]) => list.map((item) => `(subpath ${text(item)})`).join(" ")
    const veiled = (file: string) => rule.hide.some((dir) => inside(dir, file))
    const up = (file: string): string[] => (path.dirname(file) === file ? [] : [file, ...up(path.dirname(file))])
    const when = (list: string[], line: string) => (list.length ? [line] : [])
    const show = rule.show.filter(veiled)
    const write = rule.write.filter(veiled)
    const own = [rule.tmp, ...rule.write.filter((item) => !TEMP.includes(item.replace(/^\/private/, "")))]
    return [
      "(version 1)",
      "(allow default)",
      "(deny file-write*)",
      `(allow file-write* ${tree(rule.write)} (subpath "/dev"))`,
      ...when(rule.hide, `(deny file-read* file-write* ${tree(rule.hide)})`),
      ...when(show, `(allow file-read* ${tree(show)})`),
      ...when(write, `(allow file-read* file-write* ${tree(write)})`),
      ...when(rule.keep, `(deny file-write* ${tree(rule.keep)})`),
      // Moving a folder away would take its protection with it.
      ...when(
        [...rule.keep, ...rule.hide],
        `(deny file-write-unlink ${uniq([...rule.keep, ...rule.hide].flatMap(up))
          .map((item) => `(literal ${text(item)})`)
          .join(" ")})`,
      ),
      // Nothing may be started or steered outside.
      "(deny lsopen)",
      "(deny appleevent-send)",
      "(deny job-creation)",
      "(deny signal)",
      "(allow signal (target same-sandbox))",
      "(deny process-info*)",
      "(allow process-info* (target same-sandbox))",
      // Sockets lead to programs outside, such as tmux or Docker. Names of servers are looked up through the last one.
      `(deny network-outbound ${tree(["/private", "/Users", "/var", "/tmp", Global.Path.home])})`,
      ...when(own, `(allow network-outbound ${tree(own)})`),
      ...(rule.network ? ['(allow network-outbound (literal "/private/var/run/mDNSResponder"))'] : [

            '(deny network* (remote ip "*:*"))',
            '(deny network* (local ip "*:*"))',
            '(allow network-bind network-inbound (local ip "localhost:*"))',
            '(allow network-outbound (remote ip "localhost:*"))',
          ]),
    ].join("\n")
  }

  /** Whether a failed command's output looks like the sandbox stopped it. */
  export function refused(output: string, rule: Rule) {
    if (/read-only file system|operation not permitted|permission denied|EROFS|EPERM|EACCES|device or resource busy/i.test(output))
      return true
    if (/authentication failed|could not read username|publickey|not logged in|credentials/i.test(output)) return true
    return !rule.network && /could not resolve|ENOTFOUND|EAI_AGAIN|network is unreachable|ENETUNREACH/i.test(output)
  }

  const kind = (file: string) => {
    if (!existsSync(file)) return
    return statSync(file).isDirectory() ? "dir" : "file"
  }

  /**
   * Linux can only protect what exists. Call this before a command. The result sets aside protected files that the
   * command added, and returns their names. Call it while the command runs too: git trusts such a file at once.
   */
  export function guard(rule: Rule) {
    const missing = rule.keep
      .flatMap((item) =>
        [".cyxcode", ".opencode"].includes(path.basename(item)) ? CODE.map((name) => path.join(item, name)) : [item],
      )
      .filter((item) => !existsSync(item))
    return async () => {
      const added = missing.filter(
        (item) => existsSync(item) && !(path.basename(item) === ".git" && harmless(item)),
      )
      await Promise.all(added.map((item) => fs.rename(item, `${item}.blocked-${crypto.randomUUID().slice(0, 8)}`)))
      return added
    }
  }

  export function wrap(input: { file: string; rule: Rule; shell: string; command: string }) {
    const run = [input.shell, "-c", input.command]
    if (process.platform === "darwin") return [input.file, "-p", mac(input.rule), ...run]
    return [input.file, ...linux(input.rule, kind), "--", ...run]
  }
}
