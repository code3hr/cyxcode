import { statSync } from "node:fs"
import { getRouter } from "./router"
import { CyxPaths } from "./paths"
import { CommunityPatterns } from "./community"
import { LearnedPatterns, LearnedSkill } from "./learned"
import { recoverySkill } from "./skills/recovery"
import { securitySkill } from "./skills/security"
import { devopsSkill } from "./skills/devops"
import { Log } from "../util/log"

const tiers = [
  ["community", "Community-contributed patterns"],
  ["global-learned", "Global learned patterns"],
  ["learned", "Patterns learned from AI-handled errors"],
] as const

/** Initialize the current project's pattern tiers, and load them again after a pattern was approved or removed. */
export function initialize() {
  const router = getRouter()
  const files = [CyxPaths.globalLearnedPath(), CyxPaths.learnedPath()]
  const stamp = files
    .map((file) => statSync(file, { throwIfNoEntry: false }))
    .map((stat) => (stat ? `${stat.mtimeMs}:${stat.size}` : ""))
    .join("|")
  if (router.ready && router.stamp === stamp) return router
  if (!router.ready) {
    router.register(recoverySkill)
    router.register(securitySkill)
    router.register(devopsSkill)
  }
  const first = !router.ready
  const before = router.ready ?? Promise.resolve()
  router.stamp = stamp
  router.ready = before
    .then(async () => {
      if (first) await CommunityPatterns.ensureBuiltinPacks()
      const loaded = await Promise.all([
        CommunityPatterns.loadAll(),
        LearnedPatterns.loadApproved(files[0]),
        LearnedPatterns.loadApproved(files[1]),
      ])
      loaded.forEach((patterns, index) => {
        router.unregister(tiers[index][0])
        if (!patterns.length) return
        const skill = new LearnedSkill(patterns)
        skill.name = tiers[index][0]
        skill.description = tiers[index][1]
        router.register(skill)
      })
    })
    .catch((err) => {
      Log.create({ service: "cyxcode-patterns" }).warn("Pattern loading failed", { error: err })
      router.stamp = undefined
    })
  return router
}
