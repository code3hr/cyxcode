import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import {
  ListResourceTemplatesRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js"

// An MCP server with documents, or with "bare" as argument one without.
const bare = process.argv[2] === "bare"
const server = new Server(
  { name: "docs", version: "1" },
  { capabilities: { tools: {}, ...(!bare && { resources: {} }) } },
)
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [] }))
if (!bare) {
  server.setRequestHandler(ListResourcesRequestSchema, (req) =>
    req.params?.cursor
      ? { resources: [{ uri: "doc://two", name: "Two" }, { uri: "ui://view", name: "View" }] }
      : { resources: [{ uri: "doc://one", name: "One", mimeType: "text/plain" }], nextCursor: "2" },
  )
  server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({
    resourceTemplates: [{ uriTemplate: "doc://order/{id}", name: "Order" }],
  }))
  server.setRequestHandler(ReadResourceRequestSchema, (req) => {
    const uri = req.params.uri
    if (uri === "doc://picture") return { contents: [{ uri, mimeType: "image/png", blob: "aGk=" }] }
    if (uri === "doc://archive") return { contents: [{ uri, mimeType: "application/zip", blob: "aGk=" }] }
    if (uri === "doc://key")
      return { contents: [{ uri, text: ["token", `ghp_${"aB3dE6gH9j".repeat(4).slice(0, 36)}`].join(" = ") }] }
    if (uri.startsWith("doc://order/")) return { contents: [{ uri, text: `order ${uri.slice(12)} has shipped` }] }
    throw new Error("no such document")
  })
}
await server.connect(new StdioServerTransport())
