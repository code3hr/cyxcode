import type { Provider as SDK } from "ai"
import { Global } from "../../../global"
import { Provider } from "../../../provider/provider"
import { bootstrap } from "../../bootstrap"
import { cmd } from "../cmd"
import { loadGithub } from "../github"
import { ConfigCommand } from "./config"
import { FileCommand } from "./file"
import { LSPCommand } from "./lsp"
import { RipgrepCommand } from "./ripgrep"
import { ScrapCommand } from "./scrap"
import { SkillCommand } from "./skill"
import { SnapshotCommand } from "./snapshot"
import { AgentCommand } from "./agent"

export const DebugCommand = cmd({
  command: "debug",
  describe: "debugging and troubleshooting tools",
  builder: (yargs) =>
    yargs
      .command(ConfigCommand)
      .command(LSPCommand)
      .command(RipgrepCommand)
      .command(FileCommand)
      .command(ScrapCommand)
      .command(SkillCommand)
      .command(SnapshotCommand)
      .command(AgentCommand)
      .command(PathsCommand)
      .command({
        command: "bundled",
        describe: "check bundled libraries without sending a prompt",
        async handler() {
          // Listing models never calls the lazy factories. Use the same inputs as bundled.test.ts.
          const providers = Provider.bundled()
          if (!providers.length) throw new Error("No bundled providers")
          for (const [npm, load] of providers) {
            console.log("loading", npm)
            const create = await load()
            const sdk = create({
              name: "smoke",
              apiKey: "test",
              baseURL: "http://127.0.0.1:9/v1",
              region: "us-east-1",
              project: "test",
              location: "us-east5",
            }) as SDK
            const id = npm === "gitlab-ai-provider" ? "duo-chat-haiku-4-5" : "some-model"
            const model = sdk.languageModel(id)
            if (typeof model === "string" || model.modelId !== id) throw new Error(`Wrong model from ${npm}`)
          }
          const [core, github, rest, graph] = await loadGithub()
          const methods = [core.setFailed, rest.Octokit, graph.graphql]
          if (!github.context || methods.some((fn) => typeof fn !== "function")) {
            throw new Error("Missing GitHub export")
          }
          console.log("Bundled libraries OK", providers.length, "providers and GitHub")
        },
      })
      .command({
        command: "wait",
        describe: "wait indefinitely (for debugging)",
        async handler() {
          await bootstrap(process.cwd(), async () => {
            await new Promise((resolve) => setTimeout(resolve, 1_000 * 60 * 60 * 24))
          })
        },
      })
      .demandCommand(),
  async handler() {},
})

const PathsCommand = cmd({
  command: "paths",
  describe: "show global paths (data, config, cache, state)",
  handler() {
    for (const [key, value] of Object.entries(Global.Path)) {
      console.log(key.padEnd(10), value)
    }
  },
})
