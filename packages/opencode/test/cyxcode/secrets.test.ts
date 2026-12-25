import { describe, expect, test } from "bun:test"
import { Secrets } from "../../src/cyxcode/secrets"

const hide = (text: string) => Secrets.redact(text, (_name, _count, value) => `<${value}>`, true).content

describe("secrets in a sentence", () => {
  test.each([
    ["my password is hunter2!", "my password is <hunter2!>"],
    ["password: Tr0ub4dor&3.", "password: <Tr0ub4dor&3>."],
    ["the db pwd is 'abc123def'", "the db pwd is '<abc123def>'"],
    ["AWS_SECRET_ACCESS_KEY=/9kdLs8xQpZ7mN2vB4cR6tY1wE3uI5oP0aSdFgHj", "AWS_SECRET_ACCESS_KEY=</9kdLs8xQpZ7mN2vB4cR6tY1wE3uI5oP0aSdFgHj>"],
    ["reset the password of bob to n3wPass", "reset the password of bob to <n3wPass>"],
    ["SECRET_URL=https://x.io/T0/abcdefghij0123456789XY", "SECRET_URL=<https://x.io/T0/abcdefghij0123456789XY>"],
    ["ADMIN_PASSWORD=12345678", "ADMIN_PASSWORD=<12345678>"],
    ["password is $MyPass2024", "password is <$MyPass2024>"],
    ["change the password to n3wPass", "change the password to <n3wPass>"],
    ["use api key: 9f8e7d6c5b4a", "use api key: <9f8e7d6c5b4a>"],
    ["passcode is 482913", "passcode is <482913>"],
    ["Password = S3cret, user = bob", "Password = <S3cret>, user = bob"],
    ["my password for the database is hunter2!", "my password for the database is <hunter2!>"],
    ["(password: hunter2!)", "(password: <hunter2!>)"],
    ['{"password": "hunter2!"}', '{"password": "<hunter2!>"}'],
    ['password: "hunter2!",', 'password: "<hunter2!>",'],
    ["DB_PASSWORD: hunter2!", "DB_PASSWORD: <hunter2!>"],
    ["db_password=hunter2!", "db_password=<hunter2!>"],
    ["PGPASSWORD=hunter2! psql", "PGPASSWORD=<hunter2!> psql"],
    ["my password is abc12", "my password is <abc12>"],
    ["my password is it's#1x.", "my password is <it's#1x>."],
    ["my password is a`b\\c1", "my password is <a`b\\c1>"],
    ["my password is a<b>1c", "my password is <a<b>1c>"],
    ['{"password":"x1y2","user":"b"}', '{"password":"<x1y2>","user":"b"}'],
    ["password='say\"1\"x'", "password='<say\"1\"x>'"],
    ["my password is p@ss(word1", "my password is <p@ss(word1>"],
    ["the secret is $ecret99", "the secret is <$ecret99>"],
    ['"What is the database password?"="hunter2!"', '"What is the database password?"="<hunter2!>"'],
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
    "the token is base64 encoded",
    "the token is OAuth2",
    "the secret is base64-encoded",
    "password: &str,",
    "the token is user2@example.com",
    "what is the password to server1?",
    "update the password form and move it to page2.tsx",
    "set the db secret in k8s and then deploy to server1",
    "AUTH_TOKEN_URL=https://auth.example.com/oauth/token",
    "TOKENIZER=cl100k_base",
    "TOKEN_MODEL=gpt-4o-mini",
    "the password is in /etc/app/pass1",
    "password=${dbPassword}",
    "the password is sha256 hashed",
    "MAX_TOKENS=100000",
    "TOKEN_LIMIT=200000",
    "the api key is $OPENAI_API_KEY",
    "password=$DB_PASS",
    "pwd is C:\\Users\\bob1\\proj",
    "rename token to authToken2",
    "let token = lexer.next2;",
    "token: &Token,",
    "password: hash(input2)",
    '"Which password store?"="Vault"',
  ])("left alone: %s", (text) => expect(hide(text)).toBe(text))

  test("tool output still loses what a settings file holds", () => {
    for (const line of ["ACCOUNT_PASSWORD=48291377", "AWS_SECRET_ACCESS_KEY=/9kdLs8xQpZ7mN2vB4cR6tY1wE3uI5oP0aSdFgHj"])
      expect(Secrets.redact(line).content).toContain("REDACTED")
    expect(Secrets.redact("MAX_TOKENS=100000").content).toBe("MAX_TOKENS=100000")
  })

  test("tool output is not read as sentences", () =>
    expect(Secrets.redact("password is hunter2!").content).toBe("password is hunter2!"))

  test.each(["token=", "TOKEN", "password:", "sk-", "a.", "eyJaaaaaaaa-", "password for a ", "-----BEGIN PRIVATE KEY-----", '"password'])(
    "100 KB of %s takes little time",
    (part) => {
      const start = performance.now()
      hide(part.repeat(100_000 / part.length))
      expect(performance.now() - start).toBeLessThan(1500)
    },
  )

  test("a log line has no typed password, also as it was written into a command", () => {
    Secrets.names.set("SECRET_00000000aa", 'pa"$x9')
    Secrets.place("SECRET_00000000aa", 'pa\\"\\$x9')
    const line = `args=${JSON.stringify(["my password is hunter2!"])} pattern=echo "pa\\"\\$x9" real=pa"$x9 json=${JSON.stringify('pa"$x9')}`
    expect(Secrets.veil(line)).not.toMatch(/hunter2|x9/)
    expect(Secrets.veil("service=bus type=session.updated publishing")).toBe("service=bus type=session.updated publishing")
    Secrets.names.delete("SECRET_00000000aa")
  })

  test("a known value is hidden wherever it stands on its own", () => {
    const known = new Map([["hunter2!", "X"], ["ab1", "Y"], ["postgres", "Z"]])
    expect(Secrets.cover("bob / hunter2!, hunter2!x, ab1", known)).toBe("bob / X, hunter2!x, ab1")
    expect(Secrets.cover("log in with 48291377", new Map([["48291377", "N"]]))).toBe("log in with N")
    expect(Secrets.cover("mysql -phunter2! postgres:16", known)).toBe("mysql -pX postgres:16")
  })

  test("a long chat takes little time", () => {
    const text = 'const token = "x"; the password is wrong; api_key: string; https://a.b/c?d=e\n'.repeat(12_000)
    const start = performance.now()
    hide(text)
    hide(`password is ${"a".repeat(200_000)}`)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
