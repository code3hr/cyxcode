/**
 * API Client for Dashboard
 *
 * Typed calls to the local CyxCode server.
 */

const API_BASE = ""

/**
 * The project to show. The app opens the dashboard with ?directory=, which this tab then remembers;
 * an empty one goes back to the folder CyxCode was started in.
 */
const asked = new URLSearchParams(location.search).get("directory")
if (asked !== null) sessionStorage.setItem("directory", asked)
const directory = sessionStorage.getItem("directory")

export interface ApiResponse<T> {
  data?: T
  error?: string
}

/** Routes report errors in three shapes: a text, a list of problems, or a named error. */
function message(body: { error?: string | { message?: string }[]; data?: { message?: string } }) {
  if (typeof body.error === "string") return body.error
  if (Array.isArray(body.error)) return body.error.map((item) => item.message).join(". ")
  return body.data?.message
}

async function request<T>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(directory && { "x-opencode-directory": encodeURIComponent(directory) }),
        ...options.headers,
      },
    })

    const data = await response.json()

    if (!response.ok) {
      return { error: message(data) ?? `The server answered with ${response.status}.` }
    }

    return { data }
  } catch (err) {
    console.error("API request failed:", path, err)
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

// ============================================================================
// Findings API
// ============================================================================

export interface Finding {
  id: string
  sessionID: string
  scanID?: string
  title: string
  description: string
  severity: "critical" | "high" | "medium" | "low" | "info"
  status: "open" | "confirmed" | "mitigated" | "false_positive"
  target: string
  port?: number
  protocol?: "tcp" | "udp" | "sctp"
  service?: string
  evidence?: string
  remediation?: string
  references?: string[]
  cve?: string[]
  createdAt: number
  updatedAt?: number
  /** How many saved copies this entry stands for. */
  seen?: number
}

export interface FindingsResponse {
  findings: Finding[]
  total: number
}

export interface FindingFilters {
  sessionID?: string
  scanID?: string
  severity?: string
  status?: string
  target?: string
  service?: string
  limit?: number
}

export const findingsApi = {
  list: (filters?: FindingFilters) => {
    const params = new URLSearchParams()
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined) params.set(key, String(value))
      })
    }
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<FindingsResponse>(`/pentest/findings${query}`)
  },

  get: (id: string) => request<{ finding: Finding }>(`/pentest/findings/${id}`),

  update: (id: string, updates: Partial<Pick<Finding, "status" | "remediation" | "evidence">>) =>
    request<{ finding: Finding }>(`/pentest/findings/${id}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/pentest/findings/${id}`, {
      method: "DELETE",
    }),
}

// ============================================================================
// Scans API
// ============================================================================

export interface ScanResult {
  id: string
  sessionID: string
  scanType: "port" | "service" | "vuln" | "web" | "custom"
  target: string
  command: string
  startTime: number
  endTime?: number
  hosts: Array<{
    address: string
    hostname?: string
    status: "up" | "down" | "unknown"
    ports: Array<{
      portid: number
      protocol: "tcp" | "udp"
      state: string
      service?: {
        name: string
        version?: string
      }
    }>
  }>
  summary?: string
  rawOutput?: string
}

export interface ScansResponse {
  scans: ScanResult[]
  total: number
}

export interface VulnArtifactSummary {
  id: string
  scanID: string
  kind: "cve-lite-json" | "cve-lite-html" | "cve-lite-sarif" | "cve-lite-cyclonedx"
  format: "json" | "html" | "sarif" | "cyclonedx"
  name: string
  createdAt: number
  sourcePath?: string
}

export interface VulnArtifact extends VulnArtifactSummary {
  report?: unknown
  content?: string
  sarif?: unknown
  document?: unknown
}

export const scansApi = {
  list: (filters?: { sessionID?: string; target?: string; scanType?: string; limit?: number }) => {
    const params = new URLSearchParams()
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined) params.set(key, String(value))
      })
    }
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<ScansResponse>(`/pentest/scans${query}`)
  },

  get: (id: string) => request<{ scan: ScanResult }>(`/pentest/scans/${id}`),

  artifacts: (id: string) => request<{ artifacts: VulnArtifactSummary[] }>(`/pentest/scans/${id}/artifacts`),
}

// ============================================================================
// Vulnerability Scan API
// ============================================================================

export interface VulnScanResponse {
  scan: ScanResult
  discovery: {
    root: string
    javascript: string[]
    python: string[]
    go: string[]
    rust: string[]
    containers: string[]
    supported: string[]
    planned: string[]
  }
  artifact?: VulnArtifactSummary
  artifacts?: VulnArtifactSummary[]
  findings: {
    total: number
    dependency: number
    code: number
    created: number
  }
  severity: {
    critical: number
    high: number
    medium: number
    low: number
  }
  gate?: {
    failOn: "critical" | "high" | "medium" | "low"
    passed: boolean
    blocked: number
  }
}

export const vulnApi = {
  scan: (opts?: { target?: string; minSeverity?: "critical" | "high" | "medium" | "low"; failOnSeverity?: "critical" | "high" | "medium" | "low"; createFindings?: boolean }) =>
    request<VulnScanResponse>("/pentest/vulnscan", {
      method: "POST",
      body: JSON.stringify(opts ?? {}),
    }),

  artifact: (id: string) => request<{ artifact: VulnArtifact }>(`/pentest/vulnscan/artifacts/${id}`),
}

// ============================================================================
// Statistics API
// ============================================================================

export interface OverviewStats {
  findings: {
    total: number
    bySeverity: Record<string, number>
    byStatus: Record<string, number>
    openCriticalHigh: number
  }
  scans: {
    total: number
    last24h: number
    activeMonitors: number
  }
}

export const statsApi = {
  overview: () => request<OverviewStats>(`/pentest/stats/overview`),
}

export const projectApi = {
  path: () => request<{ directory: string; worktree: string }>(`/path`),
}

// ============================================================================
// Monitors API
// ============================================================================

export interface Monitor {
  id: string
  name: string
  description?: string
  sessionID: string
  targets: string[]
  tools: Array<{
    tool: string
    enabled?: boolean
    config?: Record<string, unknown>
    args?: string
    timeout?: number
    createFindings?: boolean
  }>
  schedule: {
    type: "interval" | "cron"
    interval?: number
    cron?: string
    intervalMs?: number
    expression?: string
    timezone?: string
    maxRuns?: number
  }
  /** Whether this CyxCode process will start the next run. */
  scheduled?: boolean
  status: "active" | "paused" | "disabled" | "error"
  alerts: {
    enabled: boolean
    minSeverity: string
    newFindingsOnly: boolean
    channels: string[]
  }
  tags?: string[]
  createdAt: number
  updatedAt?: number
  lastRunAt?: number
  nextRunAt?: number
  runCount: number
  lastError?: string
}

export interface MonitorRun {
  id: string
  monitorID: string
  sessionID: string
  startTime: number
  endTime?: number
  status: "running" | "completed" | "failed" | "cancelled"
  scanIDs: string[]
  findingIDs: string[]
  newFindingIDs: string[]
  resolvedFindingIDs: string[]
  error?: string
  runNumber: number
}

export interface MonitorWrite {
  name: string
  description?: string
  targets: string[]
  tools: Array<{
    tool: string
    args?: string
    timeout?: number
    createFindings?: boolean
  }>
  schedule:
    | {
        type: "interval"
        intervalMs: number
        maxRuns?: number
      }
    | {
        type: "cron"
        expression: string
        timezone?: string
      }
  alerts?: Monitor["alerts"]
  status?: Exclude<Monitor["status"], "error">
  tags?: string[]
}

export const monitorsApi = {
  list: (filters?: { sessionID?: string; status?: string }) => {
    const params = new URLSearchParams()
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined) params.set(key, String(value))
      })
    }
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<{ monitors: Monitor[]; total: number }>(`/pentest/monitors${query}`)
  },

  create: (data: MonitorWrite) =>
    request<{ monitor: Monitor }>(`/pentest/monitors`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  get: (id: string) => request<{ monitor: Monitor }>(`/pentest/monitors/${id}`),

  update: (id: string, data: { status: Exclude<Monitor["status"], "error"> }) =>
    request<{ monitor: Monitor }>(`/pentest/monitors/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/pentest/monitors/${id}`, {
      method: "DELETE",
    }),

  triggerRun: (id: string) =>
    request<{ success: boolean; runId: string }>(`/pentest/monitors/${id}/run`, {
      method: "POST",
    }),

  listRuns: (id: string, limit?: number) => {
    const query = limit ? `?limit=${limit}` : ""
    return request<{ runs: MonitorRun[]; total: number }>(`/pentest/monitors/${id}/runs${query}`)
  },
}

// ============================================================================
// CyxWatch API
// ============================================================================

export interface WatchEvent {
  id: string
  ts: number
  kind: "file.read" | "file.write" | "shell.command" | "network.outbound" | "network.websocket" | "prompt.turn" | "output.secret" | "memory.read" | "memory.write" | "memory.retrieve" | "memory.embed" | "memory.send" | "memory.redact"
  project?: string
  sessionID?: string
  messageID?: string
  prompt?: string
  text?: string
  path?: string
  host?: string
  method?: string
  cmd?: string
  bytes?: number
  risk: number
  flags: string[]
  decision?: "allow" | "warn" | "require-approval" | "block"
}

export interface WatchAlert {
  id: string
  ts: number
  kind: "policy_violation" | "sensitive_access" | "network_exfil" | "prompt_drift" | "repeated_sensitive"
  title: string
  summary: string
  risk: number
  flags: string[]
  decision: "allow" | "warn" | "require-approval" | "block"
  eventID: string
  project?: string
  sessionID?: string
  messageID?: string
  prompt?: string
  path?: string
  cmd?: string
  host?: string
}

export interface WatchReport {
  period: { name: "1h" | "1d" | "7d" | "30d" | "all"; start: string; end: string }
  total: number
  prompt: number
  shell: number
  read: number
  write: number
  network: number
  risky: number
  risk: number
  alerts: number
  decisions: {
    allow: number
    warn: number
    requireApproval: number
    block: number
  }
  flags: Array<{ name: string; count: number }>
  top: Array<{ path: string; count: number }>
  active: number
  series: Array<{ ts: number; total: number; active: number; risky: number; alerts: number }>
}

export interface WatchPolicy {
  version: 2
  confidential?: {
    paths: string[]
    terms: string[]
    trusted?: string[]
    models?: string[]
  }
  rules: Array<{
    id?: string
    description?: string
    enabled?: boolean
    permission?: string[]
    pattern?: string[]
    path?: string[]
    host?: string[]
    cmd?: string[]
    method?: string[]
    bytes_gt?: number
    bytes_gte?: number
    bytes_lt?: number
    bytes_lte?: number
    decision: "allow" | "warn" | "require-approval" | "block"
    risk?: number
    flags?: string[]
  }>
}

export const watchApi = {
  report: (period = "7d") => request<{ report: WatchReport }>(`/cyxwatch/report?period=${period}`),
  alerts: (limit = 20) => request<{ alerts: WatchAlert[]; total: number }>(`/cyxwatch/alerts?limit=${limit}`),
  query: (opts?: {
    limit?: number
    session?: string
    path?: string
    host?: string
    flag?: string
    decision?: WatchEvent["decision"]
    kind?: WatchEvent["kind"]
    text?: string
    active?: boolean
  }) => {
    const params = new URLSearchParams()
    if (opts?.limit) params.set("limit", String(opts.limit))
    if (opts?.session) params.set("session", opts.session)
    if (opts?.path) params.set("path", opts.path)
    if (opts?.host) params.set("host", opts.host)
    if (opts?.flag) params.set("flag", opts.flag)
    if (opts?.decision) params.set("decision", opts.decision)
    if (opts?.kind) params.set("kind", opts.kind)
    if (opts?.text) params.set("text", opts.text)
    if (opts?.active) params.set("active", "true")
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<{ events: WatchEvent[]; total: number }>(`/cyxwatch/query${query}`)
  },
  context: (opts?: { limit?: number; session?: string; source?: string; provider?: string; model?: string }) => {
    const params = new URLSearchParams()
    if (opts?.limit) params.set("limit", String(opts.limit))
    if (opts?.session) params.set("session", opts.session)
    if (opts?.source) params.set("source", opts.source)
    if (opts?.provider) params.set("provider", opts.provider)
    if (opts?.model) params.set("model", opts.model)
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<{ events: WatchEvent[]; total: number }>(`/cyxwatch/context${query}`)
  },
  policy: () => request<{ policy: WatchPolicy }>("/cyxwatch/policy"),
  effectivePolicy: () => request<{ policy: WatchPolicy }>("/cyxwatch/policy/effective"),
  savePolicy: (policy: WatchPolicy) =>
    request<{ policy: WatchPolicy }>("/cyxwatch/policy", {
      method: "PUT",
      body: JSON.stringify(policy),
    }),
}

// ============================================================================
// Usage API
// ============================================================================

export interface TokenReport {
  period: { name: "1h" | "1d" | "7d" | "30d" | "all"; start: string; end: string }
  tokens: { saved: number; used: number; savingsPercent: number; costSaved: number }
  patterns: {
    matches: number
    misses: number
    hitRate: number
    learned: number
    top: Array<{ id: string; matches: number; tokensSaved: number }>
  }
  corrections: {
    added: number
    reinforced: number
    promoted: number
    driftEvents: number
    complianceRate: number
  }
  memory: { loaded: number; totalChars: number }
  sessions: number
}

export interface Usage {
  totalSessions: number
  totalMessages: number
  totalCost: number
  totalTokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number } }
  toolUsage: Record<string, number>
  modelUsage: Record<
    string,
    {
      messages: number
      tokens: { input: number; output: number; cache: { read: number; write: number } }
      cost: number
    }
  >
}

export const cyxApi = {
  report: (period = "7d") => request<{ report: TokenReport }>(`/cyxcode/report?period=${period}`),
  usage: (period = "7d") => request<{ usage: Usage }>(`/cyxcode/usage?period=${period}`),
}

// ============================================================================
// Wiki API
// ============================================================================

export interface WikiPage {
  id: string
  path: string
  kind: "doc" | "wiki"
  title: string
  summary: string
  tags: string[]
  links: string[]
  backlinks: string[]
  hash: string
  created: number
  modified: number
  accessed: number
  accessCount: number
}

export interface WikiList {
  pages: WikiPage[]
  total: number
}

export interface WikiStats {
  pages: number
  indexed: number
  links: number
  errors: number
}

export interface WikiWrite {
  title: string
  body?: string
  tags?: string[]
}

export interface GraphNode {
  id: string
  kind: "wiki" | "code" | "symbol" | "memory" | "learned" | "concept" | "cyxwatch"
  title: string
  path?: string
  summary?: string
  tags?: string[]
  meta?: Record<string, unknown>
}

export interface GraphEdge {
  from: string
  to: string
  type: string
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
  stats: {
    wiki: number
    code: number
    memory: number
    learned: number
    facts: number
    cyxwatch: number
  }
}

// ============================================================================
// Memory API
// ============================================================================

export interface MemoryEntry {
  id: string
  file: string
  tags: string[]
  summary: string
  created: string
  accessed: string
  accessCount: number
  privacy?: "public" | "private" | "sensitive" | "never_send"
}

export interface MemoryList {
  entries: MemoryEntry[]
  total: number
}

export interface MemoryPreset {
  id: "balanced" | "strict" | "public"
  name: string
  description: string
}

export const memoryApi = {
  list: (opts?: { search?: string; limit?: number }) => {
    const params = new URLSearchParams()
    if (opts?.search) params.set("search", opts.search)
    if (opts?.limit) params.set("limit", String(opts.limit))
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<MemoryList>(`/experimental/memory${query}`)
  },

  get: (id: string) => request<{ entry: MemoryEntry; content: string }>(`/experimental/memory/page?id=${encodeURIComponent(id)}`),

  export: (id: string) => request<{ entry: MemoryEntry; content: string }>(`/experimental/memory/export?id=${encodeURIComponent(id)}`),

  presets: () => request<{ presets: MemoryPreset[] }>(`/experimental/memory/presets`),

  applyPreset: (id: MemoryPreset["id"]) =>
    request<{ preset: MemoryPreset; updated: number; entries: MemoryEntry[] }>(`/experimental/memory/preset`, {
      method: "POST",
      body: JSON.stringify({ id }),
    }),

  update: (id: string, data: Partial<Pick<MemoryEntry, "privacy" | "tags" | "summary">>) =>
    request<{ entry: MemoryEntry }>(`/experimental/memory/page?id=${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/experimental/memory/page?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
}

export const wikiApi = {
  list: (opts?: { search?: string; limit?: number }) => {
    const params = new URLSearchParams()
    if (opts?.search) params.set("search", opts.search)
    if (opts?.limit) params.set("limit", String(opts.limit))
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<WikiList>(`/experimental/wiki${query}`)
  },

  get: (id: string) => request<{ page: WikiPage; content: string }>(`/experimental/wiki/page?id=${encodeURIComponent(id)}`),

  create: (data: WikiWrite) =>
    request<{ page: WikiPage }>(`/experimental/wiki/page`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (id: string, data: WikiWrite) =>
    request<{ page: WikiPage }>(`/experimental/wiki/page?id=${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/experimental/wiki/page?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  rebuild: (force = false) =>
    request<WikiStats>(`/experimental/wiki/rebuild`, {
      method: "POST",
      body: JSON.stringify({ force }),
    }),
}

export const graphApi = {
  get: (opts?: { id?: string; q?: string; hop?: number; limit?: number; symbols?: boolean }) => {
    const params = new URLSearchParams()
    if (opts?.id) params.set("id", opts.id)
    if (opts?.q) params.set("q", opts.q)
    if (opts?.hop) params.set("hop", String(opts.hop))
    if (opts?.limit) params.set("limit", String(opts.limit))
    if (opts?.symbols) params.set("symbols", "true")
    const query = params.toString() ? `?${params.toString()}` : ""
    return request<GraphData>(`/experimental/graph${query}`)
  },
}
