/**
 * Turns a failed command into the diagnosis shown in the session.
 *
 * A diagnosis is `final` when it is specific and offers a complete fix: only then may the
 * session skip the AI. Everything else is a hint, and the AI keeps working.
 */

import type { PatternMatch, PatternSkill } from "./types"
import { Template } from "./template"

const HEAD = 16_000
const TAIL = 48_000
const LINE = 2_000

/** Test reports quote errors that the tests are about. */
const report = /^[\s=]*(?:\S+:\s+)?\d+ (?:failed|passed|fail|pass|failing|passing)\b|^Tests:\s|^# fail \d|^test result: |^--- FAIL|[✕✗]/m
/** These commands print files and history, so an error in their output is usually content. */
const reader =
  /^\s*(?:grep|rg|ag|awk|sed|head|tail|less|git\s+(?:-\S+\s+)*(?:diff|log|show|grep|blame)|findstr|select-string)\b/i

const foreign: Partial<Record<NodeJS.Platform, RegExp>> = {
  win32: /\b(?:sudo|apt|brew|systemctl|lsof|iptables|ulimit|xcode-select)\b|\bsource venv/,
  darwin: /\b(?:apt|systemctl|iptables|ufw|free)\b/,
  linux: /\bxcode-select\b/,
}

export namespace Diagnosis {
  export type Info = ReturnType<typeof create>

  /** Remove terminal colors and bound the text, so matching stays fast on any output. */
  export function clean(output: string) {
    const text = output.length > HEAD + TAIL ? output.slice(0, HEAD) + "\n" + output.slice(-TAIL) : output
    return text
      .replace(/\u001b(?:\[[0-?]*[ -\/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?)/g, "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => (line.length > LINE ? line.slice(0, LINE) : line))
      .join("\n")
  }

  export function create(
    hit: { skill: PatternSkill; match: PatternMatch },
    output: string,
    command = "",
    platform: NodeJS.Platform = process.platform,
  ) {
    const pattern = hit.match.pattern
    const fixes = pattern.fixes
      .toSorted((a, b) => a.priority - b.priority)
      .flatMap((fix) => {
        if (fix.command && foreign[platform]?.test(fix.command)) return []
        const cmd = fix.command ? Template.command(fix.command, hit.match.captures) : undefined
        const note = fix.instructions && Template.render(fix.instructions, hit.match.captures)
        const description = Template.render(fix.description, hit.match.captures)
        return [{ description, command: cmd?.text, note, complete: cmd?.complete ?? !!note }]
      })
    const final =
      !pattern.hint && fixes.some((fix) => fix.complete) && !reader.test(command) && !report.test(clean(output))
    const lines = fixes.map((fix, i) => {
      const blank = fix.command && !fix.complete ? "  (fill in the parts in <>)" : ""
      return [`${i + 1}. ${fix.description}`, fix.command && `  ${fix.command}${blank}`, fix.note && `  ${fix.note}`]
        .filter(Boolean)
        .join("\n")
    })
    const text = final
      ? [
          `[CyxCode] Pattern matched: ${pattern.id} (${hit.skill.name})`,
          `[CyxCode] ${pattern.description}`,
          `[CyxCode] Suggested fixes:`,
          ...lines,
          `[CyxCode] Tokens saved by pattern match (no LLM needed for diagnosis)`,
        ]
      : [
          `[CyxCode hint] Possibly: ${pattern.description} (${pattern.id}). Broad match: check it against the output above.`,
          ...lines,
        ]
    return { id: pattern.id, skill: hit.skill.name, final, fixes, text: text.join("\n") + "\n" }
  }
}
