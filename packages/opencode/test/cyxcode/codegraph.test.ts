import { describe, expect, test, beforeEach, afterEach } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Codegraph } from "../../src/cyxcode/codegraph"
import { CyxPaths } from "../../src/cyxcode/paths"
import { CyxWatch } from "../../src/cyxcode/watch"

describe("Codegraph", () => {
  let dir: string
  let cwd: string

  beforeEach(async () => {
    cwd = process.cwd()
    const base = path.join(cwd, ".tmp")
    await fs.mkdir(base, { recursive: true })
    dir = await fs.mkdtemp(path.join(base, "cyxgraph-test-"))
    await fs.mkdir(path.join(dir, ".opencode"), { recursive: true })
    await fs.mkdir(path.join(dir, ".git"), { recursive: true })
    await fs.mkdir(path.join(dir, "src"), { recursive: true })
    process.chdir(dir)
    CyxPaths.invalidateCache()
  })

  afterEach(async () => {
    process.chdir(cwd)
    CyxPaths.invalidateCache()
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  })

  test("rebuild indexes imports and symbols", async () => {
    await fs.writeFile(
      path.join(dir, "src", "lib.ts"),
      [
        "export function foo() { return 1 }",
        "export const bar = 2",
        "export default function run() { return foo() }",
        "",
      ].join("\n"),
    )

    await fs.writeFile(
      path.join(dir, "src", "app.ts"),
      [
        'import { foo } from "@/lib"',
        'import run from "./lib"',
        "export function main() {",
        "  return foo() + run()",
        "}",
        "",
      ].join("\n"),
    )

    const stats = await Codegraph.rebuild()
    expect(stats.files).toBe(2)
    expect(stats.symbols).toBeGreaterThanOrEqual(3)

    const idx = await Codegraph.readIndex()
    const lib = idx.files.find((item) => item.id === "src/lib")
    const app = idx.files.find((item) => item.id === "src/app")

    expect(lib?.exports).toContain("foo")
    expect(lib?.exports).toContain("default")
    expect(app?.imports).toContain("src/lib")
    expect(app?.uses).toContain("src/lib#foo")
    expect(app?.uses).toContain("src/lib#default")

    const graph = Codegraph.graph(idx)
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: "src/app", to: "src/lib", type: "import" },
        { from: "src/app", to: "src/lib#foo", type: "uses" },
        { from: "src/app", to: "src/lib#default", type: "uses" },
        { from: "src/lib", to: "src/lib#foo", type: "declares" },
      ]),
    )

    const query = Codegraph.query(["foo"], idx.files)
    expect(query[0]?.id).toBe("src/lib")

    const hot = Codegraph.hotspots(idx.files, 1)
    expect(hot[0]?.id).toBe("src/app")

    const page = await Codegraph.page("src/app")
    expect(page?.content).toContain('import { foo } from "@/lib"')
  })

  const put = async (file: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await fs.writeFile(path.join(dir, file), text)
  }
  const files = async () => new Map((await Codegraph.readIndex()).files.map((file) => [file.path, file]))

  test("refresh reads only what changed and follows moved files", async () => {
    await put("src/app.ts", 'import { foo } from "./lib"\nexport const app = foo\n')
    await put("src/lib.ts", "export const foo = 1\n")
    expect((await Codegraph.refresh())?.changed).toBe(2)
    expect((await Codegraph.refresh())?.changed).toBe(0)

    await put("src/lib.ts", "export const foo = 1\nexport const bar = 2\n")
    expect((await Codegraph.refresh())?.changed).toBe(1)
    expect((await files()).get("src/lib.ts")?.exports).toEqual(["foo", "bar"])

    // app.ts did not change, but its import now leads somewhere else.
    await fs.rename(path.join(dir, "src/lib.ts"), path.join(dir, "src/gone.ts"))
    await put("src/lib/index.ts", "export const foo = 3\n")
    await Codegraph.refresh()
    expect((await files()).get("src/app.ts")?.imports).toEqual(["src/lib/index"])
    await fs.rm(path.join(dir, "src/gone.ts"))
    await Codegraph.refresh()
    expect((await files()).has("src/gone.ts")).toBe(false)
  })

  test("leaves a project without saved state alone", async () => {
    await fs.rm(path.join(dir, ".opencode"), { recursive: true })
    CyxPaths.invalidateCache()
    expect(await Codegraph.refresh()).toBeUndefined()
    expect(await fs.stat(path.join(dir, ".opencode")).then(() => true, () => false)).toBe(false)
  })

  test("indexes structure, not variables inside functions", async () => {
    await put(
      "src/a.ts",
      [
        "const hidden = 1",
        "const run = async () => {",
        "  const inner = hidden",
        "  return inner",
        "}",
        "export namespace Tool {",
        "  const secret = 1",
        "  export async function start() { return run() + secret }",
        "}",
        "export default class Main {}",
        "",
      ].join("\n"),
    )
    await Codegraph.rebuild()
    expect((await files()).get("src/a.ts")?.symbols.toSorted()).toEqual(["Main", "Tool", "run", "start"])
  })

  test("resolves tsconfig paths, nested packages, compiled names and dynamic imports", async () => {
    await put("packages/one/tsconfig.json", '{ // comment\n "compilerOptions": { "paths": { "~ui/*": ["./src/ui/*"] } } }')
    await put("packages/one/src/ui/button.tsx", "export function Button() {}\n")
    await put("packages/one/src/core.ts", "export function core() {}\n")
    await put("packages/one/src/lazy.ts", "export const lazy = 1\n")
    await put(
      "packages/one/src/app.ts",
      'export async function app() {}\nimport { Button as B, type Props } from "~ui/button"\nimport { core } from "@/core"\nconst x = () => import("./lazy.js")\n',
    )
    await Codegraph.rebuild()
    const app = (await files()).get("packages/one/src/app.ts")
    expect(app?.imports.toSorted()).toEqual(["packages/one/src/core", "packages/one/src/lazy", "packages/one/src/ui/button"])
    expect(app?.uses).toContain("packages/one/src/ui/button#Button")
  })

  test("tells files with the same name apart", async () => {
    await put("src/x.ts", "export const a = 1\n")
    await put("src/x.js", "export const b = 1\n")
    await Codegraph.rebuild()
    expect((await Codegraph.readIndex()).files.map((file) => file.id).toSorted()).toEqual(["src/x.js", "src/x.ts"])
  })

  test("leaves confidential files out", async () => {
    await put("src/engine/secret.ts", "export function falcon() {}\n")
    await put("src/open.ts", "export function open() {}\n")
    await CyxWatch.savePolicy({ version: 2, rules: [], confidential: { paths: ["src/engine"], terms: [] } })
    await Codegraph.rebuild()
    expect([...(await files()).keys()]).toEqual(["src/open.ts"])
  })

  test("reads what C++ declares, in namespaces and behind macros", async () => {
    await put(
      "include/engine/tensor.h",
      `#pragma once
#ifdef _WIN32
#define API __declspec(dllexport)
#else
#define API
#endif
namespace engine {
namespace detail { struct Shape; }
/* class Commented { */
template <typename T, typename U = std::vector<T>>
class API Tensor : public Base<T> {
public:
  void Inside() { if (a) { b(); } }
  struct Nested { int x; };
};
enum class Kind : uint8_t { One, Two };
using Shape = std::vector<int>;
typedef struct { int a; } Point;
API std::unique_ptr<Tensor<int>> MakeTensor(const Shape& shape = {}, char open = '{');
class Forward;
}  // namespace engine
extern "C" { int engine_version(void); }
`,
    )
    await put(
      "src/tensor.cpp",
      `#include "engine/tensor.h"
#include <vector>
namespace {
const char* text = "class Quoted {";
int Helper(int a) { return a; }
}
namespace engine {
static int Count() { return 1'000; }
Tensor::Tensor(int a) : size_(a), list_{a}, more_(1) { Run(); }
void Tensor::Run() const {
  for (int i = 0; i < 3; i++) { Call(i); }
}
REGISTER(Tensor);
IGNORE_BEGIN("-Wall")
IGNORE_END
struct Options { int a; };
TEST(Suite, Name) { int x = 1; }
const std::map<int, int> table = {{1, 2}};
int After() { return 0; }
HRESULT
Open(int a) { return 0; }
}
`,
    )
    await Codegraph.rebuild()
    const all = await files()
    expect(all.get("include/engine/tensor.h")?.symbols.toSorted()).toEqual(["Kind", "MakeTensor", "Point", "Shape", "Tensor", "engine_version"])
    expect(all.get("src/tensor.cpp")?.symbols.toSorted()).toEqual(["After", "Count", "Helper", "Open", "Options", "Tensor::Run", "Tensor::Tensor"])
    expect(all.get("src/tensor.cpp")?.exports.toSorted()).toEqual(["After", "Open", "Options", "Tensor::Run", "Tensor::Tensor"])
    expect(all.get("src/tensor.cpp")?.imports).toEqual([all.get("include/engine/tensor.h")!.id])
  })

  test("picks the nearest header and never takes a system header for ours", async () => {
    await put("one/include/util/log.h", "void One();\n")
    await put("two/include/util/log.h", "void Two();\n")
    await put("lib/string.h", "void Mine();\n")
    await put("one/src/a.cpp", '#include <util/log.h>\n#include <string.h>\n#include "missing.h"\nint A() { return 1; }\n')
    await put("other/b.cpp", '#include "util/log.h"\nint B() { return 1; }\n')
    await Codegraph.rebuild()
    const all = await files()
    expect(all.get("one/src/a.cpp")?.imports).toEqual(["one/include/util/log"])
    expect(all.get("other/b.cpp")?.imports).toEqual([])
  })

  test("reads Python and follows its imports", async () => {
    await put("tool/pkg/__init__.py", "")
    await put("tool/pkg/core.py", 'LIMIT = 3\nclass Core:\n    def inside(self): pass\nasync def run(): pass\ndef _own(): pass\n"""\ndef quoted(): pass\n"""\n')
    await put("tool/pkg/json.py", "def dump(): pass\n")
    await put("tool/pkg/app.py", "import json\nfrom . import core\nfrom .core import (\n    Core,\n    run as go,\n)\n")
    await put("tool/main.py", "import os, pkg.core as c\nfrom pkg import app\n")
    await Codegraph.rebuild()
    const all = await files()
    expect(all.get("tool/pkg/core.py")?.symbols.toSorted()).toEqual(["Core", "LIMIT", "_own", "run"])
    expect(all.get("tool/pkg/core.py")?.exports).not.toContain("_own")
    // Inside a package, `import json` is Python's own.
    expect(all.get("tool/pkg/app.py")?.imports).toEqual(["tool/pkg/core"])
    expect(all.get("tool/pkg/app.py")?.uses.toSorted()).toEqual(["tool/pkg/core#Core", "tool/pkg/core#run"])
    expect(all.get("tool/main.py")?.imports.toSorted()).toEqual(["tool/pkg/app", "tool/pkg/core"])
  })
})
