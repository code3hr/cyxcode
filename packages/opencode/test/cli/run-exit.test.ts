import { expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import path from "path"
import { tmpdir } from "../fixture/fixture"

const chunk = (delta: object, finish: string | null) =>
  `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

async function run(url: string, model?: string) {
  await using tmp = await tmpdir({
    git: true,
    config: {
      enabled_providers: ["local"],
      ...(model && {
        model: `local/${model}`,
        small_model: `local/${model}`,
        provider: {
          local: {
            npm: "@ai-sdk/openai-compatible",
            options: { apiKey: "test", baseURL: url },
            models: { good: { tool_call: true }, refused: { tool_call: true } },
          },
        },
      }),
    },
  })
  const home = path.join(tmp.path, "home")
  const child = Bun.spawn(
    [process.execPath, "run", "--conditions=browser", path.resolve(import.meta.dir, "../../src/index.ts"), "run", "--dir", tmp.path, 'say "hi" to me'],
    {
      cwd: path.resolve(import.meta.dir, "../.."),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        CYXCODE_DISABLE_AUTOUPDATE: "true",
        CYXCODE_TEST_HOME: home,
        XDG_CONFIG_HOME: path.join(home, "config"),
        XDG_DATA_HOME: path.join(home, "data"),
        XDG_STATE_HOME: path.join(home, "state"),
      },
    },
  )
  const timer = setTimeout(() => child.kill(), 100000)
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  clearTimeout(timer)
  const file = [...new Bun.Glob("**/*.db").scanSync({ cwd: path.join(home, "data"), absolute: true })].find((item) =>
    path.basename(item).startsWith("cyxcode"),
  )
  if (!file) throw new Error("no database")
  using db = new Database(file, { readonly: true })
  return { code, text: stdout + stderr, chats: db.query("select id from session").all().length }
}

test("run sends the message as typed, and reports a failed answer to the shell", async () => {
  const sent: unknown[] = []
  using server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (req): Promise<Response> => {
      const body = await req.json()
      sent.push(...body.messages.filter((item: { role: string }) => item.role === "user"))
      if (body.model === "refused")
        return Response.json({ error: { message: "not allowed here", type: "invalid_request_error" } }, { status: 400 })
      return new Response(chunk({ role: "assistant", content: "fine" }, null) + chunk({}, "stop") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      })
    },
  })
  const url = `http://127.0.0.1:${server.port}/v1`
  const good = await run(url, "good")
  expect(good.text).toContain("fine")
  expect(good.code).toBe(0)
  expect(good.chats).toBe(1)
  expect(sent).toContainEqual({ role: "user", content: 'say "hi" to me' })
  const refused = await run(url, "refused")
  expect(refused.text).toContain("not allowed here")
  expect(refused.code).toBe(1)
  const missing = await run(url, "missing")
  expect(missing.text).toContain("Model not found")
  expect(missing.code).toBe(1)
  expect(missing.chats).toBe(0)
  const none = await run(url)
  expect(none.text).toContain("No providers")
  expect(none.code).toBe(1)
}, 440000)
