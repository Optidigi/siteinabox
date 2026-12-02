import { canonicalHash } from "./image-artifact.mjs"
import { isDeepStrictEqual } from "node:util"

const day = 86400000
const states = ["affected", "under_investigation", "not_affected", "fixed"]
const severities = ["info", "low", "moderate", "high", "critical", "unknown"]
const text = value => typeof value === "string" && Boolean(value.trim())
const coverageGaps = ["NATIVE_ANALYSIS_INCOMPLETE", "UNVERSIONED_NATIVE_COMPONENT", "WORKER_NATIVE_MAPPING_INCOMPLETE"]
const hash = value => /^[a-f0-9]{64}$/.test(value ?? "")

export const releaseGraceDays = 7
export const waiverMaxDays = 30
export const dependencyModes = ["ci", "publish", "release", "report"]

/** The sole risk decision (production-risk-v3). Callers validate source/bytes/coverage before supplying items.
 *  findingBlockers block everywhere (CI, publication, release): known-exploited findings and critical findings
 *  in production/image scope (a critical without a fix may carry a waiver).
 *  releaseBlockers block only the :stable release: other high/unknown findings (with or without a fix) and
 *  findings whose alias coverage is unresolved, unless a current waiver (owner, https issue, expiry <= 30 days)
 *  covers them or the advisory was first published less than 7 days ago. CI reports them as warnings.
 *  requirementBlockers (failed verification, coverage gaps) block publication and release, not CI.
 *  The full (devDependencies) audit scope is reported only and never blocks. Moderate/low/info are tracked.
 *  A record is keyed by scope + advisory + package (not version or text). */
export function evaluateReleaseRisk({ items, requirements = [], now = Date.now() }) {
  if (!Array.isArray(items) || !Array.isArray(requirements) || !Number.isFinite(now)) throw new Error("Complete release-risk inputs are required")
  const requirementBlockers = [], findingBlockers = [], releaseBlockers = [], warnings = [], tracked = []
  for (const requirement of requirements) {
    if (!text(requirement?.id) || !["passed", "failed", "unknown"].includes(requirement.status)) throw new Error("Verification requirement is malformed")
    if (requirement.status !== "passed") requirementBlockers.push({ id: requirement.id, reason: requirement.reason || "Required verification is incomplete" })
  }
  for (const { finding, review, binding } of items) {
    const scope = finding?.scope ?? binding?.scope
    const entry = reason => ({ id: finding?.id ?? "missing-finding", scope, package: finding?.package, severity: finding?.severity, fixAvailable: finding?.fixAvailable === true, reason })
    const track = note => tracked.push({ id: finding.id, scope, package: finding.package, severity: finding.severity, fixAvailable: finding.fixAvailable === true, ...(review ? { owner: review.reviewOwner, issue: review.issue, deadline: review.deadline } : {}), ...(note ? { note } : {}) })
    if (!text(finding?.id) || !severities.includes(finding.severity) || typeof finding.knownExploited !== "boolean") { findingBlockers.push(entry("Finding is malformed")); continue }
    // Coverage gaps are not vulnerabilities: they block publication and release (like failed verification), not CI.
    if (coverageGaps.includes(finding.id)) { requirementBlockers.push({ id: finding.id, scope, reason: "Required analysis coverage is incomplete" }); continue }
    const serious = finding.knownExploited || ["high", "critical", "unknown"].includes(finding.severity)
    const reviewedAt = Date.parse(review?.reviewedAt), deadline = Date.parse(review?.deadline)
    const current = Boolean(review) && states.includes(review.state) && text(review.reason) && text(review.reviewOwner) &&
      [reviewedAt, deadline].every(Number.isFinite) && reviewedAt <= now && deadline > now && deadline > reviewedAt
    let note
    if (review && ["not_affected", "fixed"].includes(review.state)) {
      const proof = review.evidence
      const proven = current &&
        text(binding?.scope) && text(binding.platform) && hash(binding.fingerprint) && hash(binding.advisoryHash) && isDeepStrictEqual(proof?.binding, binding) &&
        text(proof.justification) && proof.sources?.length && !proof.sources.some(source => !text(source) || !review.sources?.includes(source)) && deadline - reviewedAt <= 90 * day
      if (proven) continue
      note = "not_affected/fixed claim lacks current exact scoped evidence; treated as affected"
    }
    const waiver = !note && current && ["affected", "under_investigation"].includes(review.state) && /^https:\/\/[^\s]+$/.test(review.issue ?? "") && deadline - reviewedAt <= waiverMaxDays * day
    const unresolvedAliases = finding.aliasesResolved === false
    // The full audit includes devDependencies; anything that ships is also reported under production or image scope.
    if (scope === "full") {
      if (waiver) track("waiver")
      else if (serious || unresolvedAliases) warnings.push({ ...entry("Dev-only (full audit) finding: reported, never blocks"), devOnly: true })
      else track(note)
      continue
    }
    if (finding.knownExploited) { findingBlockers.push(entry("Known-exploited finding remains unresolved" + (note ? " (" + note + ")" : ""))); continue }
    if (finding.severity === "critical") {
      if (finding.fixAvailable === true) findingBlockers.push(entry("Critical finding has a fix available: upgrade"))
      else if (!waiver) findingBlockers.push(entry("Critical finding without a fix needs a current waiver (owner, issue, expiry <= 30 days)"))
      else track("waiver")
      continue
    }
    if (!serious && !unresolvedAliases) { track(note); continue }
    if (waiver) { track("waiver"); continue }
    const reason = (unresolvedAliases ? "Required CVE alias coverage is unresolved" :
      finding.fixAvailable === true ? "High/unknown finding has a fix available: upgrade" : "High/unknown finding without a fix") +
      "; blocks release unless fixed or waived (owner, issue, expiry <= 30 days)" + (note ? " (" + note + ")" : "")
    const published = Date.parse(finding.publishedAt)
    const graceEnds = Number.isFinite(published) && published <= now + 300000 && now - published < releaseGraceDays * day ? new Date(published + releaseGraceDays * day).toISOString() : null
    warnings.push({ ...entry(reason), ...(graceEnds ? { graceEnds } : {}) })
    if (!graceEnds) releaseBlockers.push(entry(reason))
  }
  const blockers = [...requirementBlockers, ...findingBlockers, ...releaseBlockers]
  return { status: blockers.length ? "blocked" : "ready", releaseBlocked: blockers.length > 0, blockers, requirementBlockers, findingBlockers, releaseBlockers, warnings, tracked }
}

/** What fails in each mode: CI (PRs and main), publication to :main, release to :stable, or report only. */
export function blockingFor(decision, mode) {
  if (mode === "ci") return decision.findingBlockers
  if (mode === "publish") return [...decision.requirementBlockers, ...decision.findingBlockers]
  if (mode === "release") return decision.blockers
  if (mode === "report") return []
  throw new Error("Unknown dependency gate mode: " + mode)
}

/** A reference/date-only update is audit data, not changed vulnerability semantics. */
export function securityFacts(value) {
  if (Array.isArray(value)) return value.map(securityFacts)
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().filter(key => !["references", "source", "modifiedAt", "modified", "updatedAt", "published", "publishedAt"].includes(key)).map(key => [key, key === "dataSource" ? { ID: value[key]?.ID } : value[key]]))
  return value
}


/** Records are keyed by scope + advisory + package: a package rebuild (new version) keeps its record. */
export const dispositionKey = row => JSON.stringify([row.scope, row.id, row.package])

/** allowMissingCatalog: CI only, when the KEV catalog could not be fetched (recorded as unavailable). Findings are
 *  then marked knownExploitedUnchecked and the caller reports a warning; publication and release never allow it. */
export function reviewedRiskItems(inventory, reviews, { facts, binding, allowMissingCatalog = false, unavailableSources = new Set() }) {
  const catalogMissing = allowMissingCatalog && Array.isArray(facts) && !facts.some(fact => fact.id === "cisa-kev")
  const catalog = catalogMissing ? { count: 0, dateReleased: new Date(0).toISOString(), vulnerabilities: [] } : facts?.find(fact => fact.id === "cisa-kev")?.facts
  if (!Array.isArray(catalog?.vulnerabilities) || catalog.count !== catalog.vulnerabilities.length || !Number.isFinite(Date.parse(catalog.dateReleased)) || catalog.vulnerabilities.some(entry => !/^CVE-\d{4}-\d{4,}$/.test(entry.cveID ?? ""))) throw new Error("Authoritative known-exploited catalog is unavailable or malformed")
  const exploited = new Set(catalog.vulnerabilities.map(entry => entry.cveID))
  return inventory.map(finding => {
    const review = reviews.get(dispositionKey(finding))
    const sources = (review?.sources ?? []).filter(id => !unavailableSources.has(id)).map(id => facts.find(fact => fact.id === id))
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
    return { finding: { ...finding, aliasesResolved, knownExploited: aliases.some(id => exploited.has(id)), ...(catalogMissing ? { knownExploitedUnchecked: true } : {}) }, review,
      binding: { ...context, advisoryHash: canonicalHash({ finding: securityFacts(finding), sources: sources.map(source => ({ id: source.id, facts: securityFacts(source.facts) })).sort((a, b) => a.id.localeCompare(b.id)) }) } }
  })
}
