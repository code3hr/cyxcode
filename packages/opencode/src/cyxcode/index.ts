/**
 * CyxCode - Pattern-First Skill System
 *
 * Deep skills, not 700 shallow ones.
 * Patterns over tokens.
 */

// Types
export * from "./types"

// Base skill class
export { BaseSkill } from "./base-skill"

// Skill router
export { SkillRouter } from "./router"

// Audit system
export { CyxAudit, CyxEvents, redactSecrets } from "./audit"
export type { CyxAuditEntry, CyxEventType } from "./audit"

// Report generation
export { CyxReport } from "./report"
export { CyxWatch } from "./watch"
export { Wiki } from "./wiki"
export { Codegraph } from "./codegraph"
export { Graph } from "./graph"
export type { WatchAlert, WatchAlertKind, WatchEntry, WatchKind, WatchReport } from "./watch"
export type { WikiPage, WikiIndex, WikiGraph } from "./wiki"
export type { CodeFile, CodeIndex, CodeGraph, CodeSymbol } from "./codegraph"
export type { GraphData, GraphEdge, GraphKind, GraphNode } from "./graph"

// Skills
export { recoverySkill } from "./skills/recovery"
export { securitySkill } from "./skills/security"
export { devopsSkill } from "./skills/devops"

import { Log } from "../util/log"
import { context } from "../project/context"
import { Instance } from "../project/instance"
import { initialize } from "./patterns"
export { getRouter } from "./router"

/** Background services belong to the open project: they start once and stop when it closes. */
const services = Instance.state(
  () => {
    const fail = (name: string) => (err: unknown) =>
      Log.create({ service: "cyxcode" }).warn("Service failed to start", { name, error: err })
    return Promise.all([
      // Initialize memory capture system
      import("./memory").then((mod) => mod.initMemoryCapture()).catch(fail("memory")),
      // Initialize recall layer (passive semantic index over memory + learned patterns)
      import("./recall").then((mod) => mod.Recall.initRecall()).catch(fail("recall")),
      // Run auto-dream consolidation (phases 1-4, code-only, no tokens)
      import("./dream").then((mod) => mod.Dream.initAutoDream()).catch(fail("dream")),
    ])
  },
  // Let startup finish so it cannot write to a project that has already closed.
  async () => {
    const { Dream } = await import("./dream")
    await Dream.flushStats()
  },
)

/** Load patterns, and start the project's services when called inside an open project. */
export function initCyxCode() {
  const router = initialize()
  if (context.get()) void services()
  return router
}
