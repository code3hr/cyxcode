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
    // Backticks read backslashes once more, even between single quotes.
    if (node.type === "command_substitution" && node.text.startsWith("`") && /[\\`]/.test(hit.value)) return
    if (node.type === "command_substitution" || node.type === "process_substitution") return bare(hit.value)
    return up(node.parent)
  }
  return up(tree.rootNode.descendantForIndex(hit.start, hit.end))
}

const bare = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
