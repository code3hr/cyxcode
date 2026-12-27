import { expect, test } from "bun:test"
import path from "path"
import { tmpdir } from "../fixture/fixture"
import { Instance } from "../../src/project/instance"
import { Provider } from "../../src/provider/provider"
import { ModelID, ProviderID } from "../../src/provider/schema"

// They load only when a model needs them, so a wrong name would show up first in a chat.
const names = [
  "@ai-sdk/amazon-bedrock",
  "@ai-sdk/anthropic",
  "@ai-sdk/azure",
  "@ai-sdk/google",
  "@ai-sdk/google-vertex",
  "@ai-sdk/google-vertex/anthropic",
  "@ai-sdk/openai",
  "@ai-sdk/openai-compatible",
  "@openrouter/ai-sdk-provider",
  "@ai-sdk/xai",
  "@ai-sdk/mistral",
  "@ai-sdk/groq",
  "@ai-sdk/deepinfra",
  "@ai-sdk/cerebras",
  "@ai-sdk/cohere",
  "@ai-sdk/gateway",
  "@ai-sdk/togetherai",
  "@ai-sdk/perplexity",
  "@ai-sdk/vercel",
  "gitlab-ai-provider",
  "@ai-sdk/github-copilot",
]

// GitLab's library only accepts names it knows.
const id = (npm: string) => (npm === "gitlab-ai-provider" ? "duo-chat-haiku-4-5" : "some-model")

test("every built-in provider library gives a model", async () => {
  await using tmp = await tmpdir({
    init: (dir) =>
      Bun.write(
        path.join(dir, "opencode.json"),
        JSON.stringify({
          provider: Object.fromEntries(
            names.map((npm, i) => [
              `lib-${i}`,
              {
                name: npm,
                npm,
                models: { [id(npm)]: { name: "Some model" } },
                options: {
                  apiKey: "test",
                  baseURL: "http://127.0.0.1:9/v1",
                  region: "us-east-1",
                  project: "test",
                  location: "us-east5",
                },
              },
            ]),
          ),
        }),
      ),
  })
  await Instance.provide({
    directory: tmp.path,
    fn: async () => {
      const list = await Promise.all(
        names.map(async (npm, i) => {
          const model = await Provider.getModel(ProviderID.make(`lib-${i}`), ModelID.make(id(npm)))
          expect(model.api.npm).toBe(npm)
          return Provider.getLanguage(model).then(
            (item) => item.modelId,
            (err) => `${npm}: ${err.cause ?? err}`,
          )
        }),
      )
      expect(list).toEqual(names.map(id))
    },
  })
})
