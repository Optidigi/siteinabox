import { canonicalHash } from "./image-artifact.mjs"
import { dependencyImageApplications } from "./image-evidence.mjs"
import { blockingFor, dependencyModes, dispositionKey, evaluateReleaseRisk, reviewedRiskItems, securityFacts } from "./release-risk.mjs"
const severities = ["info", "low", "moderate", "high", "critical"]
const hashPattern = /^[a-f0-9]{64}$/
const text = (value) => typeof value === "string" && value.trim().length > 0
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const identity = (row) => JSON.stringify([row.scope, row.id, row.package, row.version])

function paths(value) {
  if (!Array.isArray(value) || !value.length || value.some((entry) => !text(entry))) {
    throw new Error("Advisory paths are missing or malformed")
  }
  return [...new Set(value)].sort()
}

/** Records are only waivers (owner, https issue, expiry <= 30 days) and not_affected/fixed claims.
 *  Keyed by scope + advisory + package; version and advisory text are informational. */
export function reviewedDispositions(record, scopes, facts) {
  const allowed = ["full", "production", ...dependencyImageApplications.map(app => "image:" + app)]
  if (record?.schemaVersion !== 4 || record.policy !== "production-risk-v3" || !Array.isArray(record.findings)) throw new Error("Approved canonical risk policy is missing")
  const all = new Map()
  for (const row of record.findings) {
    if (!row || !allowed.includes(row.scope) || !text(row.id) || !text(row.package) || all.has(dispositionKey(row)) ||
        !["affected", "under_investigation", "not_affected", "fixed"].includes(row.state) || !text(row.reason) || !text(row.reviewOwner) ||
        (row.sources !== undefined && (!Array.isArray(row.sources) || row.sources.some(id => !facts.has(id))))) throw new Error("Invalid or unknown finding disposition")
    all.set(dispositionKey(row), row)
  }
  return new Map([...all].filter(([, row]) => scopes.includes(row.scope)))
}

/** Records whose finding is gone. Reported, never blocking: delete them when convenient. */
export function staleDispositions(inventory, reviews) {
  const live = new Set(inventory.map(dispositionKey))
  return [...reviews.keys()].filter(key => !live.has(key))
}

/** Security floors only: every locked version of a reviewed package must be at least its minimumQualifiedVersion.
 *  The exact specifier and locked versions are not pinned here, so Renovate updates need no hand edit. */
export function validatePublisherConstraints(record, actual) {
  if (!Array.isArray(record.publisherConstraints) || !record.publisherConstraints.length || !Array.isArray(actual)) throw new Error("Publisher security constraints are missing")
  const facts = new Set(record.publisherFacts.map((fact) => fact.id))
  const parse = (version) => typeof version === "string" ? version.match(/^(\d+)\.(\d+)\.(\d+)(?:[-+][\w.-]+)?$/)?.slice(1).map(Number) : undefined
  const atLeast = (value, floor) => {
    const left = parse(value), right = parse(floor)
    for (let index = 0; index < 3; index += 1) { if (left[index] !== right[index]) return left[index] > right[index] }
    return !/-/.test(value) // a prerelease of the floor version is below it
  }
  const seen = new Set()
  for (const entry of record.publisherConstraints) {
    const key = JSON.stringify([entry.package, entry.manifest])
    const found = actual.find((value) => value.package === entry.package && value.manifest === entry.manifest)
    if (!text(entry.package) || !text(entry.manifest) || seen.has(key) || !/^\d+\.\d+\.\d+$/.test(entry.minimumQualifiedVersion ?? "") ||
        !entry.sources?.length || entry.sources.some((id) => !facts.has(id)) ||
        !found || !text(found.specifier) || !Array.isArray(found.lockedVersions) || !found.lockedVersions.length ||
        found.lockedVersions.some((version) => !parse(version) || !atLeast(version, entry.minimumQualifiedVersion))) {
      throw new Error("Publisher-reviewed package is missing or below its security floor: " + entry.package + " (minimum " + entry.minimumQualifiedVersion + ", locked " + (found?.lockedVersions?.join(", ") || "none") + ")")
    }
    seen.add(key)
  }
  if (actual.length !== seen.size) throw new Error("Publisher package inventory differs from the reviewed constraints")
}

/** Normalize complete pnpm audit results, never an output excerpt. */
export function normalizeAudit(audit, scope = "full") {
  if (!audit || !audit.advisories || typeof audit.advisories !== "object" || Array.isArray(audit.advisories) ||
      !audit.metadata?.vulnerabilities || !["full", "production"].includes(scope)) {
    throw new Error("Advisory inventory unavailable or malformed")
  }
  const counts = Object.fromEntries(severities.map((severity) => [severity, 0]))
  const rows = []
  const seen = new Set()
  for (const advisory of Object.values(audit.advisories)) {
    if (!advisory || !text(advisory.github_advisory_id) || !text(advisory.module_name) ||
        !severities.includes(advisory.severity) || !Array.isArray(advisory.findings) || !advisory.findings.length) {
      throw new Error("Advisory inventory is incomplete or malformed")
    }
    if (advisory.cves !== undefined && (!Array.isArray(advisory.cves) || advisory.cves.some(id => !/^CVE-\d{4}-\d{4,}$/.test(id ?? "")))) throw new Error("Audit CVE aliases are malformed")
    counts[advisory.severity] += 1
    for (const finding of advisory.findings) {
      if (!/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(finding?.version ?? "")) throw new Error("Invalid advisory package version")
      const row = { scope, id: advisory.github_advisory_id, package: advisory.module_name,
        version: finding.version, severity: advisory.severity, fixAvailable: text(advisory.patched_versions) && advisory.patched_versions !== "<0.0.0", ...(Number.isFinite(Date.parse(advisory.created)) ? { publishedAt: advisory.created } : {}), ...(Array.isArray(advisory.cves) ? { aliases: [...new Set(advisory.cves)].sort() } : {}), paths: paths(finding.paths) }
      if (seen.has(identity(row))) throw new Error("Duplicate advisory inventory finding")
      seen.add(identity(row)); rows.push(row)
    }
  }
  if (severities.some((severity) => audit.metadata.vulnerabilities[severity] !== counts[severity])) {
    throw new Error("Incomplete audit response: severity totals do not match advisories")
  }
  return rows.sort((a, b) => identity(a).localeCompare(identity(b)))
}

/** Validate fresh source evidence, then delegate the risk decision.
 *  mode: ci (PRs and main), publish (:main), release (:stable) or report. Only CI tolerates publisher facts or audits
 *  that the collector recorded as unavailable after retries; they become warnings. */
export function validateDependencyReview({ record, graphHash, configurationHash, audits, facts, now = Date.now(), mode = "ci", unavailable = [] }) {
  if (!dependencyModes.includes(mode)) throw new Error("Unknown dependency gate mode: " + mode)
  if (!Number.isFinite(now) || ![graphHash, configurationHash].every(value => hashPattern.test(value ?? "")) || !text(record?.reviewOwner) || !Array.isArray(facts) || !facts.length || !Array.isArray(record.publisherFacts) || !Array.isArray(unavailable)) throw new Error("Complete source evidence and reviewed policy are required")
  const tolerated = new Set()
  for (const entry of unavailable) {
    if (mode !== "ci") throw new Error("External evidence unavailable (" + mode + " fails closed): " + entry?.id)
    if (!text(entry?.id) || !text(entry.reason)) throw new Error("Unavailable evidence entry is malformed")
    tolerated.add(entry.id)
  }
  const warnings = [...tolerated].map(id => ({ id, reason: "External evidence unavailable after retries: " + unavailable.find(entry => entry.id === id).reason }))
  const current = new Map()
  for (const fact of facts) {
    if (!text(fact?.id) || current.has(fact.id) || !/^https:\/\//.test(fact.url ?? "") || canonicalHash(fact.facts) !== fact.sha256) throw new Error("Publisher evidence is malformed or altered")
    current.set(fact.id, fact)
  }
  for (const descriptor of record.publisherFacts) {
    const fact = current.get(descriptor.id)
    if (!fact && tolerated.has(descriptor.id)) continue
    if (!fact || fact.url !== descriptor.url || !["pin", "advisory", "monitor"].includes(descriptor.role) || (descriptor.role === "pin" && canonicalHash(securityFacts(fact.facts)) !== descriptor.securityHash)) throw new Error("Selected publisher pin changed; review required")
  }
  if ([...current.keys()].some(id => !record.publisherFacts.some(descriptor => descriptor.id === id)) || current.size + [...tolerated].filter(id => !id.startsWith("audit:")).length !== record.publisherFacts.length) throw new Error("Unreviewed publisher evidence present")
  const reviewed = reviewedDispositions(record, ["full", "production"], new Set(record.publisherFacts.map(descriptor => descriptor.id)))
  const inventory = ["full", "production"].filter(scope => !(audits?.[scope] == null && tolerated.has("audit:" + scope))).flatMap(scope => normalizeAudit(audits?.[scope], scope))
  const stale = staleDispositions(inventory, reviewed)
  const items = reviewedRiskItems(inventory, reviewed, { facts, allowMissingCatalog: tolerated.has("cisa-kev"), unavailableSources: tolerated, binding: finding => ({ scope: finding.scope, platform: "source", fingerprint: canonicalHash({ graphHash, configurationHash }) }) })
  const decision = evaluateReleaseRisk({ items, now })
  const blocking = blockingFor(decision, mode)
  if (blocking.length) throw new Error(label(mode) + " blocked by source risk: " + blocking.map(item => item.id + " (" + item.reason + ")").join(", "))
  return { reviewedFindings: inventory.length, staleDispositions: stale, ...decision, warnings: [...warnings, ...decision.warnings] }
}

export const label = mode => ({ ci: "CI", publish: "Publication", release: "Release", report: "Report" })[mode]
