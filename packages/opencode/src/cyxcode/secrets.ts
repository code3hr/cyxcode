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

// How people write one in a sentence: "my password is hunter2!". Needs a digit or a sign, so "the password is wrong"
// and "token: string" stay as they are.
const said: Array<[name: string, regex: RegExp]> = [
  [
    "typed_secret",
    /(\b(?:pass(?:word|wd|phrase|code)|pwd|api[ _-]?key|access[ _-]?key|secret(?:[ _-]?key)?|token)["'`]?(?:\s*(?::|=>?|->)\s*|\s+(?:is|was|to)\s*:?\s+)["'`]?)(?!process\.|import\.|https?:|\.{0,2}\/|~\/)(?=\S*[A-Za-z])(?=\S*(?:\d|[!@#$%^&*+=?][^\s"'`,;.:!?]))([^\s"'`()[\]{}<>,;]{5,}[^\s"'`()[\]{}<>,;.:])(?=["'`,;.:]?(?:\s|$))/gi,
  ],
  [
    "typed_secret",
    /(\b(?:pass(?:word|wd|phrase|code)|pwd)["'`]?(?:\s*(?::|=)\s*|\s+(?:is|was|to)\s*:?\s+)["'`]?)(\d{4,})(?=["'`,;.:]?(?:\s|$))/gi,
  ],
]

/** Stands in for a hidden value and can be turned back into it, so it is never hidden a second time. */
export const HELD = /\b(?:CONFIDENTIAL|SECRET)_[0-9a-f]{10}\b/g

export namespace Secrets {
  export function redact(
    text: string,
    label = (name: string, count: number, _value: string) => `[REDACTED:${name}:${count}]`,
    typed = false,
  ) {
    const found = new Map<string, number>()
    const content = [...detectors, ...(typed ? said : [])].reduce(
      (out, [name, regex]) =>
        out.replace(regex, (match: string, ...rest: unknown[]) => {
          const pair = typeof rest[1] === "string" && typeof rest[0] === "string"
          const value = pair ? String(rest[1]) : match
          if (value.replace(HELD, "").length < value.length) return match
          const count = (found.get(name) ?? 0) + 1
          found.set(name, count)
          return (pair ? rest[0] : "") + label(name, count, value)
        }),
      text,
    )
    return { content, found }
  }
}
