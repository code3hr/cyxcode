import z from "zod"
import type { MessageV2 } from "../session/message-v2"
import type { Agent } from "../agent/agent"
import type { Permission } from "../permission"
import type { SessionID, MessageID } from "../session/schema"
import { Truncate } from "./truncate"
import { CyxWatch } from "@/cyxcode/watch"
import { Confidential } from "@/cyxcode/watch/confidential"
import { WatchSecret } from "@/cyxcode/watch/secret"
import { Instance } from "@/project/instance"

export namespace Tool {
  interface Metadata {
    [key: string]: any
  }

  export interface InitContext {
    agent?: Agent.Info
  }

  export type Context<M extends Metadata = Metadata> = {
    sessionID: SessionID
    messageID: MessageID
    agent: string
    abort: AbortSignal
    callID?: string
    extra?: { [key: string]: any }
    messages: MessageV2.WithParts[]
    metadata(input: { title?: string; metadata?: M }): void
    ask(input: Omit<Permission.Request, "id" | "sessionID" | "tool">): Promise<void>
  }
  export interface Info<Parameters extends z.ZodType = z.ZodType, M extends Metadata = Metadata> {
    id: string
    init: (ctx?: InitContext) => Promise<{
      description: string
      parameters: Parameters
      execute(
        args: z.infer<Parameters>,
        ctx: Context,
      ): Promise<{
        title: string
        metadata: M
        output: string
        attachments?: Omit<MessageV2.FilePart, "id" | "sessionID" | "messageID">[]
      }>
      formatValidationError?(error: z.ZodError): string
    }>
  }

  export type InferParameters<T extends Info> = T extends Info<infer P> ? z.infer<P> : never
  export type InferMetadata<T extends Info> = T extends Info<any, infer M> ? M : never

  export function define<Parameters extends z.ZodType, Result extends Metadata>(
    id: string,
    init: Info<Parameters, Result>["init"] | Awaited<ReturnType<Info<Parameters, Result>["init"]>>,
  ): Info<Parameters, Result> {
    return {
      id,
      init: async (initCtx) => {
        const toolInfo = init instanceof Function ? await init(initCtx) : init
        const execute = toolInfo.execute
        toolInfo.execute = async (args, ctx) => {
          try {
            toolInfo.parameters.parse(args)
          } catch (error) {
            if (error instanceof z.ZodError && toolInfo.formatValidationError) {
              throw new Error(toolInfo.formatValidationError(error), { cause: error })
            }
            throw new Error(
              `The ${id} tool was called with invalid arguments: ${error}.\nPlease rewrite the input so it satisfies the expected schema.`,
              { cause: error },
            )
          }
          const real = await Confidential.call(id, args, {
            sessionID: ctx.sessionID,
            model: ctx.extra?.model,
            cwd: () => Instance.directory,
          })
          const result = await CyxWatch.call(() =>
            execute(real, {
              ...ctx,
              ask: async (input) => {
                await ctx.ask(input)
                CyxWatch.approve(input)
              },
            }),
          )
          const scan = await WatchSecret.scan({
            source: `tool:${id}`,
            text: result.output,
          })
          const output = scan.content
          // Tools may repeat their output in metadata, which is stored with the session.
          const copy: unknown = result.metadata.output
          if (scan.redacted && typeof copy === "string")
            Object.assign(result.metadata, { output: WatchSecret.redact(copy).content })
          // skip truncation for tools that handle it themselves
          if (result.metadata.truncated !== undefined) {
            return {
              ...result,
              output,
              metadata: {
                ...result.metadata,
                ...(scan.redacted && {
                  cyxwatchSecretRedacted: true,
                  cyxwatchSecretDetectors: scan.detectors,
                  cyxwatchSecretCount: scan.count,
                }),
              },
            }
          }
          const truncated = await Truncate.output(output, {}, initCtx?.agent)
          return {
            ...result,
            output: truncated.content,
            metadata: {
              ...result.metadata,
              truncated: truncated.truncated,
              ...(truncated.truncated && { outputPath: truncated.outputPath }),
              ...(scan.redacted && {
                cyxwatchSecretRedacted: true,
                cyxwatchSecretDetectors: scan.detectors,
                cyxwatchSecretCount: scan.count,
              }),
            },
          }
        }
        return toolInfo
      },
    }
  }
}
