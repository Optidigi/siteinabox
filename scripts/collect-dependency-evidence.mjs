import { createHash } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { execFileSync, spawnSync } from "node:child_process"
import { readFile, mkdir, writeFile, realpath } from "node:fs/promises"
import { dirname, resolve, relative, isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { sha256File, canonicalHash } from "./image-artifact.mjs"
import { normalizeAudit } from "./dependency-security-policy.mjs"

const hash = (value) => createHash("sha256").update(value).digest("hex")
const maxOutput = 32 * 1024 * 1024
const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 30000, maxBuffer: maxOutput }).trim()
export const publisherFactHash = canonicalHash

export async function dependencyIdentities(root) {
  const files = git(root, ["ls-files", "-z"]).split("\0").filter(Boolean).sort()
  const graphFiles = files.filter((file) => file === "pnpm-lock.yaml" || file === "pnpm-workspace.yaml" || /(?:^|\/)package\.json$/.test(file))
  if (!graphFiles.includes("pnpm-lock.yaml") || !graphFiles.includes("package.json")) throw new Error("Complete frozen dependency inputs are missing")
  const configurationFiles = files.filter((file) => file !== "docs/dependency-security.json" &&
    (/^(?:apps|packages|scripts|infra|ops|\.github)\//.test(file) || file === ".nvmrc" ||
      [".dockerignore", ".gitignore", ".npmrc", "tsconfig.json", "docs/infrastructure-images.json", "docs/dependency-scanners.json", "docs/verification-matrix.json", "docs/workflow-path-matrix.json", "docs/environment-inventory.json"].includes(file)))
  const digest = async (names) => {
    const entries = []
    const actualRoot = await realpath(root)
    for (const file of names) {
      const target = await realpath(resolve(root, file))
      const location = relative(actualRoot, target).replaceAll("\\", "/")
      if (location === ".." || location.startsWith("../") || isAbsolute(location) || !files.includes(location)) throw new Error("Dependency input points outside tracked source")
      entries.push({ path: file, sha256: await sha256File(target) })
    }
    return { sha256: hash(JSON.stringify(entries)), files: entries }
  }
  return { graph: await digest(graphFiles), configuration: await digest(configurationFiles) }
}

/** An external source (publisher API, registry, advisory feed) stayed unreachable after retries. Only CI may
 *  continue with a warning (SIAB_EXTERNAL_FETCH=warn); publication and release fail closed. */
export class ExternalUnavailableError extends Error {
  constructor(message) { super(message); this.name = "ExternalUnavailableError" }
}
export const retryDelaysMs = [2000, 8000]
export const toleratesUnavailable = (env = process.env) => env.SIAB_EXTERNAL_FETCH === "warn"

/** Retry transient failures (thrown ExternalUnavailableError or network errors) with backoff. */
export async function retryExternal(operation, { delays = retryDelaysMs, waitImpl = delay, label = "external source" } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await operation(attempt) } catch (error) {
      const transient = error instanceof ExternalUnavailableError || error?.name === "TimeoutError" || error?.name === "AbortError" || error instanceof TypeError
      if (!transient) throw error
      if (attempt >= delays.length) throw error instanceof ExternalUnavailableError ? error : new ExternalUnavailableError(label + " unavailable: " + error.message)
      console.error("Retrying " + label + " in " + delays[attempt] + "ms after: " + error.message)
      await waitImpl(delays[attempt])
    }
  }
}

function assertPublicGitHubMetadata(url) {
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) throw new Error("Publisher evidence must use a supported public primary API")
  const primaryRepos = new Set(["aquasecurity/trivy", "nodejs/node", "vitest-dev/vitest", "vitejs/vite", "vercel/next.js", "facebook/react", "payloadcms/payload", "withastro/astro", "mastra-ai/mastra", "nodemailer/nodemailer", "better-auth/better-auth", "pnpm/pnpm", "cloudflare/cloudflared", "postgres/postgres", "nginx/nginx", "evanw/esbuild", "tianon/gosu"])
  const repository = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/(?:releases\/(?:latest|tags\/.+)|git\/ref\/tags\/.+)$/)?.[1]
  if (!/^\/advisories\/GHSA-[a-z0-9-]+$/.test(url.pathname) && !primaryRepos.has(repository)) throw new Error("Publisher evidence must use a supported public primary API, not account/repository operations")
}

/** Credential-free first; only confirmed quota exhaustion may use existing CLI auth. */
export async function readPublicPublisherJSON(url, {
  maxWaitMs = Number(process.env.SIAB_PUBLIC_METADATA_MAX_WAIT_SECONDS ?? 0) * 1000,
  nowImpl = Date.now, waitImpl = delay, retryDelays = retryDelaysMs,
} = {}) {
  if (!Number.isSafeInteger(maxWaitMs) || maxWaitMs < 0 || maxWaitMs > 3660000) throw new Error("Public metadata wait budget is invalid")
  const parsed = new URL(url)
  if (parsed.hostname === "api.github.com") assertPublicGitHubMetadata(parsed)
  // Network errors, timeouts, 5xx and unexplained 429 are retried with backoff; quota and permission responses are not.
  const anonymous = () => retryExternal(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error", headers: { Accept: "application/json" } })
    if (response.status >= 500 || (response.status === 429 && response.headers.get("x-ratelimit-remaining") !== "0")) {
      await response.body?.cancel()
      throw new ExternalUnavailableError("Primary publisher evidence unavailable: " + parsed.href + " HTTP " + response.status)
    }
    return response
  }, { delays: retryDelays, waitImpl, label: parsed.href })
  let response = await anonymous()
  if (parsed.hostname === "api.github.com" && [403, 429].includes(response.status) && response.headers.get("x-ratelimit-remaining") === "0") {
    const reset = response.headers.get("x-ratelimit-reset")
    const retryAfter = Number(response.headers.get("retry-after") ?? 0)
    await response.body?.cancel()
    if (maxWaitMs > 0) {
      const now = nowImpl(), resetMs = Number(reset) * 1000
      if (!reset || !/^\d+$/.test(reset) || !Number.isSafeInteger(resetMs) || resetMs <= now ||
          !Number.isSafeInteger(retryAfter) || retryAfter < 0) throw new Error("Public GitHub quota reset is missing or invalid")
      const waitMs = Math.max(resetMs - now, retryAfter * 1000) + 1000
      if (waitMs > maxWaitMs) throw new Error("Public GitHub quota reset exceeds the bounded wait budget")
      console.error("Waiting for public GitHub metadata quota reset until " + new Date(now + waitMs).toISOString())
      await waitImpl(waitMs)
      response = await anonymous() // One fresh anonymous retry; never bypass an authenticated IP policy.
    } else {
      let output
      try { output = execFileSync("gh", ["api", parsed.href], { encoding: "utf8", timeout: 30000, maxBuffer: maxOutput, stdio: ["ignore", "pipe", "pipe"] }) }
      catch (error) { throw new ExternalUnavailableError("Public GitHub quota exhausted and authenticated fallback failed: " + parsed.href + " " + String(error.stderr ?? "").trim().split("\n")[0]) }
      return JSON.parse(output)
    }
  }
  if (!response.ok) {
    await response.body?.cancel()
    const message = "Primary publisher evidence unavailable: " + parsed.href + " HTTP " + response.status
    throw [403, 429].includes(response.status) || response.status >= 500 ? new ExternalUnavailableError(message) : new Error(message)
  }
  const chunks = []; let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > maxOutput) throw new Error("Publisher evidence exceeds its completeness bound")
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

export async function fetchPublisherFact(descriptor, { readGitHubJSON, retryDelays } = {}) {
  const url = new URL(descriptor.url)
  if (url.protocol !== "https:" || !["api.github.com", "raw.githubusercontent.com", "registry.npmjs.org", "nodejs.org", "secdb.alpinelinux.org", "vuln.go.dev", "go.dev", "proxy.golang.org"].includes(url.hostname) || url.username || url.password || !descriptor.id) {
    throw new Error("Publisher fact must use a supported primary HTTPS source")
  }
  if (url.hostname === "api.github.com") assertPublicGitHubMetadata(url)
  const body = url.hostname === "api.github.com" && readGitHubJSON
    ? await readGitHubJSON(url.href) : await readPublicPublisherJSON(url.href, retryDelays ? { retryDelays } : undefined)
  // Use selected publisher facts, not changing download counters or presentation.
  let facts = body
  if (descriptor.kind === "github-advisory") {
    if (body.ghsa_id !== url.pathname.split("/").at(-1) || !Number.isFinite(Date.parse(body.updated_at)) ||
        !["low", "medium", "high", "critical", "unknown"].includes(body.severity) || !Array.isArray(body.vulnerabilities) || !body.vulnerabilities.length) {
      throw new Error("Primary advisory evidence is incomplete: " + descriptor.id)
    }
    facts = { id: body.ghsa_id, aliases: [...new Set([body.cve_id, ...(body.identifiers ?? []).filter(item => item.type === "CVE").map(item => item.value)].filter(Boolean))].sort(), description: body.description, updatedAt: body.updated_at, withdrawnAt: body.withdrawn_at, severity: body.severity, vulnerabilities: body.vulnerabilities, cwes: body.cwes }
  } else if (descriptor.kind === "github-release") {
    const requestedTag = url.pathname.includes("/releases/tags/") ? decodeURIComponent(url.pathname.split("/releases/tags/")[1]) : null
    if ((requestedTag && body.tag_name !== requestedTag) || !body.tag_name || !Number.isFinite(Date.parse(body.published_at)) || body.draft !== false || body.prerelease !== false) throw new Error("Publisher release is missing or unpublished")
    const eligibleForSelection = Date.now() - Date.parse(body.published_at) >= 1440 * 60000
    if (descriptor.selected && !eligibleForSelection) throw new Error("Selected publisher release has not met the release-age floor")
    facts = { tag: body.tag_name, publishedAt: body.published_at, draft: body.draft, prerelease: body.prerelease, eligibleForSelection, body: body.body }
    if (descriptor.assets) {
      if (!Array.isArray(descriptor.assets) || !descriptor.assets.length || new Set(descriptor.assets).size !== descriptor.assets.length) throw new Error("Publisher asset selection is malformed")
      facts.assets = descriptor.assets.map(name => {
        const matches = body.assets?.filter(asset => asset.name === name) ?? []
        if (matches.length !== 1 || !/^sha256:[a-f0-9]{64}$/.test(matches[0].digest ?? "")) throw new Error("Selected publisher asset digest is missing or ambiguous")
        return { name, digest: matches[0].digest }
      }).sort((a, b) => a.name.localeCompare(b.name))
    }
  } else if (descriptor.kind === "npm-version") {
    const requested = decodeURIComponent(url.pathname).match(/^\/((?:@[^/]+\/)?[^/]+)\/([^/]+)$/)
    if (!requested || body.name !== requested[1] || (requested[2] !== "latest" && body.version !== requested[2]) ||
        !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(body.version ?? "") || !body.dist?.integrity) {
      throw new Error("Published package identity is missing")
    }
    facts = { name: body.name, version: body.version, engines: body.engines, peers: body.peerDependencies, dependencies: body.dependencies, integrity: body.dist.integrity }
  } else if (descriptor.kind !== "json" || !body || typeof body !== "object" || !Object.keys(body).length) {
    throw new Error("Unsupported or incomplete publisher evidence")
  }
  return { id: descriptor.id, url: descriptor.url, sha256: publisherFactHash(facts), facts }
}

/** tolerateUnavailable (CI only): record sources that stay unreachable after retries in `unavailable` instead of failing. */
export async function collectSourceEvidence(root, descriptors, constraints = [], { tolerateUnavailable = false } = {}) {
  root = resolve(root)
  const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"))
  const node = (await readFile(resolve(root, ".nvmrc"), "utf8")).trim()
  const pnpm = execFileSync("pnpm", ["--version"], { cwd: root, encoding: "utf8", timeout: 10000 }).trim()
  if (process.versions.node !== node || !process.release.lts || manifest.packageManager !== "pnpm@" + pnpm) throw new Error("Dependency evidence requires the exact approved Node LTS and pnpm")
  if (!Array.isArray(descriptors) || !descriptors.length || descriptors.length > 256) throw new Error("Publisher evidence inventory is missing or exceeds its bound")
  const before = await dependencyIdentities(root)
  const audits = {}
  const unavailable = []
  const tolerate = (id, error) => {
    if (!tolerateUnavailable || !(error instanceof ExternalUnavailableError)) throw error
    console.error(id + " unavailable after retries (CI continues; publication and release fail closed): " + error.message)
    unavailable.push({ id, reason: error.message })
  }
  for (const scope of ["full", "production"]) {
    const args = ["audit", ...(scope === "production" ? ["--prod"] : []), "--json", "--registry=https://registry.npmjs.org"]
    try {
      audits[scope] = await retryExternal(async () => {
        const result = spawnSync("pnpm", args, { cwd: root, encoding: "utf8", timeout: 180000, maxBuffer: maxOutput })
        let parsed = null
        try { parsed = JSON.parse(result.stdout) } catch { /* reported below */ }
        // pnpm exits 1 when advisories exist; anything else (or a body without advisories) is a failed registry request.
        if (result.error || ![0, 1].includes(result.status) || !parsed?.advisories) throw new ExternalUnavailableError("Dependency audit unavailable or incomplete: " + scope)
        return parsed
      }, { label: "pnpm audit " + scope })
      normalizeAudit(audits[scope], scope)
    } catch (error) { tolerate("audit:" + scope, error); audits[scope] = null }
  }
  const facts = []
  const factsStartedAt = Date.now()
  let factBytes = 0
  for (const descriptor of descriptors) {
    if (Date.now() - factsStartedAt > 10 * 60000) throw new Error("Publisher collection exceeded its completeness time bound")
    let fact
    try { fact = await fetchPublisherFact(descriptor) } catch (error) { tolerate(descriptor.id, error); continue }
    factBytes += Buffer.byteLength(JSON.stringify(fact))
    if (factBytes > 64 * 1024 * 1024) throw new Error("Publisher evidence exceeded its total completeness bound")
    facts.push(fact)
  }
  const lock = await readFile(resolve(root, "pnpm-lock.yaml"), "utf8")
  const publisherVersions = []
  for (const entry of constraints) {
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(entry.package ?? "") || !/^(?:[\w.-]+\/)*package\.json$/.test(entry.manifest ?? "") || entry.manifest.split("/").includes("..")) throw new Error("Publisher manifest identity is malformed")
    const manifest = JSON.parse(await readFile(resolve(root, entry.manifest), "utf8"))
    const escaped = entry.package.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const versions = [...lock.matchAll(new RegExp(String.raw`^  ['"]?${escaped}@([^\s:'"(]+)`, "gm"))].map((match) => match[1])
    publisherVersions.push({ package: entry.package, manifest: entry.manifest,
      specifier: manifest.dependencies?.[entry.package] ?? manifest.devDependencies?.[entry.package], lockedVersions: [...new Set(versions)].sort() })
  }
  const after = await dependencyIdentities(root)
  if (before.graph.sha256 !== after.graph.sha256 || before.configuration.sha256 !== after.configuration.sha256) throw new Error("Dependency inputs changed during collection")
  return { schemaVersion: 2, collectedAt: new Date().toISOString(), sourceSHA: git(root, ["rev-parse", "HEAD"]),
    sourceDirty: Boolean(git(root, ["status", "--porcelain"])), graphHash: after.graph.sha256, configurationHash: after.configuration.sha256,
    inputs: after, toolchain: { node, nodeLts: process.release.lts, pnpm },
    auditRegistry: "https://registry.npmjs.org",
    verificationRunId: process.env.GITHUB_RUN_ID ?? null, verificationRunAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    audits, facts, unavailable, publisherVersions }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 3) throw new Error("Usage: node scripts/collect-dependency-evidence.mjs [output.json]")
  const root = fileURLToPath(new URL("..", import.meta.url))
  const record = JSON.parse(await readFile(resolve(root, "docs/dependency-security.json"), "utf8"))
  const evidence = await collectSourceEvidence(root, record.publisherFacts, record.publisherConstraints, { tolerateUnavailable: toleratesUnavailable() })
  const output = resolve(process.argv[2] ?? resolve(root, "artifacts/dependency-source.json"))
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n")
  console.log("Current full/production and primary publisher evidence collected for " + evidence.sourceSHA + (evidence.sourceDirty ? " (dirty; not release evidence)" : ""))
}
