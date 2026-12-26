import z from "zod"
import { MCP } from "../mcp"
import { Tool } from "./tool"

/** MCP App views are for a program to show, not for the model to read. */
const shown = (uri: string) => !uri.startsWith("ui://")
const media = (mime: string) => /^image\/(?:png|jpeg|gif|webp)$/.test(mime) || mime === "application/pdf"

const list = Tool.define("list_mcp_resources", {
  description:
    "List documents, records and other data that MCP servers offer. Use it when the user means something that is not a local file, such as a URI with a scheme of its own, then load a match with read_mcp_resource. Each entry names its server. Templates take a parameter such as a record ID: fill in the placeholders of uriTemplate before reading.",
  parameters: z.object({
    server: z.string().optional().describe("MCP server name. Leave out to list every server."),
  }),
  async execute(params, ctx) {
    const servers = await MCP.shelves()
    if (params.server && !servers.includes(params.server))
      throw new Error(`No connected MCP server "${params.server}" offers resources. These do: ${servers.join(", ")}`)
    const names = params.server ? [params.server] : servers
    await ctx.ask({ permission: "list_mcp_resources", patterns: names, always: names, metadata: {} })
    const resources = Object.values(await MCP.resources(params.server)).filter((item) => shown(item.uri))
    const templates = Object.values(await MCP.resourceTemplates(params.server)).filter((item) =>
      shown(item.uriTemplate),
    )
    return {
      title: params.server ?? "",
      metadata: { count: resources.length + templates.length },
      output: [
        `Resources (${resources.length}):`,
        ...resources.map((item) =>
          JSON.stringify({
            server: item.client,
            uri: item.uri,
            name: item.name,
            description: item.description,
            mimeType: item.mimeType,
          }),
        ),
        `Templates (${templates.length}):`,
        ...templates.map((item) =>
          JSON.stringify({
            server: item.client,
            uriTemplate: item.uriTemplate,
            name: item.name,
            description: item.description,
            mimeType: item.mimeType,
          }),
        ),
      ].join("\n"),
    }
  },
})

const read = Tool.define("read_mcp_resource", {
  description:
    "Read one MCP resource by server and URI. Not for local files. Long output is cut off and saved in full to a file that you can read. Images and PDFs are shown to you.",
  parameters: z.object({
    server: z.string().describe("The server that offers the resource"),
    uri: z.string().describe("The exact URI: from list_mcp_resources, a filled in uriTemplate, or the user"),
  }),
  async execute(params, ctx) {
    await ctx.ask({
      permission: "read_mcp_resource",
      patterns: [`${params.server}:${params.uri}`],
      always: [`${params.server}:*`],
      metadata: { server: params.server, uri: params.uri },
    })
    const parts = (await MCP.readResource(params.server, params.uri, ctx.abort)).contents.map((item) => {
      if ("text" in item) return { text: item.text }
      const mime = item.mimeType?.split(";")[0].trim().toLowerCase() ?? "application/octet-stream"
      if (!media(mime)) return { text: `[${item.uri}: ${mime}, cannot be shown]` }
      return {
        text: `[${item.uri}: ${mime}, attached]`,
        file: { type: "file" as const, mime, url: `data:${mime};base64,${item.blob}`, filename: item.uri },
      }
    })
    return {
      title: params.uri,
      metadata: {},
      output: parts.map((item) => item.text).join("\n\n") || "The resource is empty.",
      attachments: parts.flatMap((item) => item.file ?? []),
    }
  },
})

export const ResourceTools = [list, read]
