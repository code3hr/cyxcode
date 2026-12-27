import z from "zod"
import { spawn } from "child_process"
import { Tool } from "./tool"
import path from "path"
import DESCRIPTION from "./bash.txt"
import { Log } from "../util/log"
import { Instance } from "../project/instance"
import { lazy } from "@/util/lazy"
import { Language, type Node } from "web-tree-sitter"
import fs from "fs/promises"

import { Filesystem } from "@/util/filesystem"
import { fileURLToPath } from "url"
import { Flag } from "@/flag/flag.ts"
import { Shell } from "@/shell/shell"

import { BashArity } from "@/permission/arity"
import { Truncate } from "./truncate"
import { Plugin } from "@/plugin"
import { initCyxCode } from "@/cyxcode"
import { CyxWatch } from "@/cyxcode/watch"
import { Sandbox } from "@/cyxcode/sandbox"
import { shouldSkipPatternMatchFromMessages } from "@/cyxcode/pattern-match"

const MAX_METADATA_LENGTH = 30_000
const DEFAULT_TIMEOUT = Flag.CYXCODE_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS || 2 * 60 * 1000

export const log = Log.create({ service: "bash-tool" })

const resolveWasm = (asset: string) => {
  if (asset.startsWith("file://")) return fileURLToPath(asset)
  if (asset.startsWith("/") || /^[a-z]:/i.test(asset)) return asset
  const url = new URL(asset, import.meta.url)
  return fileURLToPath(url)
}

export const parser = lazy(async () => {
  const { Parser } = await import("web-tree-sitter")
  const { default: treeWasm } = await import("web-tree-sitter/tree-sitter.wasm" as string, {
    with: { type: "wasm" },
  })
  const treePath = resolveWasm(treeWasm)
  await Parser.init({
    locateFile() {
      return treePath
    },
  })
  const { default: bashWasm } = await import("tree-sitter-bash/tree-sitter-bash.wasm" as string, {
    with: { type: "wasm" },
  })
  const bashPath = resolveWasm(bashWasm)
  const bashLanguage = await Language.load(bashPath)
  const p = new Parser()
  p.setLanguage(bashLanguage)
  return p
})

const SANDBOX = `Sandbox: commands run in a sandbox. They can change the project, /tmp and package caches. /tmp is separate from the one other tools see, so keep files you also open with other tools in the project. Everything else is read-only; keys and sign-ins (~/.ssh, cloud and GitHub sign-ins, variables such as *_TOKEN) are not visible, and git's hooks and config cannot be changed. A command that needs these, such as \`git push\`, \`git remote add\`, \`gh\`, \`docker\` or a global install, needs \`outside\` with a short reason. Do not use \`outside\` for anything else.`

/** One program with plain arguments, none of which names another program to run. */
function simple(root: Node) {
  const list = root.namedChildren
  if (list.length !== 1 || list[0]?.type !== "command") return false
  const inner = ["variable_assignment", "command_substitution", "process_substitution", "file_redirect", "herestring_redirect"]
  if (list[0].descendantsOfType(inner).length > 0) return false
  return !/(?:^|\s)["']?(?:-c|--(?:exe|rec|upl|conf)[a-z-]*)|::/.test(list[0].text)
}

// TODO: we may wanna rename this tool so it works better on other shells
export const BashTool = Tool.define("bash", async () => {
  const shell = Shell.acceptable()
  const confined = await Sandbox.enabled()
  const box = confined ? await Sandbox.ready() : undefined
  log.info("bash tool using shell", { shell, confined, box })

  return {
    description:
      DESCRIPTION.replaceAll("${directory}", Instance.directory)
        .replaceAll("${maxLines}", String(Truncate.MAX_LINES))
        .replaceAll("${maxBytes}", String(Truncate.MAX_BYTES)) + (box ? "\n\n" + SANDBOX : ""),
    parameters: z.object({
      command: z.string().describe("The command to execute"),
      timeout: z.number().describe("Optional timeout in milliseconds").optional(),
      workdir: z
        .string()
        .describe(
          `The working directory to run the command in. Defaults to ${Instance.directory}. Use this instead of 'cd' commands.`,
        )
        .optional(),
      description: z
        .string()
        .describe(
          "Clear, concise description of what this command does in 5-10 words. Examples:\nInput: ls\nOutput: Lists files in current directory\n\nInput: git status\nOutput: Shows working tree status\n\nInput: npm install\nOutput: Installs package dependencies\n\nInput: mkdir foo\nOutput: Creates directory 'foo'",
        ),
      ...(box
        ? {
            outside: z
              .string()
              .optional()
              .describe(
                "Only when the command cannot work in the sandbox: one short sentence for the user on why it must run outside. The user is asked first.",
              ),
          }
        : {}),
    }),
    async execute(params, ctx) {
      return await CyxWatch.scope({
        sessionID: ctx.sessionID,
        messageID: ctx.messageID,
        prompt: params.description,
        fn: async () => {
      const cwd = params.workdir || Instance.directory
      if (params.timeout !== undefined && params.timeout < 0) {
        throw new Error(`Invalid timeout value: ${params.timeout}. Timeout must be a positive number.`)
      }
      const timeout = params.timeout ?? DEFAULT_TIMEOUT
      const tree = await parser().then((p) => p.parse(params.command))
      if (!tree) {
        throw new Error("Failed to parse command")
      }
      const directories = new Set<string>()
      if (!Instance.containsPath(cwd)) directories.add(cwd)
      const patterns = new Set<string>()
      const always = new Set<string>()

      for (const node of tree.rootNode.descendantsOfType("command")) {
        if (!node) continue

        // Get full command text including redirects if present
        let commandText = node.parent?.type === "redirected_statement" ? node.parent.text : node.text

        const command = []
        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i)
          if (!child) continue
          if (
            child.type !== "command_name" &&
            child.type !== "word" &&
            child.type !== "string" &&
            child.type !== "raw_string" &&
            child.type !== "concatenation"
          ) {
            continue
          }
          command.push(child.text)
        }

        // not an exhaustive list, but covers most common cases
        if (["cd", "rm", "cp", "mv", "mkdir", "touch", "chmod", "chown", "cat"].includes(command[0])) {
          for (const arg of command.slice(1)) {
            if (arg.startsWith("-") || (command[0] === "chmod" && arg.startsWith("+"))) continue
            const resolved = await fs.realpath(path.resolve(cwd, arg)).catch(() => "")
            log.info("resolved path", { arg, resolved })
            if (resolved) {
              const normalized =
                process.platform === "win32" ? Filesystem.windowsPath(resolved).replace(/\//g, "\\") : resolved
              if (!Instance.containsPath(normalized)) {
                const dir = (await Filesystem.isDir(normalized)) ? normalized : path.dirname(normalized)
                directories.add(dir)
              }
            }
          }
        }

        // cd covered by above check
        if (command.length && command[0] !== "cd") {
          patterns.add(commandText)
          always.add(BashArity.prefix(command).join(" ") + " *")
        }
      }

      if (directories.size > 0) {
        const globs = Array.from(directories).map((dir) => {
          // Preserve POSIX-looking paths with /s, even on Windows
          if (dir.startsWith("/")) return `${dir.replace(/[\\/]+$/, "")}/*`
          return path.join(dir, "*")
        })
        await ctx.ask({
          permission: "external_directory",
          patterns: globs,
          always: globs,
          metadata: {},
        })
      }

      if (patterns.size > 0) {
        await ctx.ask({
          permission: "bash",
          patterns: Array.from(patterns),
          always: Array.from(always),
          metadata: { command: params.command },
        })
      }

      const reason = "outside" in params && typeof params.outside === "string" ? params.outside : undefined
      if (confined && (!box || reason)) {
        // The user's "allow" for `git push *` means just that command, not what can be hung on it.
        const single = simple(tree.rootNode) && path.resolve(cwd) === path.resolve(Instance.directory)
        await ctx.ask({
          permission: "sandbox",
          patterns: [
            ...(patterns.size > 0 ? Array.from(patterns) : [params.command]),
            ...(single || !box ? [] : [`(more than one simple command) ${params.command}`]),
          ],
          always: box ? (single ? [params.command] : []) : Array.from(always),
          metadata: { command: params.command, reason: box ? reason : Sandbox.missing() },
        })
      }
      const rule = box && !reason ? await Sandbox.rule() : undefined
      const check = rule && Sandbox.guard(rule)
      const added = new Set<string>()
      const sweep = async () => (await check?.())?.forEach((item) => added.add(item))

      void CyxWatch.note({ kind: "shell.command", cmd: params.command, path: cwd }).catch(() => {})

      const shellEnv = await Plugin.trigger(
        "shell.env",
        { cwd, sessionID: ctx.sessionID, callID: ctx.callID },
        { env: {} },
      )
      const [file, ...args] =
        box && rule ? Sandbox.wrap({ file: box, rule, shell, command: params.command }) : [params.command]
      const proc = spawn(file, args, {
        shell: rule ? false : shell,
        cwd,
        env: {
          ...(rule ? Sandbox.env(process.env) : process.env),
          ...shellEnv.env,
        },
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: process.platform === "win32",
      })

      const timer = check && setInterval(() => void sweep().catch(() => {}), 100)
      let output = ""

      // Initialize metadata with empty output
      ctx.metadata({
        metadata: {
          output: "",
          description: params.description,
        },
      })

      const append = (chunk: Buffer) => {
        output += chunk.toString()
        ctx.metadata({
          metadata: {
            // truncate the metadata to avoid GIANT blobs of data (has nothing to do w/ what agent can access)
            output: output.length > MAX_METADATA_LENGTH ? output.slice(0, MAX_METADATA_LENGTH) + "\n\n..." : output,
            description: params.description,
          },
        })
      }

      proc.stdout?.on("data", append)
      proc.stderr?.on("data", append)

      let timedOut = false
      let aborted = false
      let exited = false

      const kill = () => Shell.killTree(proc, { exited: () => exited })

      if (ctx.abort.aborted) {
        aborted = true
        await kill()
      }

      const abortHandler = () => {
        aborted = true
        void kill()
      }

      ctx.abort.addEventListener("abort", abortHandler, { once: true })

      const timeoutTimer = setTimeout(() => {
        timedOut = true
        void kill()
      }, timeout + 100)

      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timeoutTimer)
          clearInterval(timer)
          ctx.abort.removeEventListener("abort", abortHandler)
        }

        proc.once("exit", () => {
          exited = true
          cleanup()
          resolve()
        })

        proc.once("error", (error) => {
          exited = true
          cleanup()
          reject(error)
        })
      })

      const resultMetadata: string[] = []
      await sweep()

      if (added.size > 0) {
        resultMetadata.push(
          `The sandbox does not let commands add files that run code or change settings. Renamed to *.blocked-*: ${[...added].join(", ")}. Use the edit or write tool for these.`,
        )
      }

      if (rule && proc.exitCode !== 0 && !timedOut && !aborted && Sandbox.refused(output, rule)) {
        resultMetadata.push(
          "This command ran in the sandbox, which may be why it failed. If it needs more than the sandbox allows, run it again with `outside` and a reason; the user is asked first.",
        )
      }

      if (timedOut) {
        resultMetadata.push(`bash tool terminated command after exceeding timeout ${timeout} ms`)
      }

      if (aborted) {
        resultMetadata.push("User aborted the command")
      }

      // Without this, a command that fails silently looks like one that worked.
      if (!output.trim() && proc.exitCode && !timedOut && !aborted) {
        resultMetadata.push(`The command failed with exit code ${proc.exitCode} and printed nothing.`)
      }

      if (resultMetadata.length > 0) {
        output += "\n\n<bash_metadata>\n" + resultMetadata.join("\n") + "\n</bash_metadata>"
      }

      // CyxCode: Pattern-based error recovery. A stopped command failed because it was stopped.
      let cyxMatched = false
      const skipPatternMatch = shouldSkipPatternMatchFromMessages(ctx.messages)
      if (!skipPatternMatch && !timedOut && !aborted && proc.exitCode !== 0 && proc.exitCode !== null) {
        const router = initCyxCode()
        // Ensure learned patterns are loaded before matching
        await router.ready
        const raw = output
        const found = router.diagnose(raw, params.command)
        if (found) output += "\n\n" + found.text
        if (found?.final) {
          cyxMatched = true
          output +=
            "[CyxCode] This error is known. Apply the fix that fits this project without analysing it again, check that it worked, and finish the user's request.\n"
          router.recordMatch(found.skill, found.id, raw)
          log.info("cyxcode pattern matched", { pattern: found.id, fixes: found.fixes.length })
        }
        if (!found?.final) router.recordMiss(ctx.messageID, raw, params.command, proc.exitCode)
      }

      return {
        title: params.description,
        metadata: {
          output: output.length > MAX_METADATA_LENGTH ? output.slice(0, MAX_METADATA_LENGTH) + "\n\n..." : output,
          exit: proc.exitCode,
          description: params.description,
          cyxcodeMatched: cyxMatched,
        },
        output,
      }
        },
      })
    },
  }
})
