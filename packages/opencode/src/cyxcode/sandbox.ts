/**
 * Runs the AI's shell commands where they can only change the project.
 *
 * Linux uses bubblewrap (`bwrap`), macOS the built-in `sandbox-exec`. A command can write to the project, the
 * temporary folder and its own package caches, and cannot see keys and sign-ins. Everything else is read-only.
 *
 * Only the user's own settings switch this on or widen it: a cloned project must not decide how it is confined.
 */

import { execFile } from "child_process"
import fs from "fs/promises"
import { existsSync, realpathSync, statSync } from "fs"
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
    ".pypirc",
    ".config/gh",
    ".config/gcloud",
    ".config/git/credentials",
    ".local/share/keyrings",
    ".cargo/credentials.toml",
    ".Xauthority",
    ".mozilla",
    ".config/google-chrome",
    ".config/chromium",
    "Library/Keychains",
    "Library/Cookies",
    "Library/Application Support/Google/Chrome",
    "Library/Application Support/Firefox",
  ]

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
  const LINKS = ["SSH_AUTH_SOCK", "GPG_AGENT_INFO", "DBUS_SESSION_BUS_ADDRESS", "WSL_INTEROP", "DOCKER_HOST"]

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

  /** Why there is no sandbox, for the user. */
  export function missing() {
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

  /** Git's own folders for this project: a linked worktree keeps them elsewhere. */
  async function git(top: string) {
    const dot = path.join(top, ".git")
    const stat = await fs.stat(dot).catch(() => undefined)
    if (!stat) return { write: [], keep: [] }
    if (stat.isDirectory()) return { write: [dot], keep: [path.join(dot, "hooks"), path.join(dot, "config")] }
    const dir = path.resolve(top, (await fs.readFile(dot, "utf8")).replace(/^gitdir:\s*/, "").trim())
    const link = await fs.readFile(path.join(dir, "commondir"), "utf8").catch(() => ".")
    const common = path.resolve(dir, link.trim())
    return {
      write: [dir, common],
      keep: [dot, path.join(common, "hooks"), path.join(common, "config"), path.join(dir, "config.worktree")],
    }
  }

  export const box = () => path.join(Global.Path.cache, "sandbox")

  export async function rule(input: { write?: string[]; show?: string[] } = {}): Promise<Rule> {
    const cfg = await settings()
    const top = Instance.worktree === "/" ? Instance.directory : Instance.worktree
    const repo = await git(top)
    const asked = [...(input.write ?? []), ...(cfg.write ?? []).map(expand)].map(real)
    const seen = [...asked, ...[...(input.show ?? []), ...(cfg.read ?? []).map(expand)].map(real)]
    await fs.mkdir(box(), { recursive: true })
    return {
      write: uniq(
        [
          Instance.directory,
          top,
          ...repo.write,
          "/tmp",
          "/var/tmp",
          process.env.TMPDIR ?? "/tmp",
          box(),
          ...asked,
        ].map(real),
      ).filter((item) => existsSync(item)),
      keep: uniq([
        ...levels(Instance.directory, top).flatMap((dir) => SETTINGS.map((name) => path.join(dir, name))),
        ...repo.keep,
      ]).map(real),
      hide: uniq(
        [
          ...SECRETS.map((item) => path.join(Global.Path.home, item)),
          Global.Path.data,
          Global.Path.state,
          "/tmp/.X11-unix",
          process.env.SSH_AUTH_SOCK ?? "",
          ...(cfg.hide ?? []).map(expand),
        ]
          .filter(Boolean)
          .map(real),
      ).filter((item) => existsSync(item) && !seen.some((dir) => inside(dir, item))),
      show: uniq([
        path.join(Global.Path.data, "tool-output"),
        path.join(Global.Path.data, "plans"),
        ...(input.show ?? []),
        ...(cfg.read ?? []).map(expand),
      ])
        .map(real)
        .filter((item) => existsSync(item)),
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
      '(deny network-outbound (literal "/private/var/run/docker.sock"))',
      ...(rule.network ? [] : [
            "(deny network*)",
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
   * Linux can only protect what exists. Call this before a command; the result then sets aside protected files that
   * the command added, and returns their names.
   */
  export function guard(rule: Rule) {
    const missing = rule.keep
      .flatMap((item) =>
        [".cyxcode", ".opencode"].includes(path.basename(item)) ? CODE.map((name) => path.join(item, name)) : [item],
      )
      .filter((item) => !existsSync(item))
    return async () => {
      const added = missing.filter((item) => existsSync(item))
      await Promise.all(added.map((item) => fs.rename(item, `${item}.blocked-${Date.now()}`)))
      return added
    }
  }

  export function wrap(input: { file: string; rule: Rule; shell: string; command: string }) {
    const run = [input.shell, "-c", input.command]
    if (process.platform === "darwin") return [input.file, "-p", mac(input.rule), ...run]
    return [input.file, ...linux(input.rule, kind), "--", ...run]
  }
}
