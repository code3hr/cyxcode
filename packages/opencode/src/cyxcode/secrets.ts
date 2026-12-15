/**
 * Secret formats shared by everything that stores text or sends it to a model.
 * A detector with two groups keeps the first one, so the reader still sees which setting was hidden.
 */
const value = String.raw`(?!process\.|import\.|os\.|env\.)(?=[^\s"']*\d)[A-Za-z0-9._~+/=-]{16,}(?![A-Za-z0-9._~+/=(-])`

const detectors: Array<[name: string, regex: RegExp]> = [
  [
    "private_key",
    /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g,
  ],
  ["anthropic_key", /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ["api_key", /\bsk-(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{20,}/g],
  ["github_token", /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ["gitlab_token", /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ["google_key", /\bAIza[A-Za-z0-9_-]{35}/g],
  ["groq_key", /\bgsk_[A-Za-z0-9]{40,}/g],
  ["slack_token", /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g],
  ["stripe_key", /\b[rs]k_live_[A-Za-z0-9]{20,}/g],
  ["npm_token", /\bnpm_[A-Za-z0-9]{36}/g],
  ["huggingface_token", /\bhf_[A-Za-z0-9]{30,}/g],
  ["aws_access_key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ["bearer_token", /\bBearer\s+[A-Za-z0-9._~+/=-]{24,}/g],
  ["url_credentials", /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/$<{[]+)(?=@)/gi],
  // KEY=value lines, as in .env files, where even a short value is real. Tools add line numbers and diff signs.
  [
    "env_secret",
    /(^(?:<\w+>)?(?:[ \t]*(?:Line )?\d+[:|]|(?:[A-Za-z]:)?[^\s:=]+:\d+:|[+-])?[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*[ \t]*=[ \t]*["']?)((?!process\.|import\.|os\.|env\b|true\b|false\b|null\b|None\b)[^\s"'`()[\]{}<>$]{6,})(?=["';,]?[ \t]*(?:#.*)?$)/gm,
  ],
  [
    "named_secret",
    new RegExp(
      String.raw`((?<![A-Za-z0-9])[\w-]{0,40}(?:api[_-]?key|secret|token|password|passwd|access[_-]?key)["']?\s*[:=]\s*["']?)(${value})`,
      "gi",
    ),
  ],
]

export namespace Secrets {
  export function redact(text: string, label = (name: string, count: number) => `[REDACTED:${name}:${count}]`) {
    const found = new Map<string, number>()
    const content = detectors.reduce(
      (out, [name, regex]) =>
        out.replace(regex, (_match, ...rest: unknown[]) => {
          const count = (found.get(name) ?? 0) + 1
          found.set(name, count)
          return (typeof rest[1] === "string" && typeof rest[0] === "string" ? rest[0] : "") + label(name, count)
        }),
      text,
    )
    return { content, found }
  }
}
