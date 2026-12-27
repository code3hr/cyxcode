import { expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Server } from "../../src/server/server"
import { Log } from "../../src/util/log"
import { tmpdir } from "../fixture/fixture"

Log.init({ print: false })

test("a project folder that is gone is reported and not created again", async () => {
  await using tmp = await tmpdir()
  const dir = path.join(tmp.path, "gone")
  const reply = await Server.Default().request(`/session?directory=${encodeURIComponent(dir)}`)
  expect(reply.status).toBe(404)
  expect(await reply.json()).toMatchObject({ name: "NotFoundError", data: { message: `Folder not found: ${dir}` } })
  expect(await fs.readdir(tmp.path)).toEqual([])
})
