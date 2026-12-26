import { expect, test } from "bun:test"
import path from "path"

// In a process of its own: other tests replace the MCP client for every file that runs after them.
test("MCP resource tools", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "60000", "./test/tool/resource.child.ts"], {
    cwd: path.resolve(import.meta.dir, "../.."),
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  })
  const text = await new Response(child.stderr).text()
  expect({ code: await child.exited, text: child.exitCode ? text : "" }).toEqual({ code: 0, text: "" })
  expect(text).toContain("2 pass")
}, 120000)
