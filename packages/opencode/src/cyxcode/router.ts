/**
 * Skill Router - Routes errors to matching pattern skills
 *
 * This is the core of CyxCode's pattern-first approach:
 * 1. Error occurs
 * 2. Router checks all skills for pattern match
 * 3. If match found -> execute fix (FREE, no LLM tokens)
 * 4. If no match -> fall through to LLM (costs tokens)
 */

import type { PatternSkill, PatternMatch, SkillContext, SkillResult, SkillRegistry } from "./types"
import { Log } from "../util/log"
import { CyxAudit } from "./audit"
import { PendingCapture } from "./learned"
import { affinity } from "./base-skill"
import { Diagnosis } from "./diagnose"
import { State } from "../project/state"
import { context } from "../project/context"
import path from "node:path"

const log = Log.create({ service: "cyxcode-router" })

/** What a project learned about itself beats what ships with CyxCode. */
const tiers: Record<string, number | undefined> = { learned: 2, "global-learned": 1 }

export class SkillRouterImpl implements SkillRegistry {
  ready?: Promise<void>
  /** Which versions of the learned pattern files are loaded */
  stamp?: string
  private skills: Map<string, PatternSkill> = new Map()

  // Stats tracking
  private matchCount = 0
  private missCount = 0
  private tokensSaved = 0

  /**
   * Register a skill
   */
  register(skill: PatternSkill): void {
    if (this.skills.has(skill.name)) {
      log.warn("Overwriting existing skill", { name: skill.name })
    }
    this.skills.set(skill.name, skill)
    log.debug("Registered skill", {
      name: skill.name,
      patterns: skill.patterns.length,
    })
  }

  /** Remove a skill, for example when its last pattern was removed */
  unregister(name: string): void {
    this.skills.delete(name)
  }

  /**
   * Get all registered skills
   */
  all(): PatternSkill[] {
    return Array.from(this.skills.values())
  }

  /**
   * Get a skill by name
   */
  get(name: string): PatternSkill | undefined {
    return this.skills.get(name)
  }

  /**
   * Find all patterns that match an error, best first: specific before broad,
   * learned before built-in, then the tool the command used.
   */
  findMatching(error: string, command?: string): Array<{ skill: PatternSkill; match: PatternMatch }> {
    const text = Diagnosis.clean(error)
    const rank = (hit: { skill: PatternSkill; match: PatternMatch }) => [
      hit.match.pattern.hint ? 0 : 1,
      tiers[hit.skill.name] ?? 0,
      affinity(hit.match.pattern.category, command),
    ]
    return this.all()
      .flatMap((skill) => {
        const found = skill.matches?.(text, command) ?? [skill.match(text, command)]
        return found.flatMap((match) => (match ? [{ skill, match }] : []))
      })
      .map((hit) => ({ hit, rank: rank(hit) }))
      .toSorted((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2])
      .map((item) => item.hit)
  }

  /** Diagnose a failed command. `final` tells whether the AI can be skipped. */
  diagnose(output: string, command?: string, platform?: NodeJS.Platform): Diagnosis.Info | undefined {
    const best = this.findMatching(output, command)[0]
    if (!best) return
    return Diagnosis.create(best, output, command, platform)
  }

  /**
   * Route an error to the best matching skill and execute fix
   */
  async route(ctx: SkillContext): Promise<SkillResult | null> {
    const matches = this.findMatching(ctx.errorOutput)

    if (matches.length === 0) {
      this.missCount++
      log.debug("No pattern match", {
        errorLength: ctx.errorOutput.length,
        totalPatterns: this.totalPatterns(),
      })

      // Emit pattern miss audit event
      CyxAudit.record("cyxcode.pattern.miss", {
        tokensUsed: Math.round(ctx.errorOutput.length * 0.25), // Estimate tokens
        errorOutput: ctx.errorOutput.slice(0, 500),
      }).catch(() => {})

      return null // Fall through to LLM
    }

    this.matchCount++

    // Use first match (could rank by confidence later)
    const { skill, match } = matches[0]

    log.info("Pattern matched", {
      skill: skill.name,
      pattern: match.pattern.id,
      category: match.pattern.category,
      captures: match.captures,
    })

    const result = await skill.execute(ctx, match)

    if (result.success && result.tokensSaved) {
      this.tokensSaved += result.tokensSaved

      // Emit pattern match audit event
      CyxAudit.record("cyxcode.pattern.match", {
        patternId: match.pattern.id,
        skill: skill.name,
        tokensSaved: result.tokensSaved,
      }).catch(() => {})
    }

    return result
  }

  /**
   * Record a pattern match (for stats tracking from bash tool)
   */
  recordMatch(skillName: string, patternId?: string, output = ""): void {
    this.matchCount++
    if (patternId) {
      // Rough: the error, plus the context and reply an AI diagnosis would have used
      const saved = Math.ceil(Math.min(output.length, 30_000) / 4) + 700
      this.tokensSaved += saved
      CyxAudit.record("cyxcode.pattern.match", { patternId, skill: skillName, tokensSaved: saved }).catch(() => {})
    }
    log.debug("Recorded match", { skill: skillName, total: this.matchCount })
  }

  /**
   * Record a pattern miss (for stats tracking and learning from bash tool)
   */
  recordMiss(messageID?: string, errorOutput?: string, failedCommand?: string, exitCode?: number): void {
    this.missCount++
    if (messageID && errorOutput) {
      PendingCapture.record(messageID, errorOutput, failedCommand ?? "", exitCode ?? 1)
    }
    log.debug("Recorded miss", { total: this.missCount })
  }

  /**
   * Get statistics
   */
  stats(): {
    totalSkills: number
    totalPatterns: number
    byCategory: Record<string, number>
  } {
    const byCategory: Record<string, number> = {}
    let totalPatterns = 0

    for (const skill of this.skills.values()) {
      for (const pattern of skill.patterns) {
        totalPatterns++
        byCategory[pattern.category] = (byCategory[pattern.category] || 0) + 1
      }
    }

    return {
      totalSkills: this.skills.size,
      totalPatterns,
      byCategory,
    }
  }

  /**
   * Get router stats
   */
  routerStats(): {
    matches: number
    misses: number
    hitRate: number
    tokensSaved: number
  } {
    const total = this.matchCount + this.missCount
    return {
      matches: this.matchCount,
      misses: this.missCount,
      hitRate: total > 0 ? this.matchCount / total : 0,
      tokensSaved: this.tokensSaved,
    }
  }

  resetSessionStats(): void {
    this.matchCount = 0
    this.missCount = 0
    this.tokensSaved = 0
  }

  private totalPatterns(): number {
    return this.stats().totalPatterns
  }
}

export const getRouter = State.create(
  () => context.get()?.directory ?? path.resolve(process.cwd()),
  () => new SkillRouterImpl(),
  async (router) => {
    await router.ready
  },
)

// Preserve the existing facade while resolving its state in the caller's project.
export const SkillRouter = {
  register: (skill: PatternSkill) => getRouter().register(skill),
  all: () => getRouter().all(),
  get: (name: string) => getRouter().get(name),
  findMatching: (error: string, command?: string) => getRouter().findMatching(error, command),
  route: (ctx: SkillContext) => getRouter().route(ctx),
  diagnose: (error: string, command?: string) => getRouter().diagnose(error, command),
  recordMatch: (name: string, id?: string, output?: string) => getRouter().recordMatch(name, id, output),
  recordMiss: (id?: string, output?: string, command?: string, code?: number) =>
    getRouter().recordMiss(id, output, command, code),
  stats: () => getRouter().stats(),
  routerStats: () => getRouter().routerStats(),
  resetSessionStats: () => getRouter().resetSessionStats(),
}
