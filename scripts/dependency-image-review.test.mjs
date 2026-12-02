import test from "node:test"
import assert from "node:assert/strict"
import { dependencyImageApplications, imageReviewFindings, nativeReviewFingerprint, validateImageReview } from "./dependency-image-review.mjs"
import { reviewedRiskItems } from "./release-risk.mjs"
const now = Date.parse("2026-10-21T00:00:00Z")
function fixture() {
  const facts = [{ id: "primary", facts: { id: "CVE-fixture", aliases: [], affected: [{ range: "<1.1.0" }] } }, { id: "cisa-kev", facts: { count: 0, dateReleased: "2026-10-20T00:00:00Z", vulnerabilities: [] } }]
  const images = dependencyImageApplications.map(application => ({ application, scanner: { version: "0.76.1" }, osEndOfLife: false,
    runtimePlatform: { architecture: "amd64", os: "alpine", version: "3.24.3" }, nativeInventory: { files: [], ...(application === "exchange-worker" ? { workerRuntime: { inventory: { files: [] } } } : {}) },
    analysisGaps: null, inventory: { findings: [], unversionedPackages: [] } }))
  images[0].inventory.findings.push({ id: "CVE-fixture", package: "fixture", version: "1.0.0", severity: "high", paths: ["app/fixture"], fixedVersion: "1.1.0", source: "https://example.test/advisory", modifiedAt: "yesterday", references: ["https://old.test"] })
  const record = { schemaVersion: 4, policy: "production-risk-v3", findings: imageReviewFindings(images).map(row => ({ ...row, state: "under_investigation", reason: "Package present; applicability under review", reviewOwner: "security owner", reviewedAt: "2026-10-20T00:00:00Z", deadline: "2026-10-27T00:00:00Z", issue: "https://example.test/issues/1", sources: ["primary"] })) }
  const evaluate = (mode = "ci", unavailable) => validateImageReview(record, images, mode, facts, now, unavailable)
  return { images, record, facts, evaluate }
}
test("a high image finding with a fix warns in CI and publication and blocks release unless waived", () => {
  const x = fixture(); x.record.findings = []
  assert.equal(x.evaluate().warnings.length, 1); assert.match(x.evaluate().warnings[0].reason, /fix available/)
  assert.equal(x.evaluate("publish").releaseBlocked, true); assert.throws(() => x.evaluate("release"), /Release blocked/)
  assert.equal(fixture().evaluate("release").releaseBlocked, false)
})
test("a critical image finding blocks CI and publication", () => {
  const x = fixture(); x.record.findings = []; x.images[0].inventory.findings[0].severity = "critical"
  assert.throws(() => x.evaluate(), /CI blocked.*Critical/); assert.throws(() => x.evaluate("publish"), /Publication blocked/)
  assert.equal(x.evaluate("report").findingBlockers.length, 1)
})
test("a high finding without a fix passes with a current waiver and blocks release without one", () => {
  const x = fixture(); x.images[0].inventory.findings[0].fixedVersion = null
  assert.equal(x.evaluate("release").releaseBlocked, false)
  x.record.findings = []; assert.equal(x.evaluate().findingBlockers.length, 0); assert.throws(() => x.evaluate("release"), /waive/)
})
test("the earliest scanner publication date drives the release grace period", () => {
  const x = fixture(); x.record.findings = []
  x.images[0].inventory.findings[0].publishedAt = "2026-10-18T00:00:00Z"
  assert.equal(imageReviewFindings(x.images)[0].publishedAt, "2026-10-18T00:00:00Z")
  assert.equal(x.evaluate("release").releaseBlocked, false)
  x.images[0].inventory.findings[0].publishedAt = "2026-10-01T00:00:00Z"
  assert.throws(() => x.evaluate("release"), /Release blocked/)
})
test("registry scans without native inventory are reviewed with their digest binding", () => {
  const x = fixture(); x.record.findings = []
  for (const image of x.images) { image.nativeInventory = null; image.registryDigest = "ghcr.io/example/" + image.application + "@sha256:" + "d".repeat(64) }
  assert.equal(x.evaluate("report").warnings.length, 1)
  assert.throws(() => x.evaluate("release"), /Release blocked/)
  x.images[0].analysisGaps = { missingTargets: [], missingTypes: ["gobinary"] }
  assert.throws(() => x.evaluate("publish"), /NATIVE_ANALYSIS_INCOMPLETE/)
})
test("unavailable external evidence only passes in CI", () => {
  const x = fixture(); x.facts.splice(x.facts.findIndex(fact => fact.id === "cisa-kev"), 1)
  assert.throws(() => x.evaluate(), /known-exploited/)
  assert.equal(x.evaluate("ci", new Set(["cisa-kev"])).findingBlockers.length, 0)
  assert.throws(() => x.evaluate("release", new Set(["cisa-kev"])), /fails closed/)
})
test("moderate/low image findings and package rebuilds never need triage", () => {
  const x = fixture(); x.record.findings = []
  Object.assign(x.images[0].inventory.findings[0], { severity: "medium", version: "1.0.1", paths: ["app/fixture", "new/path"] })
  const result = x.evaluate("release"); assert.equal(result.releaseBlocked, false); assert.equal(result.tracked.length, 1)
  x.images.pop(); assert.throws(() => x.evaluate())
})
test("informational reference changes retain raw audit data without invalidating identical risk semantics", () => {
  const x = fixture(); const before = imageReviewFindings(x.images)
  Object.assign(x.images[0].inventory.findings[0], { references: ["https://new.test"], modifiedAt: "today" })
  assert.deepEqual(imageReviewFindings(x.images), before); x.record.findings = []; assert.throws(() => x.evaluate("release"), /fix available/)
})
test("complete zero-finding bundles qualify without a permanent manual block", () => {
  const x = fixture(); x.images[0].inventory.findings = []; x.record.findings = []
  assert.equal(x.evaluate("release").releaseBlocked, false)
})
test("missing required coverage blocks even when findings have nonaffected evidence", () => {
  const x = fixture(); x.images[0].inventory.findings = []; x.record.findings = []
  x.images[1].analysisGaps = { missingTargets: ["app/esbuild"], missingTypes: [] }
  x.images[1].nativeInventory.files.push({ path: "app/esbuild", sha256: "a".repeat(64) })
  x.record.findings = imageReviewFindings(x.images).map(row => ({ ...row, state: "under_investigation", reason: "Unknown target coverage", reviewOwner: "security owner", sources: ["primary"], reviewedAt: "2026-10-20T00:00:00Z", deadline: "2026-10-27T00:00:00Z" }))
  assert.equal(x.evaluate().releaseBlocked, true); assert.equal(x.evaluate().findingBlockers.length, 0); assert.throws(() => x.evaluate("publish")); assert.throws(() => x.evaluate("release"))
})
test("nonaffected evidence invalidates on changed platform, advisory or exact component bytes", () => {
  for (const change of [x => { x.images[0].runtimePlatform.architecture = "arm64" }, x => { x.facts[0].facts.affected = [{ range: "<2.0.0" }] }, x => { x.images[0].nativeInventory.bundledScripts = [{ path: "app/dist-runtime/helper.mjs", sha256: "c".repeat(64) }] }]) {
    const x = fixture(); const row = x.record.findings[0]
    const reviews = new Map([[JSON.stringify([row.scope, row.id, row.package]), row]])
    const binding = reviewedRiskItems(imageReviewFindings(x.images), reviews, { facts: x.facts, binding: finding => ({ scope: finding.scope, platform: "linux/amd64", fingerprint: nativeReviewFingerprint(x.images[0]) }) })[0].binding
    row.state = "not_affected"
    row.evidence = { binding, justification: "Primary vendor confirms target is unaffected", sources: ["primary"] }
    assert.equal(x.evaluate("release").releaseBlocked, false)
    change(x); assert.throws(() => x.evaluate("release"), /Release blocked/); assert.equal(x.evaluate().findingBlockers.length, 0)
  }
})
test("worker duplicate/alternate files and mapping gaps remain explicit", () => {
  const x = fixture(); const worker = x.images.find(i => i.application === "exchange-worker")
  worker.nativeInventory.workerRuntime.inventory.files.push({ path: "/alternate/example.dll", sha256: "a".repeat(64), metadataGap: "Mapping required" })
  assert(imageReviewFindings(x.images).some(row => row.id === "WORKER_NATIVE_MAPPING_INCOMPLETE"))
})
