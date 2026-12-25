import type { Tree } from "web-tree-sitter"
import { Secrets } from "./secrets"

/**
 * Puts real values into a bash command. The model only sees a stand-in, so it cannot know that a password has a `$`
 * or an `&` in it: each value is written the way its place in the command needs. Returns nothing if there is no safe way.
 */
export function quote(tree: Tree, command: string, ids: RegExp, find: (id: string) => string | undefined) {
  const hits = [...command.matchAll(ids)].flatMap((hit) => {
    const value = find(hit[0])
    return value === undefined ? [] : [{ id: hit[0], start: hit.index, end: hit.index + hit[0].length, value }]
  })
  const parts = hits.map((hit) => ({ ...hit, text: place(tree, hit) }))
  if (parts.some((part) => part.text === undefined)) return
  parts.forEach((part) => Secrets.place(part.id, part.text!))
  return parts.reduceRight((out, part) => out.slice(0, part.start) + part.text + out.slice(part.end), command)
}

const SAFE = /^[\w@%+=:,./-]+$/

function place(tree: Tree, hit: { start: number; end: number; value: string }) {
  if (SAFE.test(hit.value)) return hit.value
  if (tree.rootNode.hasError || hit.value.includes("\0")) return
  // Git Bash on Windows loses one of two backslashes in any command it is given.
  if (process.platform === "win32" && /\\[\\$`"]/.test(hit.value)) return
  const start = tree.rootNode.descendantForIndex(hit.start, hit.end)
  if (nested(start, hit.start)) return
  const up = (node: ReturnType<typeof tree.rootNode.descendantForIndex>): string | undefined => {
    if (!node) return bare(hit.value)
    if (node.type === "raw_string") return hit.value.replaceAll("'", `'\\''`)
    if (node.type === "ansi_c_string") return hit.value.replace(/[\\']/g, "\\$&")
    if (node.type === "string") return hit.value.replace(/[\\$`"]/g, "\\$&")
    if (node.type === "comment") return "***"
    if (node.type === "heredoc_body") {
      const start = node.parent?.children.find((item) => item?.type === "heredoc_start")
      if (!start) return
      return /['"\\]/.test(start.text) ? hit.value : hit.value.replace(/[\\$`]/g, "\\$&")
    }
    if (node.type === "command_substitution" || node.type === "process_substitution") return bare(hit.value)
    return up(node.parent)
  }
  return up(start)
}

const CODE = /^(?:(?:ba|z|da|k)?sh|cmd|powershell|pwsh|python[\d.]*|node|bun|deno|ruby|php)$/
const base = (word: string) => word.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "")

/** Whether a command takes code from its input: `bash`, `sudo sh -s`, `ssh host`, but not `python app.py`. */
function reads(words: string[]) {
  const at = words.findIndex((word) => CODE.test(base(word)) || base(word) === "ssh")
  return at >= 0 && (base(words[at]) === "ssh" || words.slice(at + 1).every((word) => word.startsWith("-")))
}

type Node = ReturnType<Tree["rootNode"]["descendantForIndex"]>

/** Whether another program reads this text as code once more, with rules of its own. */
function nested(node: Node, at: number): boolean {
  if (!node) return false
  // Backticks are read twice.
  if (node.type === "command_substitution" && node.text.startsWith("`")) return true
  // `echo ... | bash`, and `cat <<EOF | bash`, where the text comes after the command.
  const next =
    node.type === "pipeline"
      ? node.descendantsOfType("command").filter((item) => item && item.startIndex > at)
      : node.type === "heredoc_redirect"
        ? node.descendantsOfType("command")
        : []
  if (next.some((item) => item && reads(item.children.flatMap((word) => (word ? [word.text] : []))))) return true
  const body = node.type === "redirected_statement" ? node.childForFieldName("body") : undefined
  const run = node.type === "command" ? node : body
  // Text that a program reads as its input: `bash <<EOF`.
  const fed = body ? at >= body.endIndex : !!run?.children.some((item) => item?.type === "herestring_redirect" && item.startIndex <= at)
  const words = (run?.children ?? []).flatMap((item) => (item && item.startIndex < at ? [item.text] : []))
  const names = words.map(base)
  if (names.some((item) => /^(?:eval|ssh|sed|gsed|g?awk|perl)$/.test(item))) return true
  const shell = names.some((item) => CODE.test(item))
  const code = fed || words.some((item) => /^-[a-z]{0,3}[cer]$|^-Command$|^--eval$|^\/c$/i.test(item))
  return (shell && code) || nested(node.parent, at)
}

const bare = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
