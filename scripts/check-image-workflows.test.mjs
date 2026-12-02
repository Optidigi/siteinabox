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
  assert.equal(workflow.permissions?.issues, undefined); assert.equal(workflow.jobs["stable-report"].permissions?.issues, "write")
  assert.notEqual(workflow.jobs["stable-report"].permissions?.packages, "write")
  assert.ok(steps.some(step => /gh issue (create|edit)/.test(step.run ?? "") && /gh issue close/.test(step.run ?? "")))
})

test("release.yml runs the dependency release gate before moving :stable", () => {
  const source = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8")
  assertReleaseGate(source)
  const mutations = {
    "gate mode": s => s.replace("--mode release --candidate", "--mode report --candidate"),
    "gate skipped": s => s.replace("        id: gate\n        if: steps.select.outputs.release == '1'", "        id: gate\n        if: false"),
    "Release renamed": s => s.replace("      - name: Release\n", "      - name: Released elsewhere\n"),
    "ignored failure": s => s.replace("    timeout-minutes: 30\n", "    timeout-minutes: 30\n    continue-on-error: true\n"),
    // Blocker: a registry blip must not skip the gate while Release still runs.
    "registry probe": s => s.replace("if eligible; then release=1; fi", "if eligible; then release=1; fi\n          curl -fsS https://ghcr.io/v2/x/manifests/y || run=0"),
    "Release not tied to gate": s => s.replace("if: steps.select.outputs.release == '1' && steps.gate.outputs.passed == '1'", "if: steps.select.outputs.release == '1'"),
    "gate commit unchecked": s => s.replace('[[ $GATE_RAN == 1 && $GATE_COMMIT == "$commit" ]] || {', "true || {"),
    // Digests: Release must retag what the gate scanned.
    "digests unchecked": s => s.replace('if ! diff <(sort "$GATE_DIGESTS") <(sort released)', "if false"),
    // Scheduled runs: eligibility first, never red when they would not release.
    "manual failure swallowed": s => s.replace('else\n            exit "$status"', "else\n            true"),
    "weekly report blocks": s => s.replace(' and .name != \\"stable-report\\"', ""),
    // Tag pushes use main's policy and must be on main.
    "tag checkout": s => s.replace("          ref: main\n", ""),
    "off-main commit": s => s.replace('git merge-base --is-ancestor "$commit" origin/main || {', 'true || {'),
    // Break-glass is manual-only and passed through env.
    "override on schedule": s => s.replace("${{ github.event_name == 'workflow_dispatch' && inputs.override_reason || '' }}", "${{ inputs.override_reason }}"),
    "override inline": s => s.replace('elif [[ $GITHUB_EVENT_NAME == workflow_dispatch && -n ${OVERRIDE_REASON//[[:space:]]/} ]]', 'elif [[ -n "${{ inputs.override_reason }}" ]]'),
  }
  for (const [name, mutate] of Object.entries(mutations)) {
    const changed = mutate(source)
    assert.notEqual(changed, source, name + " mutation must apply")
    assert.throws(() => assertReleaseGate(changed), undefined, name)
  }
})
