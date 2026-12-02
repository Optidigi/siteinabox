import test from "node:test"
import assert from "node:assert/strict"
import { canonicalHash } from "./image-artifact.mjs"
import { securityFacts } from "./release-risk.mjs"
import { normalizeAudit, validateDependencyReview } from "./check-dependency-security.mjs"
const now = Date.parse("2026-10-21T00:00:00Z"), hash = "a".repeat(64)
const advisory = { github_advisory_id: "GHSA-test-test-test", module_name: "fixture", severity: "high", findings: [{ version: "1.0.0", paths: ["apps__cms>fixture"] }] }
const audit = () => ({ advisories: { fixture: structuredClone(advisory) }, metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 1, critical: 0 } } })
const clean = () => ({ advisories: {}, metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } } })
function input() {
  const bodies = [{ id: "fixture-upstream", url: "https://example.test/advisory", facts: { id: advisory.github_advisory_id, aliases: [], vulnerabilities: [{ range: "<1.1.0" }] } }, { id: "cisa-kev", url: "https://example.test/kev", facts: { count: 0, dateReleased: "2026-10-20T00:00:00Z", vulnerabilities: [] } }]
  const facts = bodies.map(f => ({ ...f, sha256: canonicalHash(f.facts) }))
  const record = { schemaVersion: 4, policy: "production-risk-v3", reviewOwner: "security owner", publisherFacts: facts.map(f => ({ id: f.id, url: f.url, role: f.id === "cisa-kev" ? "monitor" : "pin", securityHash: canonicalHash(securityFacts(f.facts)) })), findings: ["full", "production"].map(scope => ({ scope, id: advisory.github_advisory_id, package: "fixture", version: "1.0.0", severity: "high", paths: ["apps__cms>fixture"], state: "under_investigation", reason: "Package found; applicability under review", reviewOwner: "security owner", reviewedAt: "2026-10-20T00:00:00Z", deadline: "2026-10-27T00:00:00Z", issue: "https://example.test/issue/1", sources: ["fixture-upstream"] })) }
  return { record, facts, graphHash: hash, configurationHash: hash, audits: { full: audit(), production: audit() }, now }
}
test("high findings: a current waiver passes; with a fix or without a waiver they warn in CI and block release", () => {
  const x = input(); const result = validateDependencyReview(x)
  assert.equal(result.findingBlockers.length, 0); assert.equal(result.tracked.length, 2)
  assert.equal(validateDependencyReview({ ...input(), mode: "release" }).releaseBlocked, false)
  // Expired waiver: CI warns, release blocks.
  const expired = { ...input(), now: Date.parse("2026-10-28T00:00:00Z") }
  assert.equal(validateDependencyReview(expired).warnings.length, 2)
  assert.throws(() => validateDependencyReview({ ...expired, mode: "release" }), /Release blocked.*waive/)
  const fixed = input(); fixed.record.findings = []; for (const scope of ["full", "production"]) fixed.audits[scope].advisories.fixture.patched_versions = ">=1.1.0"
  const warned = validateDependencyReview(fixed)
  assert.equal(warned.findingBlockers.length, 0); assert.equal(warned.warnings.filter(item => item.devOnly).length, 1)
  assert.match(warned.warnings.find(item => item.scope === "production").reason, /fix available/)
  assert.equal(validateDependencyReview({ ...fixed, mode: "publish" }).releaseBlocked, true)
  assert.throws(() => validateDependencyReview({ ...fixed, mode: "release" }), /Release blocked.*GHSA-test-test-test \(High\/unknown finding has a fix available/)
  // A waiver also covers a high finding with a fix.
  const waived = input(); for (const scope of ["full", "production"]) waived.audits[scope].advisories.fixture.patched_versions = ">=1.1.0"
  assert.equal(validateDependencyReview({ ...waived, mode: "release" }).releaseBlocked, false)
})
test("critical production findings block CI; dev-only (full audit) findings never block", () => {
  const critical = input(); critical.record.findings = []
  for (const scope of ["full", "production"]) Object.assign(critical.audits[scope], { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 1 } } }) && Object.assign(critical.audits[scope].advisories.fixture, { severity: "critical", patched_versions: ">=1.1.0" })
  assert.throws(() => validateDependencyReview(critical), /CI blocked.*Critical finding has a fix available/)
  const devOnly = structuredClone(critical); devOnly.audits.production = clean()
  for (const mode of ["ci", "publish", "release", "report"]) assert.equal(validateDependencyReview({ ...devOnly, mode }).findingBlockers.length, 0)
  assert.equal(validateDependencyReview({ ...devOnly, mode: "release" }).releaseBlocked, false)
  assert.equal(validateDependencyReview(devOnly).warnings[0].devOnly, true)
})
test("grace period: an advisory published less than 7 days ago warns but does not block release yet", () => {
  const x = input(); x.record.findings = []
  for (const scope of ["full", "production"]) x.audits[scope].advisories.fixture.created = "2026-10-18T00:00:00Z"
  const result = validateDependencyReview({ ...x, mode: "release" })
  assert.equal(result.releaseBlocked, false); assert.equal(result.warnings.find(item => item.scope === "production").graceEnds, "2026-10-25T00:00:00.000Z")
  for (const scope of ["full", "production"]) x.audits[scope].advisories.fixture.created = "2026-10-01T00:00:00Z"
  assert.throws(() => validateDependencyReview({ ...x, mode: "release" }), /Release blocked/)
})
test("unavailable external evidence is a CI warning and fails closed elsewhere", () => {
  const x = input(); x.facts = x.facts.filter(fact => fact.id !== "cisa-kev")
  const unavailable = [{ id: "cisa-kev", reason: "HTTP 503" }]
  assert.throws(() => validateDependencyReview(x), /Unreviewed publisher evidence|pin changed/)
  const result = validateDependencyReview({ ...x, unavailable })
  assert.match(result.warnings[0].reason, /unavailable after retries/)
  for (const mode of ["publish", "release", "report"]) assert.throws(() => validateDependencyReview({ ...x, unavailable, mode }), /fails closed/)
  const audit = input(); audit.audits.production = null
  assert.throws(() => validateDependencyReview(audit))
  assert.equal(validateDependencyReview({ ...audit, unavailable: [{ id: "audit:production", reason: "registry timeout" }] }).reviewedFindings, 1)
})
test("malformed evidence, altered publisher bytes and changed advisory ranges fail", () => {
  for (const mutate of [x => { x.record = null }, x => { x.record.schemaVersion = 2 }, x => { x.facts[0].facts.vulnerabilities = [] }, x => { x.facts = [] }, x => { x.facts[0].facts.vulnerabilities[0].range = "<2.0.0"; x.facts[0].sha256 = canonicalHash(x.facts[0].facts) }]) { const x = input(); mutate(x); assert.throws(() => validateDependencyReview(x)) }
})
test("fresh exact-source graph hashes are not duplicated as manual risk flags", () => {
  const x = input(); x.record.findings = []; x.audits = { full: clean(), production: clean() }
  x.graphHash = "b".repeat(64); x.configurationHash = "c".repeat(64)
  assert.equal(validateDependencyReview({ ...x, mode: "release" }).releaseBlocked, false)
  // Owning CLI separately compares these hashes to actual checked-out source.
  x.graphHash = "invalid"; assert.throws(() => validateDependencyReview(x))
})
test("moderate/low advisories need no record; new ones and version moves never require triage", () => {
  const x = input(); x.record.findings = []
  for (const scope of ["full", "production"]) { x.audits[scope].advisories.fixture.severity = "moderate"; x.audits[scope].metadata.vulnerabilities.high = 0; x.audits[scope].metadata.vulnerabilities.moderate = 1; x.audits[scope].advisories.fixture.patched_versions = ">=1.1.0" }
  const result = validateDependencyReview(x); assert.equal(result.findingBlockers.length, 0); assert.equal(result.tracked.length, 2)
  for (const scope of ["full", "production"]) x.audits[scope].advisories.fixture.findings[0].version = "1.0.1"
  assert.equal(validateDependencyReview(x).findingBlockers.length, 0)
  const dup = input(); dup.record.findings.push(structuredClone(dup.record.findings[0])); assert.throws(() => validateDependencyReview(dup))
})
test("malformed/truncated audits fail; stale records are reported, not blocking", () => {
  for (const value of [null, {}, { advisories: {}, metadata: audit().metadata }, { ...audit(), advisories: { fixture: { ...advisory, findings: [] } } }]) assert.throws(() => normalizeAudit(value))
  const x = input(); x.audits.full = clean(); assert.deepEqual(validateDependencyReview(x).staleDispositions, [JSON.stringify(["full", advisory.github_advisory_id, "fixture"])])
})
test("unknown decisions and missing owners or enrolled evidence fail", () => {
  for (const mutate of [x => { x.record.findings[0].state = "ignore" }, x => { x.record.findings[0].reviewOwner = "" }, x => { x.record.findings[0].sources = ["unreviewed"] }]) { const x = input(); mutate(x); assert.throws(() => validateDependencyReview(x)) }
})
test("lower-severity production findings stay visible without blocking, even with an overdue record", () => {
  const x = input(); for (const scope of ["full", "production"]) { x.audits[scope].advisories.fixture.severity = "low"; x.audits[scope].metadata.vulnerabilities.high = 0; x.audits[scope].metadata.vulnerabilities.low = 1 }
  const result = validateDependencyReview({ ...x, mode: "release" }); assert.equal(result.releaseBlocked, false); assert.equal(result.tracked.length, 2)
  x.record.findings[0].deadline = "2026-10-20T23:00:00Z"; assert.equal(validateDependencyReview({ ...x, mode: "release" }).releaseBlocked, false)
})
test("publisher floors are enforced without pinning the exact specifier or locked version", async () => {
  const { validatePublisherConstraints } = await import("./check-dependency-security.mjs")
  const entry = { package: "fixture", manifest: "apps/cms/package.json", minimumQualifiedVersion: "1.1.1", sources: ["primary"] }
  const record = { publisherFacts: [{ id: "primary" }], publisherConstraints: [entry] }, actual = [{ package: "fixture", manifest: entry.manifest, specifier: "1.2.0", lockedVersions: ["1.2.0"] }]
  validatePublisherConstraints(record, actual)
  // Renovate updates above the floor need no hand edit.
  for (const change of [x => { x[0].specifier = "1.3.0"; x[0].lockedVersions = ["1.3.0"] }, x => { x[0].lockedVersions = ["1.1.1", "2.0.0"] }, x => { x[0].specifier = "^1.2.0" }]) { const x = structuredClone(actual); change(x); validatePublisherConstraints(record, x) }
  for (const change of [x => { x[0].lockedVersions.push("1.0.0") }, x => { x[0].lockedVersions = ["1.1.0"] }, x => { x[0].lockedVersions = ["1.1.1-rc.1"] }, x => { x[0].lockedVersions = [] }, x => { x[0].specifier = undefined }, x => { x.pop() }]) {
    const x = structuredClone(actual); change(x); assert.throws(() => validatePublisherConstraints(record, x), /security floor|inventory differs/)
  }
  assert.throws(() => validatePublisherConstraints({ ...record, publisherConstraints: [{ ...entry, sources: ["unknown"] }] }, actual), /security floor/)
})
test("release CLI rejects cached audits and ambiguous source identities", async () => {
  const { checkDependencySecurity } = await import("./check-dependency-security.mjs")
  await assert.rejects(checkDependencySecurity(["--release", "--source-evidence", "cached.json"]), /fresh collection/)
  for (const mode of ["publish", "report"]) await assert.rejects(checkDependencySecurity(["--mode", mode, "--source-evidence", "cached.json"]), /fresh collection/)
  await assert.rejects(checkDependencySecurity(["--mode", "deploy"]), /Unknown dependency gate mode/)
  await assert.rejects(checkDependencySecurity(["--registry-tag", "stable"]), /release or report mode/)
  await assert.rejects(checkDependencySecurity(["--candidate", "not-a-source-sha"]), /full source SHA/)
})
