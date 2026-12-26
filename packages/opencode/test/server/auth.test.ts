import { expect, test } from "bun:test"
import { Server } from "../../src/server/server"

const status = (opts: { username?: string }, name: string, password = "secret") =>
  Promise.resolve(
    Server.createApp({ ...opts, password }).request("/global/health", {
      headers: { Authorization: `Basic ${btoa(`${name}:secret`)}` },
    }),
  ).then((res) => res.status)

test("without a name of its own, the server takes ours and OpenCode's", async () => {
  expect(await status({}, "cyxcode")).toBe(200)
  expect(await status({}, "opencode")).toBe(200)
  expect(await status({}, "other")).toBe(401)
  expect(await status({}, "cyxcode", "different")).toBe(401)
})

test("with a name of its own, the server takes only that", async () => {
  expect(await status({ username: "me" }, "me")).toBe(200)
  expect(await status({ username: "me" }, "cyxcode")).toBe(401)
  expect(await status({ username: "me" }, "opencode")).toBe(401)
})
