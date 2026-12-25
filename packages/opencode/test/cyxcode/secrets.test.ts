import { describe, expect, test } from "bun:test"
import { Secrets } from "../../src/cyxcode/secrets"

const hide = (text: string) => Secrets.redact(text, (_name, _count, value) => `<${value}>`, true).content

describe("secrets in a sentence", () => {
  test.each([
    ["my password is hunter2!", "my password is <hunter2!>"],
    ["password: Tr0ub4dor&3.", "password: <Tr0ub4dor&3>."],
    ["the db pwd is 'abc123def'", "the db pwd is '<abc123def>'"],
    ["change the password to n3wPass", "change the password to <n3wPass>"],
    ["use api key: 9f8e7d6c5b4a", "use api key: <9f8e7d6c5b4a>"],
    ["passcode is 482913", "passcode is <482913>"],
    ["Password = S3cret, user = bob", "Password = <S3cret>, user = bob"],
  ])("%s", (text, out) => expect(hide(text)).toBe(out))

  test.each([
    "the password is wrong",
    "the token is missing or expired",
    "password: string",
    "password: z.string().min(8)",
    "const token = getToken()",
    "secret: process.env.SECRET_1",
    "the api key is in ./src/config2.ts",
    "the token is https://example.com/a1",
    "max token is 4096",
    "a password has to be at least 8 characters",
    "add a password field to the login2 form",
    "the password is required!",
  ])("left alone: %s", (text) => expect(hide(text)).toBe(text))

  test("tool output is not read as sentences", () =>
    expect(Secrets.redact("password is hunter2!").content).toBe("password is hunter2!"))

  test("a long chat takes little time", () => {
    const text = 'const token = "x"; the password is wrong; api_key: string; https://a.b/c?d=e\n'.repeat(12_000)
    const start = performance.now()
    hide(text)
    hide(`password is ${"a".repeat(200_000)}`)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
