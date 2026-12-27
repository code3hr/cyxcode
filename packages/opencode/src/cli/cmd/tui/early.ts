import { win32DisableProcessedInput } from "./win32"

declare global {
  const CYXCODE_WORKER_PATH: string
}

export function env() {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  )
}

/**
 * The worker loads as much as the program itself. `src/index.ts` imports this file first, so that a plain
 * `cyxcode` loads both at the same time. The worker does nothing until it is told to start.
 */
function early() {
  if (typeof CYXCODE_WORKER_PATH === "undefined") return
  const args = process.argv.slice(2)
  if (args.length > 1 || !["", "-c", "--continue"].includes(args[0] ?? "")) return
  if (!process.stdin.isTTY) return
  // Before any worker, so that Ctrl+C cannot kill the process group.
  win32DisableProcessedInput()
  return new Worker(CYXCODE_WORKER_PATH, { env: env() })
}

const first = early()

export function spawn(file: string | URL) {
  return first ?? new Worker(file, { env: env() })
}
