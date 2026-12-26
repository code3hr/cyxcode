import { Http } from "@/util/http"

export namespace Release {
  /**
   * The newest release tag of a GitHub project. The release page also answers in JSON;
   * the API refuses after 60 requests an hour from one network.
   */
  export async function latest(repo: string, host = "https://github.com") {
    const response = await Http.fetch(`${host}/${repo}/releases/latest`, { headers: { accept: "application/json" } })
    if (!response.ok) return
    const release: { tag_name?: string } = await response.json()
    return release.tag_name
  }

  export function asset(repo: string, tag: string, name: string) {
    return `https://github.com/${repo}/releases/download/${tag}/${name}`
  }

  /** JetBrains publishes the Kotlin server itself; only the version comes from GitHub ("kotlin-lsp/v271.6135.0"). */
  export function kotlin(tag: string, platform: string, arch: string) {
    const ext = { win32: "win.zip", darwin: "sit", linux: "tar.gz" }[platform]
    const suffix = { x64: "", arm64: "-aarch64" }[arch]
    if (ext === undefined || suffix === undefined) return
    const version = tag.replace(/^.*\//, "").replace(/^v/, "")
    return `https://download.jetbrains.com/language-server/kotlin-server/${version}/kotlin-server-${version}${suffix}.${ext}`
  }
}
