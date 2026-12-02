import test from "node:test"
import assert from "node:assert/strict"
import { blockingFor, evaluateReleaseRisk } from "./release-risk.mjs"
const now = Date.parse("2026-10-28T12:00:00Z"), day = 86400000
const binding = { scope: "image:worker", platform: "linux/amd64", fingerprint: "a".repeat(64), advisoryHash: "b".repeat(64) }
const item = (severity = "high") => ({ finding: { id: "CVE-fixture", scope: "image:worker", severity, knownExploited: false }, binding,
  review: { state: "under_investigation", reason: "Vendor version found; application path under review", reviewOwner: "security owner", issue: "https://example.test/issues/1", reviewedAt: "2026-10-28T00:00:00Z", deadline: "2026-11-27T00:00:00Z", sources: ["primary"] } })
const evaluate = (items, requirements = []) => evaluateReleaseRisk({ items, requirements, now })
const blocks = (items, mode, requirements = []) => blockingFor(evaluate(items, requirements), mode).length > 0
const modes = ["ci", "publish", "release"]
const unwaived = (severity, change = {}) => { const x = item(severity); delete x.review; Object.assign(x.finding, change); return x }

test("known-exploited findings block CI, publication and release at any severity, even with a waiver", () => {
  for (const severity of ["low", "moderate", "high"]) {
    const x = item(severity); x.finding.knownExploited = true
    for (const mode of modes) assert.equal(blocks([x], mode), true, severity + " " + mode)
    assert.equal(blocks([x], "report"), false)
  }
})
test("critical production/image findings block everywhere; without a fix a current waiver can cover them", () => {
  for (const scope of ["production", "image:cms"]) {
    for (const mode of modes) assert.equal(blocks([unwaived("critical", { scope, fixAvailable: true })], mode), true)
    for (const mode of modes) assert.equal(blocks([unwaived("critical", { scope })], mode), true)
    const waived = item("critical"); waived.finding.scope = scope
    for (const mode of modes) assert.equal(blocks([waived], mode), false)
    const fixedWaived = structuredClone(waived); fixedWaived.finding.fixAvailable = true
    assert.equal(blocks([fixedWaived], "ci"), true)
  }
})
test("other high findings, including ones with a fix, warn in CI and publication and block release", () => {
  for (const severity of ["high", "unknown"]) {
    for (const fixAvailable of [true, false]) {
      const x = unwaived(severity, { fixAvailable }), decision = evaluate([x])
      assert.equal(blocks([x], "ci"), false); assert.equal(blocks([x], "publish"), false); assert.equal(blocks([x], "release"), true)
      assert.equal(decision.warnings.length, 1); assert.match(decision.warnings[0].reason, fixAvailable ? /fix available/ : /without a fix/)
      assert.equal(decision.findingBlockers.length, 0); assert.equal(decision.releaseBlockers.length, 1)
    }
  }
})
test("a current waiver covers high findings with or without a fix; an expired or incomplete one blocks release again", () => {
  for (const fixAvailable of [true, false]) {
    const waived = item("high"); waived.finding.fixAvailable = fixAvailable
    assert.equal(blocks([waived], "release"), false); assert.equal(evaluate([waived]).tracked[0].note, "waiver")
    for (const change of [{ reviewOwner: "" }, { issue: "" }, { issue: "http://example.test/1" }, { deadline: "2026-10-28T11:00:00Z" }, { deadline: "2026-11-28T00:00:01Z" }]) {
      const x = { ...waived, review: { ...waived.review, ...change } }
      assert.equal(blocks([x], "release"), true, JSON.stringify(change)); assert.equal(blocks([x], "ci"), false)
    }
  }
  // The same waiver expires: at its deadline the finding blocks release again.
  assert.equal(blockingFor(evaluateReleaseRisk({ items: [item("high")], now: Date.parse("2026-11-27T00:00:00Z") }), "release").length, 1)
})
test("an advisory first published less than 7 days ago only warns at release time", () => {
  const recent = unwaived("high", { fixAvailable: true, publishedAt: new Date(now - 3 * day).toISOString() })
  const decision = evaluate([recent])
  assert.equal(blocks([recent], "release"), false); assert.equal(decision.warnings[0].graceEnds, new Date(now + 4 * day).toISOString())
  assert.equal(blocks([unwaived("high", { publishedAt: new Date(now - 8 * day).toISOString() })], "release"), true)
  assert.equal(blocks([unwaived("high", { publishedAt: "not a date" })], "release"), true)
  assert.equal(blocks([unwaived("high", { publishedAt: new Date(now + 30 * day).toISOString() })], "release"), true)
  // Grace never softens known-exploited or critical findings.
  assert.equal(blocks([unwaived("critical", { fixAvailable: true, publishedAt: recent.finding.publishedAt })], "ci"), true)
  assert.equal(blocks([unwaived("low", { knownExploited: true, publishedAt: recent.finding.publishedAt })], "ci"), true)
})
test("dev-only (full audit) findings are reported and never block", () => {
  for (const change of [{ knownExploited: true }, { severity: "critical", fixAvailable: true }, { fixAvailable: true }, { aliasesResolved: false }]) {
    const x = unwaived("high", { scope: "full", ...change }), decision = evaluate([x])
    for (const mode of [...modes, "report"]) assert.equal(blocks([x], mode), false, JSON.stringify(change) + " " + mode)
    assert.equal(decision.warnings.length, 1); assert.equal(decision.warnings[0].devOnly, true)
  }
})
test("unresolved alias coverage warns in CI and blocks release unless waived", () => {
  const x = unwaived("low", { aliasesResolved: false })
  assert.equal(blocks([x], "ci"), false); assert.equal(blocks([x], "release"), true); assert.match(evaluate([x]).warnings[0].reason, /alias/)
  assert.equal(blocks([{ ...item("low"), finding: { ...item("low").finding, aliasesResolved: false } }], "release"), false)
})
test("moderate/low findings never block and need no record", () => {
  for (const severity of ["moderate", "low", "info"]) {
    for (const x of [item(severity), { ...item(severity), review: undefined }, { ...item(severity), review: { ...item(severity).review, deadline: "2026-10-01T00:00:00Z" } }]) {
      const fix = structuredClone(x); fix.finding.fixAvailable = true
      for (const y of [x, fix]) { const r = evaluate([y]); assert.equal(r.releaseBlocked, false); assert.equal(r.tracked.length, 1) }
    }
  }
})
test("nonaffected and vendor-fixed conclusions require exact scoped evidence", () => {
  for (const state of ["not_affected", "fixed"]) {
    const x = item(); x.finding.fixAvailable = true; x.review.state = state; x.review.evidence = { binding, justification: "Vendor explicitly limits this issue to Windows", sources: ["primary"] }
    assert.equal(evaluate([x]).releaseBlocked, false)
    for (const field of ["scope", "platform", "fingerprint", "advisoryHash"]) {
      const changed = { ...x, binding: { ...binding, [field]: "changed" } }
      assert.equal(blocks([changed], "release"), true); assert.equal(blocks([changed], "ci"), false)
    }
    const unsupported = structuredClone(x); delete unsupported.review.evidence
    assert.equal(evaluate([unsupported]).releaseBlocked, true)
    const critical = structuredClone(unsupported); critical.finding.severity = "critical"
    assert.equal(blocks([critical], "ci"), true)
    const low = structuredClone(unsupported); low.finding.severity = "low"
    assert.equal(evaluate([low]).releaseBlocked, false)
  }
})
test("missing coverage and failed verification block publication and release, not CI", () => {
  assert.equal(evaluate([], [{ id: "binary-target-coverage", status: "unknown" }]).releaseBlocked, true)
  assert.equal(evaluate([], [{ id: "tenant-isolation", status: "failed" }]).releaseBlocked, true)
  assert.equal(evaluate([], [{ id: "exact-image", status: "passed" }]).releaseBlocked, false)
  assert.deepEqual(evaluate([], [{ id: "tenant-isolation", status: "failed" }]).findingBlockers, [])
  assert.equal(blocks([], "ci", [{ id: "tenant-isolation", status: "failed" }]), false)
  assert.equal(blocks([], "publish", [{ id: "tenant-isolation", status: "failed" }]), true)
  assert.equal(evaluate([{ ...item("high"), review: { ...item("high").review, state: "ignore" } }]).releaseBlocked, true)
  assert.throws(() => blockingFor(evaluate([]), "deploy"), /Unknown/)
})

test("reference metadata does not change security semantics; ranges and severity still do", async () => {
  const { securityFacts } = await import("./release-risk.mjs")
  const original = { fixedVersion: "1.2.3", severity: "high", references: ["https://old.test"], modifiedAt: "yesterday", vendorSeverity: { primary: "high" } }
  assert.deepEqual(securityFacts(original), securityFacts({ ...original, references: ["https://new.test"], modifiedAt: "today" }))
  assert.notDeepEqual(securityFacts(original), securityFacts({ ...original, fixedVersion: "1.2.4" }))
  assert.notDeepEqual(securityFacts(original), securityFacts({ ...original, severity: "critical" }))
})

test("known exploitation is derived from the authoritative feed rather than review flags", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const finding = { scope: "production", id: "GHSA-fixture", package: "fixture", version: "1.0.0", severity: "low", paths: ["fixture"] }
  const x = item("low"); const review = { ...x.review, sources: ["GHSA-fixture"] }
  const reviews = new Map([[JSON.stringify([finding.scope, finding.id, finding.package]), review]])
  const facts = [{ id: "cisa-kev", facts: { count: 1, dateReleased: "2026-10-28T00:00:00Z", vulnerabilities: [{ cveID: "CVE-2026-12345" }] } }, { id: "GHSA-fixture", facts: { id: "GHSA-fixture", aliases: ["CVE-2026-12345"] } }]
  const items = reviewedRiskItems([finding], reviews, { facts, binding })
  assert.equal(evaluate(items).releaseBlocked, true)
  assert.throws(() => reviewedRiskItems([finding], reviews, { facts: facts.slice(1), binding }), /known-exploited/)
})

test("reviewer source selection cannot evade KEV or missing alias coverage", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const f = { scope: "production", id: "GHSA-example", package: "fixture", version: "1.0.0", severity: "low", paths: ["fixture"] }
  const review = { ...item("low").review, sources: ["scanner-release"] }
  const map = new Map([[JSON.stringify([f.scope, f.id, f.package]), review]])
  const facts = [{ id: "cisa-kev", facts: { count: 1, dateReleased: "2026-10-28", vulnerabilities: [{ cveID: "CVE-2026-12345" }] } }, { id: "advisory", facts: { id: f.id, aliases: ["CVE-2026-12345"] } }, { id: "scanner-release", facts: { tag: "1.0.0" } }]
  assert.equal(blocks(reviewedRiskItems([f], map, { facts, binding }), "ci"), true)
  // Without the advisory, alias coverage is unresolved: a warning in CI, a release blocker without a waiver.
  const unresolved = reviewedRiskItems([f], new Map([[JSON.stringify([f.scope, f.id, f.package]), { ...review, issue: undefined }]]), { facts: facts.filter(x => x.id !== "advisory"), binding })
  assert.equal(blocks(unresolved, "ci"), false); assert.equal(blocks(unresolved, "release"), true)
})

test("malformed aliases cannot establish KEV non-membership", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const f = { scope: "production", id: "GHSA-example", package: "fixture", version: "1.0.0", severity: "low", aliases: [null], paths: ["fixture"] }
  const reviews = new Map([[JSON.stringify([f.scope, f.id, f.package]), { ...item("low").review, sources: ["primary"] }]])
  const facts = [{ id: "cisa-kev", facts: { count: 0, dateReleased: "2026-10-28", vulnerabilities: [] } }, { id: "primary", facts: { id: f.id, aliases: [] } }]
  assert.throws(() => reviewedRiskItems([f], reviews, { facts, binding }), /alias/i)
  f.aliases = []; facts[1].facts.aliases = [null]
  assert.throws(() => reviewedRiskItems([f], reviews, { facts, binding }), /alias/i)
})

test("known exploitation follows transitive advisory aliases", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const f = { scope: "production", id: "GO-2026-12345", package: "fixture", version: "1.0.0", severity: "low", paths: ["fixture"] }
  const reviews = new Map([[JSON.stringify([f.scope, f.id, f.package]), { ...item("low").review, sources: ["go"] }]])
  const facts = [
    { id: "cisa-kev", facts: { count: 1, dateReleased: "2026-10-28", vulnerabilities: [{ cveID: "CVE-2026-12345" }] } },
    { id: "github", facts: { id: "GHSA-example", aliases: [f.id, "CVE-2026-12345"] } },
    { id: "go", facts: { id: f.id, aliases: ["GHSA-example"] } },
  ]
  const items = reviewedRiskItems([f], reviews, { facts, binding })
  assert.equal(items[0].finding.aliasesResolved, true)
  assert.equal(items[0].finding.knownExploited, true)
  assert.equal(evaluate(items).releaseBlocked, true)
})

test("complete primary Go records distinguish optional aliases from missing advisory coverage", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const f = { scope: "production", id: "GO-2026-5932", package: "fixture", version: "1.0.0", severity: "low", paths: ["fixture"] }
  const reviews = new Map([[JSON.stringify([f.scope, f.id, f.package]), { ...item("low").review, issue: undefined, sources: ["go"] }]])
  const facts = [{ id: "cisa-kev", facts: { count: 0, dateReleased: "2026-10-28", vulnerabilities: [] } },
    { id: "go", url: "https://vuln.go.dev/ID/GO-2026-5932.json", facts: { id: f.id, schema_version: "1.3.1" } }]
  assert.equal(evaluate(reviewedRiskItems([f], reviews, { facts, binding })).releaseBlocked, false)
  delete facts[1].facts.schema_version
  assert.equal(evaluate(reviewedRiskItems([f], reviews, { facts, binding })).releaseBlocked, true)
})

test("CI may proceed without the KEV catalog only when allowed; findings are then marked unchecked", async () => {
  const { reviewedRiskItems } = await import("./release-risk.mjs")
  const f = { scope: "production", id: "CVE-2026-12345", package: "fixture", version: "1.0.0", severity: "low", paths: ["fixture"] }
  assert.throws(() => reviewedRiskItems([f], new Map(), { facts: [], binding }), /known-exploited/)
  const [x] = reviewedRiskItems([f], new Map(), { facts: [], binding, allowMissingCatalog: true })
  assert.equal(x.finding.knownExploited, false); assert.equal(x.finding.knownExploitedUnchecked, true)
  assert.throws(() => reviewedRiskItems([f], new Map(), { facts: [{ id: "cisa-kev", facts: { count: 1, vulnerabilities: [] } }], binding, allowMissingCatalog: true }), /malformed/)
})
