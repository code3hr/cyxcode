import { describe, expect, test } from "bun:test"
import { CyxWatch } from "../../src/cyxcode/watch"
import { LSPServer } from "../../src/lsp/server"
import { Release } from "../../src/lsp/release"
import { Instance } from "../../src/project/instance"
import { tmpdir } from "../fixture/fixture"

describe("lsp.release", () => {
  test("reads the newest tag from the release page", async () => {
    await using tmp = await tmpdir()
    // Like GitHub: a redirect to the tag, and JSON only for those who ask for it.
    using server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url)
        if (url.pathname === "/owner/none/releases/latest") return new Response("Not Found", { status: 404 })
        if (url.pathname === "/owner/repo/releases/latest") return Response.redirect("/owner/repo/releases/tag/v1.2.3")
        if (req.headers.get("accept") !== "application/json") return new Response("<html></html>")
        return Response.json({ tag_name: "v1.2.3" })
      },
    })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        await CyxWatch.savePolicy({ version: 2, rules: [{ host: ["localhost"], decision: "allow" }] })
        const host = `http://localhost:${server.port}`
        expect(await Release.latest("owner/repo", host)).toBe("v1.2.3")
        expect(await Release.latest("owner/none", host)).toBeUndefined()
      },
    })
  })

  test("names the Kotlin archive for each system", () => {
    const base = "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0"
    const name = (platform: string, arch: string) => Release.kotlin("kotlin-lsp/v271.6135.0", platform, arch)
    expect(name("win32", "x64")).toBe(`${base}.win.zip`)
    expect(name("win32", "arm64")).toBe(`${base}-aarch64.win.zip`)
    expect(name("darwin", "x64")).toBe(`${base}.sit`)
    expect(name("linux", "arm64")).toBe(`${base}-aarch64.tar.gz`)
    expect(name("linux", "ia32")).toBeUndefined()
    expect(name("freebsd", "x64")).toBeUndefined()
  })

  test("the server list holds only language servers", () => {
    expect(Object.values(LSPServer).filter((item) => !item.id || !item.spawn)).toEqual([])
  })
})
