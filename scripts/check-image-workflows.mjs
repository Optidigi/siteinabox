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

// :stable may move only after the dependency release gate ran on the same commit, unconditionally except for
// the scheduled no-op case, and without ignored failures.
export function assertReleaseGate(source) {
  const workflow = parseWorkflow(source), steps = workflow.jobs?.release?.steps ?? []
  const gate = steps.findIndex(step => /^node scripts\/check-dependency-security\.mjs --mode release --candidate "\$COMMIT" --registry-tag /.test(step.run ?? ""))
  const release = steps.findIndex(step => step.name === "Release")
  const select = steps.find(step => step.id === "gate-commit")
  if (gate < 0 || release <= gate || steps[gate].if !== "steps.gate-commit.outputs.run == '1'" || !select ||
      !/schedule\)[^\n]*\n[\s\S]*run=0/.test(select.run ?? "") || JSON.stringify(workflow).includes("continue-on-error")) {
    throw new Error("release.yml must run the dependency release gate on the released commit before moving :stable")
  }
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
