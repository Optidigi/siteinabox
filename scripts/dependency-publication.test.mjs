import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { assertPublicationRiskBoundary } from "./check-image-workflows.mjs"

test("publication validates exact-source CI and the dependency release gate before registry access", () => {
  const source = readFileSync(new URL("../.github/workflows/publish-images.yml", import.meta.url), "utf8")
  assertPublicationRiskBoundary(source)
  assert.throws(() => assertPublicationRiskBoundary(source.replace("run: node scripts/publish-image.mjs verify", "run: echo skipped-risk")))
  assert.throws(() => assertPublicationRiskBoundary(source.replace("run: node scripts/publish-image.mjs verify", "if: false\n        run: node scripts/publish-image.mjs verify")))
  assert.throws(() => assertPublicationRiskBoundary(source.replace("workflows: [ci]", "workflows: [other]")))
  assert.throws(() => assertPublicationRiskBoundary(source.replace("branches: [main]", "branches: ['**']")))
  assert.throws(() => assertPublicationRiskBoundary(source.replace("github.event.workflow_run.conclusion == 'success' && ", "")))
  assert.throws(() => assertPublicationRiskBoundary(source.replace("on:\n", "on:\n  pull_request_target:\n")))
})
