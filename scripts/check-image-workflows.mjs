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

export function checkImageWorkflows() {
  const directory = new URL("../.github/workflows/", import.meta.url)
  if (readdirSync(directory).some(file => /^build-.*-image\.ya?ml$/.test(file))) throw new Error("Duplicate main image producers are forbidden")
  assertCanonicalImageWorkflow(readFileSync(new URL("ci.yml", directory), "utf8"))
  assertPublicationRiskBoundary(readFileSync(new URL("publish-images.yml", directory), "utf8"))
  console.log("Canonical CI owns PR image proof and trusted main archives; publish-images pushes only verified main archives")
}
if (process.argv[1] === fileURLToPath(import.meta.url)) checkImageWorkflows()
