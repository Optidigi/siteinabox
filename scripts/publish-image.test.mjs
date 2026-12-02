import assert from "node:assert/strict"
import { test } from "node:test"
import { assertPublicationRequest, assertVerifiedSource, assertImageArtifact } from "./publish-image.mjs"

const sha = "a".repeat(40)
const request = { event: "workflow_run", ref: "refs/heads/main", sha, verificationRunId: "42" }

test("publication accepts only main workflow runs with an exact source and run", () => {
  assert.doesNotThrow(() => assertPublicationRequest(request))
  assert.doesNotThrow(() => assertPublicationRequest({ ...request, event: "workflow_dispatch" }))
  for (const change of [
    { event: "push" }, { event: "pull_request" }, { event: "pull_request_target" }, { ref: "refs/heads/feature" },
    { sha: "main" }, { sha: undefined }, { verificationRunId: "42; echo unsafe" },
  ]) assert.throws(() => assertPublicationRequest({ ...request, ...change }))
})

const verification = { id: 42, run_attempt: 1, head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success", path: ".github/workflows/ci.yml" }
const jobs = [{ name: "package-quality", status: "completed", conclusion: "success" }]

test("publication binds the smoke evidence and image archive to the selected source and run attempt", () => {
  const evidence = { application: "cms", sourceSHA: sha, tag: "siab-verify-deadbeef-" + sha + ":cms",
    verificationRunId: "42", verificationRunAttempt: "1", imageId: "sha256:" + "b".repeat(64),
    archiveSha256: "c".repeat(64), archiveIdentity: { configDigest: "sha256:" + "b".repeat(64), manifestDigest: null, tag: "siab-verify-deadbeef-" + sha + ":cms", sourceSHA: sha, os: "linux", architecture: "amd64", rootfsDiffIds: ["sha256:" + "d".repeat(64)] }, nodeVersion: "24.22.0", buildNodeLts: "Krypton", nodeLts: "Krypton", packagedSmoke: "passed", publishable: true, published: false }
  assertImageArtifact(request, verification, "cms", evidence, "c".repeat(64))
  for (const change of [{ sourceSHA: "b".repeat(40) }, { verificationRunId: "43" }, { verificationRunAttempt: "2" },
    { application: "site" }, { packagedSmoke: "failed" }, { publishable: false }, { published: true },
    { tag: "ghcr.io/unrelated:latest" }, { imageId: "unbound" }]) {
    assert.throws(() => assertImageArtifact(request, verification, "cms", { ...evidence, ...change }, "c".repeat(64)))
  }
  assert.throws(() => assertImageArtifact(request, verification, "site", evidence, "c".repeat(64)))
  assert.throws(() => assertImageArtifact(request, verification, "cms", evidence, "d".repeat(64)))
})

test("publication requires the selected main ci run and every exact-source canonical CI job", () => {
  assertVerifiedSource(request, verification, jobs, ["package-quality"])
  assertVerifiedSource(request, { ...verification, event: "workflow_dispatch" }, jobs, ["package-quality"])
  for (const change of [{ id: 43 }, { head_sha: "b".repeat(40) }, { head_branch: "feature" }, { event: "pull_request" },
    { conclusion: "failure" }, { status: "in_progress" }, { path: ".github/workflows/other.yml" }]) {
    assert.throws(() => assertVerifiedSource(request, { ...verification, ...change }, jobs, ["package-quality"]))
  }
  assert.throws(() => assertVerifiedSource(request, verification, [], ["package-quality"]))
  assert.throws(() => assertVerifiedSource(request, verification, jobs, []))
  for (const conclusion of ["skipped", "cancelled", "failure", null]) {
    assert.throws(() => assertVerifiedSource(request, verification, [{ ...jobs[0], conclusion }], ["package-quality"]))
  }
})
