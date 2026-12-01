import { canonicalHash } from "./image-artifact.mjs"
import { isDeepStrictEqual } from "node:util"

const day = 86400000
const states = ["affected", "under_investigation", "not_affected", "fixed"]
const severities = ["info", "low", "moderate", "high", "critical", "unknown"]
const text = value => typeof value === "string" && Boolean(value.trim())
const coverageGaps = ["NATIVE_ANALYSIS_INCOMPLETE", "UNVERSIONED_NATIVE_COMPONENT", "WORKER_NATIVE_MAPPING_INCOMPLETE"]
const hash = value => /^[a-f0-9]{64}$/.test(value ?? "")

/** The sole risk decision (production-risk-v2). Callers validate source/bytes/coverage before supplying items.
 *  Blocks: failed/unknown required verification; known-exploited findings; high/critical/unknown findings that
 *  have a fix (upgrade) or lack a current exception record (owner, issue, deadline <= 30 days).
 *  Moderate/low/info findings never block: they are reported as tracked. A record is only needed for an
 *  exception or a not_affected/fixed claim, and is keyed by scope + advisory + package (not version or text). */
export function evaluateReleaseRisk({ items, requirements = [], now = Date.now() }) {
  if (!Array.isArray(items) || !Array.isArray(requirements) || !Number.isFinite(now)) throw new Error("Complete release-risk inputs are required")
  const blockers = [], findingBlockers = [], tracked = []
  for (const requirement of requirements) {
    if (!text(requirement?.id) || !["passed", "failed", "unknown"].includes(requirement.status)) throw new Error("Verification requirement is malformed")
    if (requirement.status !== "passed") blockers.push({ id: requirement.id, reason: requirement.reason || "Required verification is incomplete" })
  }
  for (const { finding, review, binding } of items) {
    const block = reason => { const entry = { id: finding?.id ?? "missing-finding", scope: binding?.scope, reason }; blockers.push(entry); findingBlockers.push(entry) }
    const track = note => tracked.push({ id: finding.id, scope: binding?.scope, package: finding.package, severity: finding.severity, fixAvailable: finding.fixAvailable === true, ...(review ? { owner: review.reviewOwner, issue: review.issue, deadline: review.deadline } : {}), ...(note ? { note } : {}) })
    if (!text(finding?.id) || !severities.includes(finding.severity) || typeof finding.knownExploited !== "boolean") { block("Finding is malformed"); continue }
    // Coverage gaps are not vulnerabilities: they block release (like failed verification), not CI.
    if (coverageGaps.includes(finding.id)) { blockers.push({ id: finding.id, scope: binding?.scope, reason: "Required analysis coverage is incomplete" }); continue }
    const serious = finding.knownExploited || ["high", "critical", "unknown"].includes(finding.severity)
    const reviewedAt = Date.parse(review?.reviewedAt), deadline = Date.parse(review?.deadline)
    const current = Boolean(review) && states.includes(review.state) && text(review.reason) && text(review.reviewOwner) &&
      [reviewedAt, deadline].every(Number.isFinite) && reviewedAt <= now && deadline > now && deadline > reviewedAt
    if (review && ["not_affected", "fixed"].includes(review.state)) {
      const proof = review.evidence
      const proven = current &&
        text(binding?.scope) && text(binding.platform) && hash(binding.fingerprint) && hash(binding.advisoryHash) && isDeepStrictEqual(proof?.binding, binding) &&
        text(proof.justification) && proof.sources?.length && !proof.sources.some(source => !text(source) || !review.sources?.includes(source)) && deadline - reviewedAt <= 90 * day
      if (proven) continue
      if (serious) { block("Nonaffected/fixed disposition lacks current exact scoped evidence"); continue }
      track("not_affected/fixed claim is stale; tracked as affected"); continue
    }
    if (finding.knownExploited) { block("Known-exploited finding remains unresolved"); continue }
    // Without alias coverage the known-exploited check cannot be trusted, whatever the severity.
    if (finding.aliasesResolved === false) { block("Required CVE alias coverage is unresolved"); continue }
    if (!serious) { track(); continue }
    if (finding.fixAvailable === true) { block("High/critical finding has a fix available: upgrade"); continue }
    const exception = current && ["affected", "under_investigation"].includes(review.state) && /^https:\/\/[^\s]+$/.test(review.issue ?? "") && deadline - reviewedAt <= 30 * day
    if (!exception) { block("High/critical/unknown finding without a fix needs a current exception record (owner, issue, deadline <= 30 days)"); continue }
    track("exception")
  }
  return { status: blockers.length ? "blocked" : "ready", releaseBlocked: blockers.length > 0, blockers, findingBlockers, tracked }
}

/** A reference/date-only update is audit data, not changed vulnerability semantics. */
export function securityFacts(value) {
  if (Array.isArray(value)) return value.map(securityFacts)
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().filter(key => !["references", "source", "modifiedAt", "modified", "updatedAt", "published", "publishedAt"].includes(key)).map(key => [key, key === "dataSource" ? { ID: value[key]?.ID } : value[key]]))
  return value
}


/** Records are keyed by scope + advisory + package: a package rebuild (new version) keeps its record. */
export const dispositionKey = row => JSON.stringify([row.scope, row.id, row.package])

export function reviewedRiskItems(inventory, reviews, { facts, binding }) {
  const catalog = facts?.find(fact => fact.id === "cisa-kev")?.facts
  if (!Array.isArray(catalog?.vulnerabilities) || catalog.count !== catalog.vulnerabilities.length || !Number.isFinite(Date.parse(catalog.dateReleased)) || catalog.vulnerabilities.some(entry => !/^CVE-\d{4}-\d{4,}$/.test(entry.cveID ?? ""))) throw new Error("Authoritative known-exploited catalog is unavailable or malformed")
  const exploited = new Set(catalog.vulnerabilities.map(entry => entry.cveID))
  return inventory.map(finding => {
    const review = reviews.get(dispositionKey(finding))
    const sources = (review?.sources ?? []).map(id => facts.find(fact => fact.id === id))
    if (sources.some(source => !source)) throw new Error("Disposition primary source is unavailable")
    if (review && ["not_affected", "fixed"].includes(review.state) && !review.evidence?.sources?.some(id => sources.some(source => source.id === id && (source.facts?.id === finding.id || source.facts?.aliases?.includes(finding.id))))) throw new Error("Nonaffected/fixed decision lacks advisory-specific primary evidence")
    const validAlias = id => typeof id === "string" && /^(?:CVE-\d{4}-\d{4,}|GHSA-[a-z0-9-]+|GO-\d{4}-\d{4,})$/.test(id)
    if (finding.aliases !== undefined && (!Array.isArray(finding.aliases) || finding.aliases.some(id => !validAlias(id)))) throw new Error("Finding aliases are malformed")
    const catalogFacts = facts.filter(source => typeof source.facts?.id === "string")
    for (const source of catalogFacts) if (source.facts.aliases !== undefined && (!Array.isArray(source.facts.aliases) || source.facts.aliases.some(id => !validAlias(id)))) throw new Error("Authoritative advisory aliases are malformed")
    const identifiers = new Set([finding.id, ...(finding.aliases ?? [])])
    let changed = true
    while (changed) {
      changed = false
      for (const source of catalogFacts) {
        const data = source.facts
        if (!Array.isArray(data.aliases) || (!identifiers.has(data.id) && !data.aliases.some(id => identifiers.has(id)))) continue
        for (const id of [data.id, ...data.aliases]) if (!identifiers.has(id)) { identifiers.add(id); changed = true }
      }
    }
    const isCve = id => /^CVE-\d{4}-\d{4,}$/.test(id)
    // OSV aliases are optional: an exact primary Go record without that field
    // explicitly has no published aliases, unlike missing advisory coverage.
    const hasAliasInventory = source => Array.isArray(source.facts.aliases) ||
      (/^GO-\d{4}-\d{4,}$/.test(source.facts.id) && source.url === "https://vuln.go.dev/ID/" + source.facts.id + ".json" &&
       /^\d+\.\d+\.\d+$/.test(source.facts.schema_version ?? "") && source.facts.aliases === undefined)
    const coverage = ["NATIVE_ANALYSIS_INCOMPLETE", "UNVERSIONED_NATIVE_COMPONENT", "WORKER_NATIVE_MAPPING_INCOMPLETE"].includes(finding.id)
    const aliasesResolved = isCve(finding.id) || coverage || [...identifiers].filter(id => !isCve(id)).every(id => (id === finding.id && Array.isArray(finding.aliases)) || catalogFacts.some(source => source.facts.id === id && hasAliasInventory(source)))
    const aliases = [...identifiers]
    const context = typeof binding === "function" ? binding(finding) : binding
    return { finding: { ...finding, aliasesResolved, knownExploited: aliases.some(id => exploited.has(id)) }, review,
      binding: { ...context, advisoryHash: canonicalHash({ finding: securityFacts(finding), sources: sources.map(source => ({ id: source.id, facts: securityFacts(source.facts) })).sort((a, b) => a.id.localeCompare(b.id)) }) } }
  })
}
