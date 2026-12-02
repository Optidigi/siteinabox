import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { parseWorkflow } from "./canonical-ci-workflow.mjs"
import { assertReleaseGate, assertVerificationWorkflow } from "./check-image-workflows.mjs"

test("automatic image verification cannot log in, publish, or export a registry cache", () => {
  const source = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")
  assertVerificationWorkflow(source, "cms")
  for (const unsafe of ["packages: write", "uses: docker/login-action@abc", "push: true",
    "run: docker push example", "cache-to: type=registry,ref=example", "run: node scripts/publish-image.mjs"]) {
    assert.throws(() => assertVerificationWorkflow(source + "\n" + unsafe, "cms"))
  }
  assert.throws(() => assertVerificationWorkflow(source.replace("if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'", "if: true"), "cms"))
})

test("archive workflows reject untrusted PR-target triggers", () => {
  const source = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")
  assert.throws(() => assertVerificationWorkflow(source.replace("  push:", "  pull_request_target:\n  push:"), "cms"))
})

test("the owned tunnel archive cannot be omitted or exported from a pull request", () => {
  const source = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")
  assert.throws(() => assertVerificationWorkflow(source.replace("name: image-cloudflared", "name: unrelated")))
  assert.throws(() => assertVerificationWorkflow(source.replace(/(name: Retain trusted main owned cloudflared archive\n\s+if:) [^\n]+/, "$1 true")))
})

test("the weekly dependency report scans the published :stable images instead of rebuilding", () => {
  const source = readFileSync(new URL("../.github/workflows/dependency-security.yml", import.meta.url), "utf8")
  const workflow = parseWorkflow(source)
  const steps = Object.values(workflow.jobs).flatMap(job => job.steps ?? [])
  assert.ok(steps.some(step => /--mode report --candidate "\$COMMIT" --registry-tag stable$/.test(step.run ?? "")))
  assert.ok(!/image:verify|verify-exchange-worker|docker build|buildx/.test(source), "the weekly report must not rebuild images")
  assert.equal(workflow.permissions?.issues, "write"); assert.notEqual(workflow.permissions?.packages, "write")
  assert.ok(steps.some(step => /gh issue (create|edit)/.test(step.run ?? "") && /gh issue close/.test(step.run ?? "")))
})

test("release.yml runs the dependency release gate before moving :stable", () => {
  const source = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8")
  assertReleaseGate(source)
  assert.throws(() => assertReleaseGate(source.replace("--mode release", "--mode report")))
  assert.throws(() => assertReleaseGate(source.replace("if: steps.gate-commit.outputs.run == '1'\n        timeout-minutes: 20", "if: false\n        timeout-minutes: 20")))
  assert.throws(() => assertReleaseGate(source.replace("      - name: Release\n", "      - name: Released elsewhere\n")))
  assert.throws(() => assertReleaseGate(source.replace("    timeout-minutes: 30\n", "    timeout-minutes: 30\n    continue-on-error: true\n")))
})
