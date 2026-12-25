/**
 * The opening film: thousands of terminal characters that keep moving from one shape to the next by
 * themselves, and follow the story as the page scrolls. Without WebGL 2, or when the visitor prefers less motion, the page stays a plain
 * list of the same scenes.
 */
type Shape = Float32Array<ArrayBuffer>
type Size = { w: number; h: number }

const vertex = `#version 300 es
in vec3 a, b;
in vec4 r;
uniform float t, time, aspect, dpr, unit;
uniform vec2 kind;
uniform vec3 mouse;
uniform vec3 inkA, inkB, hotA, hotB;
out vec4 ink;
flat out float glyph;
const float cam = 3.2;

vec2 turn(vec2 p, float x) { float c = cos(x), s = sin(x); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

vec3 place(vec3 p, float k) {
  float fit = aspect > 1. ? 1. : min(1., aspect * 1.04); // narrow screens: the whole shape stays in view
  if (k < .5) { // storm: a tilted whirl, faster near the middle
    float d = length(p.xz);
    p.xz = turn(p.xz, time * .16 / (.35 + d));
    p.y += sin(time * .5 + r.x * 6.28) * .03;
    p.yz = turn(p.yz, .62);
    p.xy = turn(p.xy, -.22);
    float side = aspect > 1. ? 1. : 0.;
    return p + vec3(.4 * aspect * side, mix(.38, .24, side), 0.);
  }
  if (k < 1.5) return p + vec3(sin(time + r.x * 40.), cos(time * .8 + r.y * 40.), 0.) * .0022;
  if (k < 2.5) { // memory: turns slowly
    float side = aspect > 1. ? 1. : 0.;
    p.xz = turn(p.xz, time * .09);
    return p * fit + vec3(.34 * aspect * side, mix(.47, .1, side), 0.);
  }
  if (k > 3.5) { // sign: leans towards the cursor
    float side = aspect > 1. ? 1. : 0.;
    p.xz = turn(p.xz, mouse.x * .3 + sin(time * .4) * .12);
    p.yz = turn(p.yz, mouse.y * -.16);
    return p * fit + vec3(.44 * aspect * side, mix(.47, .06, side), 0.);
  }
  float side = aspect > 1. ? 1. : 0.; // eye: the middle follows the cursor
  float near = 1. - smoothstep(.1, .46, length(p.xy));
  p.xy += mouse.xy * vec2(.07 / max(aspect, 1.), .06) * near;
  p.xy += normalize(p.xy + .0001) * sin(time * 1.4 - length(p.xy) * 9.) * .006;
  return p * fit * mix(1., .84, side) + vec3(.43 * aspect * side, mix(.47, .1, side), 0.);
}

void main() {
  float k = clamp(t * 1.55 - r.w * .55, 0., 1.);
  k = k * k * (3. - 2. * k);
  vec3 p = mix(place(a, kind.x), place(b, kind.y), k);
  float loose = sin(k * 3.14159);
  p += (r.xyz - .5) * loose * vec3(1.1, .9, 1.6);
  p.xy = turn(p.xy, loose * (r.z - .5) * .7);

  float d = cam / max(cam - p.z, .4);
  vec2 s = p.xy * d;
  vec2 gap = s - mouse.xy * vec2(aspect, 1.);
  float push = mouse.z * exp(-dot(gap, gap) * 14.);
  s += (normalize(gap + .0001) * .16 + vec2(-gap.y, gap.x) * .9) * push;

  gl_Position = vec4(s.x / aspect, s.y, 0., 1.);
  gl_PointSize = unit * dpr * mix(.75, 1.35, r.y) * d * mix(kind.x < .5 ? 1.3 : 1., kind.y < .5 ? 1.3 : 1., k);
  // The storm carries more of the accent colour than the finished shapes.
  float hot = step(mix(kind.x < .5 ? .74 : .92, kind.y < .5 ? .74 : .92, k), r.z);
  vec3 tone = mix(mix(inkA, hotA, hot), mix(inkB, hotB, hot), k);
  float far = smoothstep(.55, 1.15, d);
  ink = vec4(tone, mix(.26, 1., far) * mix(.6, 1., r.x));
  glyph = floor(r.w * 63.99);
}`

const fragment = `#version 300 es
precision mediump float;
in vec4 ink;
flat in float glyph;
uniform sampler2D atlas;
uniform float fade;
out vec4 color;
void main() {
  vec2 at = (vec2(mod(glyph, 8.), floor(glyph / 8.)) + gl_PointCoord) / 8.;
  float a = texture(atlas, at).a * ink.a * fade;
  color = vec4(ink.rgb * a, a);
}`

const glyphs = "{}[]()<>/\\=+-*;:!?#$%&@_|~^01exitErrorfnimport:null=>&&||$!?".padEnd(64, "/.").slice(0, 64)

const ember = [1, 0.37, 0.16]
const pale = [0.74, 0.74, 0.76]
const white = [0.97, 0.97, 0.96]
type Scene = { kind: number; ink: number[]; hot: number[]; shape: (count: number, size: Size) => Shape }

const tall = (size: Size) => size.w < size.h
const book: Record<string, Scene> = {
  storm: { kind: 0, ink: pale, hot: ember, shape: storm },
  error: {
    kind: 1,
    ink: ember,
    hot: white,
    shape: (count, size) => text(count, size, tall(size) ? ["refunded", "twice"] : ["refunded twice"]),
  },
  fix: {
    kind: 1,
    ink: white,
    hot: white,
    shape: (count, size) => text(count, size, tall(size) ? ["refunded", "once"] : ["refunded once"]),
  },
  memory: { kind: 2, ink: white, hot: ember, shape: memory },
  eye: { kind: 3, ink: white, hot: ember, shape: eye },
  prompt: { kind: 4, ink: white, hot: ember, shape: (count, size) => sign(count, size, ">_") },
  question: { kind: 4, ink: white, hot: ember, shape: (count, size) => sign(count, size, "?") },
  loop: { kind: 4, ink: white, hot: ember, shape: loop },
  fork: { kind: 4, ink: white, hot: ember, shape: fork },
  heart: { kind: 4, ink: ember, hot: white, shape: heart },
}

const rand = Math.random
const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const smooth = (low: number, high: number, value: number) => {
  const x = clamp((value - low) / (high - low))
  return x * x * (3 - 2 * x)
}

/** Fills a shape point by point. One in eight stays behind as dust, so no scene looks cut out. */
function fill(count: number, size: Size, point: (index: number) => [number, number, number]): Shape {
  const out = new Float32Array(count * 3)
  const wide = size.w / size.h
  for (let i = 0; i < count; i++) {
    const dust = i % 8 === 0
    out.set(dust ? [(rand() * 2 - 1) * wide * 1.4, (rand() * 2 - 1) * 1.4, rand() * -2.6 - 0.3] : point(i), i * 3)
  }
  return out
}

function storm(count: number, size: Size) {
  return fill(count, size, () => {
    const d = 0.24 + Math.pow(rand(), 0.75) * 1.75
    const arm = (Math.floor(rand() * 3) / 3) * Math.PI * 2 + d * 2.3 + gauss() * 0.75
    return [Math.cos(arm) * d, gauss() * 0.13 * (0.5 + d), Math.sin(arm) * d]
  })
}

/** Reads the pixels of drawn text and returns a point for each particle. */
function text(count: number, size: Size, lines: string[]) {
  const canvas = document.createElement("canvas")
  const scale = 1200 / size.w
  canvas.width = 1200
  canvas.height = Math.round(size.h * scale)
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  const longest = Math.max(...lines.map((line) => line.length))
  const font = Math.min((canvas.width * 0.88) / (longest * 0.6), canvas.height * 0.24)
  ctx.font = `600 ${font}px "JetBrains Mono", Consolas, monospace`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const middle = canvas.height * (size.w > size.h ? 0.36 : 0.32)
  lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, middle + (i - (lines.length - 1) / 2) * font * 1.12))
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const hits: number[] = []
  for (let i = 3; i < data.length; i += 4) if (data[i] > 140) hits.push((i - 3) / 4)
  return fill(count, size, () => {
    const hit = hits[Math.floor(rand() * hits.length)] ?? 0
    const x = (hit % canvas.width) + rand()
    const y = Math.floor(hit / canvas.width) + rand()
    return [((x / canvas.width) * 2 - 1) * (size.w / size.h), 1 - (y / canvas.height) * 2, gauss() * 0.02]
  })
}

/** One or two large characters, about one and a half units high. */
function sign(count: number, size: Size, word: string) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 600
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  ctx.font = `600 ${word.length > 1 ? 430 : 620}px "JetBrains Mono", Consolas, monospace`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(word, 300, 320)
  const data = ctx.getImageData(0, 0, 600, 600).data
  const hits: number[] = []
  for (let i = 3; i < data.length; i += 4) if (data[i] > 140) hits.push((i - 3) / 4)
  return fill(count, size, () => {
    const hit = hits[Math.floor(rand() * hits.length)] ?? 0
    return [(((hit % 600) + rand()) / 300 - 1) * 0.82, (1 - (Math.floor(hit / 600) + rand()) / 300) * 0.82, gauss() * 0.09]
  })
}

/** One agent loop with five stations. */
function loop(count: number, size: Size) {
  return fill(count, size, (i) => {
    if (i % 5 < 2) {
      const at = Math.PI / 2 + ((i % 25) / 5 | 0) * ((Math.PI * 2) / 5)
      const angle = rand() * Math.PI * 2
      const d = i % 5 ? Math.sqrt(rand()) * 0.055 : 0.115 + gauss() * 0.006
      return [Math.cos(at) * 0.6 + Math.cos(angle) * d, Math.sin(at) * 0.6 + Math.sin(angle) * d, gauss() * 0.02]
    }
    const angle = rand() * Math.PI * 2
    const near = Math.abs(((angle - Math.PI / 2 + Math.PI * 4) / ((Math.PI * 2) / 5)) % 1 - 0.5)
    const d = 0.6 + gauss() * 0.02 + Math.sin(angle * 5) * 0.012
    return near > 0.35 ? [gauss() * 0.9, gauss() * 0.9, -0.5 - rand()] : [Math.cos(angle) * d, Math.sin(angle) * d, gauss() * 0.06]
  })
}

/** A line of history with a branch that leaves it and keeps going. */
function fork(count: number, size: Size) {
  const dots = [
    [-0.3, -0.66],
    [-0.3, 0.66],
    [0.42, 0.3],
  ]
  return fill(count, size, (i) => {
    if (i % 5 < 2) {
      const [x, y] = dots[i % 3]
      const angle = rand() * Math.PI * 2
      const d = i % 5 ? 0.15 + gauss() * 0.014 : Math.sqrt(rand()) * 0.07
      return [x + Math.cos(angle) * d, y + Math.sin(angle) * d, gauss() * 0.03]
    }
    const x = rand()
    if (i % 5 < 4) return [-0.3 + gauss() * 0.026, -0.49 + x * 0.98, gauss() * 0.04]
    const ease = x * x * (3 - 2 * x)
    return [-0.3 + ease * 0.72 + gauss() * 0.024, -0.38 + x * 0.52 + gauss() * 0.024, gauss() * 0.04]
  })
}

function heart(count: number, size: Size) {
  return fill(count, size, (i) => {
    const angle = rand() * Math.PI * 2
    const d = i % 3 ? 1 + gauss() * 0.03 : Math.sqrt(rand()) * 0.94
    const x = 16 * Math.sin(angle) ** 3
    const y = 13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle)
    return [(x / 23) * d, ((y + 2) / 23) * d, gauss() * 0.08 * (1.2 - d)]
  })
}

function memory(count: number, size: Size) {
  const nodes = Array.from({ length: 44 }, (_, i) => {
    const y = 1 - (i / 43) * 2
    const ring = Math.sqrt(1 - y * y)
    const reach = 0.5 + rand() * 0.3
    return [Math.cos(i * 2.4) * ring * reach, y * reach, Math.sin(i * 2.4) * ring * reach] as const
  })
  const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const links = nodes.flatMap((node) =>
    nodes
      .filter((other) => other !== node)
      .toSorted((a, b) => gap(a, node) - gap(b, node))
      .slice(0, 3)
      .map((other) => [node, other] as const),
  )
  return fill(count, size, (i) => {
    if (i % 5 < 2) {
      const node = nodes[i % nodes.length]
      const d = (i % nodes.length) % 6 === 0 ? 0.055 : 0.026
      return [node[0] + gauss() * d, node[1] + gauss() * d, node[2] + gauss() * d]
    }
    const [from, to] = links[i % links.length]
    const x = rand()
    return [0, 1, 2].map((n) => from[n] + (to[n] - from[n]) * x + gauss() * 0.004) as [number, number, number]
  })
}

function eye(count: number, size: Size) {
  return fill(count, size, (i) => {
    const angle = rand() * Math.PI * 2
    if (i % 10 < 4) {
      const x = rand() * 2 - 1
      return [x * 0.86, (i % 2 ? 1 : -1) * 0.46 * (1 - x * x) + gauss() * 0.008, 0]
    }
    if (i % 10 < 6) return [Math.cos(angle) * 0.335 + gauss() * 0.008, Math.sin(angle) * 0.335 + gauss() * 0.008, 0]
    if (i % 10 < 8) {
      const spoke = (Math.round((angle / (Math.PI * 2)) * 48) / 48) * Math.PI * 2
      const d = 0.2 + rand() * 0.11
      return [Math.cos(spoke) * d, Math.sin(spoke) * d, 0.02]
    }
    const d = Math.sqrt(rand()) * 0.13
    return [Math.cos(angle) * d, Math.sin(angle) * d, 0.05]
  })
}

function build(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  console.warn("The opening film could not start:", gl.getProgramInfoLog(program))
}

function atlas(gl: WebGL2RenderingContext) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext("2d")!
  ctx.font = `600 52px "JetBrains Mono", Consolas, monospace`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "#fff"
  for (let i = 0; i < 64; i++) ctx.fillText(glyphs[i], (i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
}

/** Morphs through the shapes in `data-idle` by itself; the ones in `data-shapes` follow the scroll. */
export function film(root: HTMLElement) {
  const names = (value = "") => value.split(" ").filter((name) => name in book)
  const story = names(root.dataset.shapes)
  const idle = names(root.dataset.idle)
  const cast = [...new Set([...story, ...idle])]
  const scenes = cast.map((name) => book[name])
  const canvas = root.querySelector("canvas")!
  const plain = () => root.classList.remove("live")
  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" })
  if (!gl || scenes.length < 2) return plain()
  const program = build(gl)
  if (!program) return plain()
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  atlas(gl)

  const copy = [...root.querySelectorAll<HTMLElement>("[data-scene]")]
  const marks = [...root.querySelectorAll<HTMLElement>("[data-mark]")]
  const stage = root.querySelector<HTMLElement>(".stage")!
  const at = (name: string) => gl.getUniformLocation(program, name)
  const where = Object.fromEntries(
    ["t", "time", "aspect", "dpr", "unit", "kind", "mouse", "inkA", "inkB", "hotA", "hotB", "fade"].map((name) => [name, at(name)]),
  )
  const count = innerWidth < 760 ? 7000 : story.length ? 15000 : 10000
  const slot = { a: gl.getAttribLocation(program, "a"), b: gl.getAttribLocation(program, "b"), r: gl.getAttribLocation(program, "r") }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: count * 4 }, rand), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(slot.r)
  gl.vertexAttribPointer(slot.r, 4, gl.FLOAT, false, 0, 0)
  const buffers = scenes.map(() => gl.createBuffer())
  const size = { w: 0, h: 0 }

  const fit = () => {
    const w = stage.clientWidth
    const h = stage.clientHeight
    const dpr = Math.min(devicePixelRatio, 1.75)
    // Phones change the height while scrolling; only a new width needs new shapes.
    if (w === size.w && Math.abs(h - size.h) < 140) return
    Object.assign(size, { w, h })
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)
    scenes.forEach((scene, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i])
      gl.bufferData(gl.ARRAY_BUFFER, scene.shape(count, size), gl.STATIC_DRAW)
    })
  }

  const mouse = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 }
  let shown = false
  let frame = 0
  const start = performance.now()
  let place = -1
  let last = start
  let turn = 0 // which idle shape is wanted
  let since = start // when the present shape was reached
  let from = cast.indexOf(idle[0])
  let to = from
  let part = 0

  const draw = (now: number) => {
    frame = 0
    if (!shown || document.hidden) return
    const box = root.getBoundingClientRect()
    const goal = clamp(-box.top / Math.max(1, box.height - innerHeight)) * Math.max(0, story.length - 1)
    place = place < 0 ? goal : place + (goal - place) * 0.12
    const step = Math.min(100, now - last)
    last = now

    // At the top the shapes take turns; further down the story decides.
    const told = Math.round(place)
    if (!told && !part && now - since > (turn ? 3600 : 2200)) turn = (turn + 1) % idle.length
    const want = cast.indexOf(told ? story[told] : idle[turn])
    if (!part && want !== from) to = want
    if (to !== from) part = clamp(part + (step / (told ? 1300 : 2400)) * (want === from ? -1 : 1))
    if (part === 1) from = to
    if (part === 1 || part === 0) {
      if (to !== from || part) since = now
      to = from
      part = 0
    }
    const born = clamp((now - start) / 1600)

    mouse.x += (mouse.tx - mouse.x) * 0.1
    mouse.y += (mouse.ty - mouse.y) * 0.1
    mouse.z += (mouse.tz - mouse.z) * 0.12
    mouse.tz *= 0.94

    copy.forEach((item, i) => {
      const off = place - i
      const show = i === 0 ? 1 - smooth(0.12, 0.34, off) : smooth(-0.32, -0.12, off) * (1 - (i === copy.length - 1 ? 0 : smooth(0.14, 0.34, off)))
      item.style.opacity = show.toFixed(3)
      item.style.transform = `translate3d(0, ${(-off * 90).toFixed(1)}px, 0)`
      item.inert = show < 0.5
      item.style.visibility = show < 0.01 ? "hidden" : "visible"
    })
    marks.forEach((item, i) => item.toggleAttribute("data-on", Math.round(place) === i))

    const a = scenes[from]
    const b = scenes[to]
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (const [name, buffer] of [
      ["a", buffers[from]],
      ["b", buffers[to]],
    ] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.enableVertexAttribArray(slot[name])
      gl.vertexAttribPointer(slot[name], 3, gl.FLOAT, false, 0, 0)
    }
    gl.uniform1f(where.t, smooth(0, 1, part))
    gl.uniform1f(where.time, (now - start) / 1000)
    gl.uniform1f(where.aspect, size.w / size.h)
    gl.uniform1f(where.dpr, canvas.width / size.w)
    gl.uniform1f(where.unit, size.w < 760 ? 7.5 : clamp(size.w / 150, 8, 12))
    gl.uniform2f(where.kind, a.kind, b.kind)
    gl.uniform3f(where.mouse, mouse.x, mouse.y, mouse.z)
    gl.uniform3fv(where.inkA, a.ink)
    gl.uniform3fv(where.inkB, b.ink)
    gl.uniform3fv(where.hotA, a.hot)
    gl.uniform3fv(where.hotB, b.hot)
    gl.uniform1f(where.fade, smooth(0, 1, born))
    gl.drawArrays(gl.POINTS, 0, count)
    frame = requestAnimationFrame(draw)
  }
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(draw)
  }

  new IntersectionObserver(([entry]) => {
    shown = entry.isIntersecting
    document.documentElement.toggleAttribute("data-film", shown)
    if (shown) wake()
  }).observe(root)
  document.addEventListener("visibilitychange", wake)
  new ResizeObserver(fit).observe(stage)
  canvas.addEventListener("webglcontextlost", plain)
  if (matchMedia("(hover: hover) and (pointer: fine)").matches)
    addEventListener(
      "pointermove",
      (event) => {
        mouse.tx = (event.clientX / innerWidth) * 2 - 1
        mouse.ty = 1 - (event.clientY / innerHeight) * 2
        mouse.tz = Math.min(1, mouse.tz + Math.hypot(event.movementX, event.movementY) / 90)
      },
      { passive: true },
    )
  fit()
  // The shapes are drawn with the web font, so build them again once it has arrived.
  void document.fonts.load('600 40px "JetBrains Mono"').then(() => {
    size.w = 0
    fit()
    atlas(gl)
  })
}
