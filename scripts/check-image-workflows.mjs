import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

export { assertCanonicalImageWorkflow as assertVerificationWorkflow } from "./canonical-ci-workflow.mjs"
import { parseWorkflow } from "./canonical-ci-workflow.mjs"
import { assertCanonicalImageWorkflow } from "./canonical-ci-workflow.mjs"

// The publisher may reach the registry only after the exact-source checks, and only from a green
// main ci run (never from pull-request code).
export function assertPublicationRiskBoundary(source) {
  const workflow = parseWorkflow(source), job = workflow.jobs?.publish
  const commands = job?.steps?.map(step => step.run?.trim()) ?? []
  const risk = commands.indexOf("node scripts/publish-image.mjs verify")
  const login = commands.findIndex(command => command?.includes("docker login"))
  const promote = commands.indexOf("node scripts/publish-image.mjs push")
  const trigger = workflow.on?.workflow_run
  if (risk < 0 || login <= risk || promote <= login || [risk, login, promote].some(index => job.steps[index].if !== undefined) ||
      Object.keys(workflow.on ?? {}).some(event => !["workflow_run", "workflow_dispatch"].includes(event)) ||
      JSON.stringify(trigger?.workflows) !== JSON.stringify(["ci"]) || JSON.stringify(trigger?.branches) !== JSON.stringify(["main"]) ||
      !job.if?.includes("github.ref == 'refs/heads/main'") || !job.if.includes("github.event.workflow_run.conclusion == 'success'")) {
    throw new Error("Publication requires a green main ci run and complete exact-source checks before registry login and push")
  }
}

// :stable may move only after the dependency release gate passed on the same commit, using main's policy,
// and only to the image digests the gate scanned. Scheduled no-ops never reach the gate; a break-glass
// override exists only for manual runs; nothing is conditional on a registry probe or an ignored failure.
export function assertReleaseGate(source) {
  const workflow = parseWorkflow(source), steps = workflow.jobs?.release?.steps ?? []
  const fail = reason => { throw new Error("release.yml dependency release gate: " + reason) }
  const index = predicate => steps.findIndex(predicate)
  const checkout = steps[index(step => step.uses?.startsWith("actions/checkout@"))]
  const selectAt = index(step => step.id === "select"), gateAt = index(step => step.id === "gate"), releaseAt = index(step => step.name === "Release")
  const select = steps[selectAt], gate = steps[gateAt], release = steps[releaseAt]
  if (checkout?.with?.ref !== "main") fail("policy and scripts must come from main, also for tag pushes")
  if (!select || !gate || !release || !(selectAt < gateAt && gateAt < releaseAt)) fail("select, gate and Release steps must run in that order")
  if (!/git merge-base --is-ancestor "\$commit" origin\/main \|\| \{[^\n]*exit 1; \}/.test(select.run ?? "")) fail("the released commit must be on main")
  if (/ghcr\.io\/v2|\brun=0\b/.test(select.run ?? "")) fail("a registry probe must not decide whether the gate runs")
  if (!/not_green=[\s\S]*\.name != \\"stable-report\\"/.test(select.run ?? "")) fail("the weekly report must not hold back releases")
  if (gate.if !== "steps.select.outputs.release == '1'" || !/node scripts\/check-dependency-security\.mjs --mode release --candidate "\$COMMIT" --registry-tag /.test(gate.run ?? "")) fail("the gate must run for every release decision")
  if (gate.env?.OVERRIDE_REASON !== "${{ github.event_name == 'workflow_dispatch' && inputs.override_reason || '' }}" ||
      !/elif \[\[ \$GITHUB_EVENT_NAME == workflow_dispatch && -n \$\{OVERRIDE_REASON/.test(gate.run ?? "")) fail("the override is for manual runs only, passed through env")
  if (!/elif \(\(AUTO\)\); then[\s\S]*else\s+exit "\$status"/.test(gate.run ?? "")) fail("manual and tag runs must fail when the gate blocks")
  if (!String(release.if ?? "").includes("steps.gate.outputs.passed == '1'") || release.env?.GATE_RAN !== "${{ steps.gate.outputs.passed }}" ||
      release.env?.GATE_COMMIT !== "${{ steps.gate.outputs.commit }}" || release.env?.GATE_DIGESTS !== "${{ steps.gate.outputs.digests }}") fail("Release must consume the gate's verdict, commit and digests")
  const run = release.run ?? "", retag = run.indexOf("manifests/stable")
  const check = run.indexOf('[[ $GATE_RAN == 1 && $GATE_COMMIT == "$commit" ]] || {'), digests = run.search(/if ! diff <\(sort "\$GATE_DIGESTS"\) <\(sort released\) >\/dev\/null; then\n[^\n]*exit 1\n/)
  if (check < 0 || digests < 0 || retag < 0 || check > retag || digests > retag) fail("Release must verify the gate's commit and digests before retagging")
  for (const step of [select, gate, release]) if (/\$\{\{/.test(step.run ?? "")) fail("inputs reach scripts through env only")
  if (JSON.stringify(workflow).includes("continue-on-error")) fail("failures cannot be ignored")
}

export function checkImageWorkflows() {
  const directory = new URL("../.github/workflows/", import.meta.url)
  if (readdirSync(directory).some(file => /^build-.*-image\.ya?ml$/.test(file))) throw new Error("Duplicate main image producers are forbidden")
  assertCanonicalImageWorkflow(readFileSync(new URL("ci.yml", directory), "utf8"))
  assertPublicationRiskBoundary(readFileSync(new URL("publish-images.yml", directory), "utf8"))
  assertReleaseGate(readFileSync(new URL("release.yml", directory), "utf8"))
  console.log("Canonical CI owns PR image proof and trusted main archives; publish-images pushes only verified main archives")
}
if (process.argv[1] === fileURLToPath(import.meta.url)) checkImageWorkflows()
