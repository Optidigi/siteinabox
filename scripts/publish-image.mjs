import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { expectedHostedJobs } from "./check-required-ci.mjs"
import { checkDependencySecurity } from "./check-dependency-security.mjs"
import { imageApplications, assertImageVerificationEvidence } from "./image-evidence.mjs"
import { readImageArchiveIdentity, assertLoadedImageIdentity } from "./image-archive-identity.mjs"
import { sha256File } from "./image-artifact.mjs"

// Publishes every image of one green main CI run as ghcr.io/<owner>/siteinabox-<image>:sha-<commit>
// and :main, from the archives CI verified (never rebuilt). Staging follows :main; release.yml later
// re-tags the same sha-<commit> manifests as :stable for production.
//   node scripts/publish-image.mjs verify   exact-source CI, archive bytes and dependency release gate
//   node scripts/publish-image.mjs push     re-check each archive, load it and push both tags
const directory = "artifacts/candidate"

export function publicationRequest(env = process.env) {
  return { event: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF, verificationRunId: env.VERIFICATION_RUN_ID }
}

export function assertPublicationRequest({ event, ref, sha, verificationRunId }) {
  if (!["workflow_run", "workflow_dispatch"].includes(event) || ref !== "refs/heads/main" ||
      !/^[a-f0-9]{40}$/.test(sha ?? "") || !/^[1-9][0-9]*$/.test(verificationRunId ?? "")) {
    throw new Error("Publication requires a main workflow run, a full source SHA and a verification run ID")
  }
}

export function assertVerifiedSource(request, verification, jobs, expectedJobs) {
  if (verification?.head_sha !== request.sha || verification.head_branch !== "main" ||
      !["push", "workflow_dispatch"].includes(verification.event) || verification.status !== "completed" ||
      verification.conclusion !== "success" || verification.path !== ".github/workflows/ci.yml" ||
      String(verification.id) !== request.verificationRunId ||
      !expectedJobs.length || jobs.length !== expectedJobs.length ||
      !expectedJobs.every((name) => jobs.some((job) => job.name === name && job.status === "completed" && job.conclusion === "success"))) {
    throw new Error("Publication requires a successful exact-source main ci.yml run with every canonical job green; missing/skipped/cancelled work is not green")
  }
}

export function assertImageArtifact(request, verification, image, evidence, archiveSha256) {
  assertImageVerificationEvidence({ sha: request.sha, runId: request.verificationRunId,
    attempt: String(verification.run_attempt), image }, evidence)
  if (evidence.archiveSha256 !== archiveSha256 || evidence.publishable !== true) {
    throw new Error("Image archive does not match the verified bytes or publication build inputs: " + image)
  }
}

function github() {
  const repository = process.env.GITHUB_REPOSITORY
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? "")) throw new Error("Publication requires a valid repository identity")
  const api = (path, paginate = false) => JSON.parse(execFileSync("gh", ["api", ...(paginate ? ["--paginate", "--slurp"] : []),
    "repos/" + repository + path], { encoding: "utf8", timeout: 30000 }))
  return { repository, api }
}

async function verifiedRequest({ api }) {
  const partial = publicationRequest()
  if (!/^[1-9][0-9]*$/.test(partial.verificationRunId ?? "")) throw new Error("VERIFICATION_RUN_ID is required")
  const verification = api("/actions/runs/" + partial.verificationRunId)
  const request = { ...partial, sha: verification.head_sha }
  assertPublicationRequest(request)
  // The trusted workflow runs from main; the candidate must be part of it.
  execFileSync("git", ["merge-base", "--is-ancestor", request.sha, "HEAD"])
  const jobs = api("/actions/runs/" + verification.id + "/jobs?per_page=100", true).flatMap((page) => page.jobs)
  const matrix = JSON.parse(await readFile(new URL("../docs/verification-matrix.json", import.meta.url), "utf8"))
  assertVerifiedSource(request, verification, jobs, expectedHostedJobs(matrix))
  return { request, verification }
}

async function verifiedArchive(request, verification, image) {
  const evidence = JSON.parse(await readFile(directory + "/image-" + image + ".json", "utf8"))
  assertImageArtifact(request, verification, image, evidence, await sha256File(directory + "/image-" + image + ".tar"))
  return evidence
}

export async function verifyPublication() {
  const client = github()
  const { request, verification } = await verifiedRequest(client)
  await mkdir(directory, { recursive: true })
  for (const image of imageApplications) {
    execFileSync("gh", ["run", "download", request.verificationRunId, "--repo", client.repository, "--name", "image-" + image, "--dir", directory], { timeout: 600000, stdio: "inherit" })
    await verifiedArchive(request, verification, image)
  }
  // Publish mode rescans the exact archives and blocks on known-exploited or critical production/image findings,
  // failed verification or incomplete coverage, and unavailable external evidence. Other high findings only block
  // the :stable release (release.yml).
  await checkDependencySecurity(["--mode", "publish", "--candidate", request.sha, "--images", directory, "--archive-dir", directory])
  console.log("Exact-source CI, every image archive and the dependency release gate verified for " + request.sha)
}

export async function pushImages() {
  const client = github()
  const { request, verification } = await verifiedRequest(client)
  const readiness = JSON.parse(await readFile("artifacts/dependency-readiness.json", "utf8"))
  if (readiness.sourceSHA !== request.sha || readiness.mode !== "publish" || readiness.publicationCleared !== true) throw new Error("Dependency publication gate did not clear this candidate")
  const docker = (args) => execFileSync("docker", args, { encoding: "utf8" })
  const owner = client.repository.split("/")[0].toLowerCase()
  const summary = []
  for (const image of imageApplications) {
    const evidence = await verifiedArchive(request, verification, image)
    const archive = directory + "/image-" + image + ".tar"
    const identity = readImageArchiveIdentity({ archive, tag: evidence.tag, sourceSHA: request.sha })
    if (!isDeepStrictEqual(identity, evidence.archiveIdentity)) throw new Error("Publication archive identity differs from verified bytes: " + image)
    docker(["load", "--input", archive])
    const loaded = JSON.parse(docker(["image", "inspect", evidence.tag]))[0]
    assertLoadedImageIdentity(identity, loaded)
    const repository = "ghcr.io/" + owner + "/siteinabox-" + image
    for (const tag of ["sha-" + request.sha, "main"]) {
      docker(["tag", evidence.tag, repository + ":" + tag])
      execFileSync("docker", ["push", "--quiet", repository + ":" + tag], { stdio: "inherit" })
    }
    const digests = JSON.parse(docker(["image", "inspect", "--format", "{{json .RepoDigests}}", repository + ":sha-" + request.sha]))
    const digest = digests.find((value) => value.startsWith(repository + "@sha256:"))
    if (!digest || !/^sha256:[a-f0-9]{64}$/.test(digest.split("@")[1])) throw new Error("Published immutable digest was not recorded: " + image)
    await writeFile("artifacts/published-" + image + ".json", JSON.stringify({ ...evidence, dependencyReadiness: readiness,
      publishedImageId: loaded.Id, published: true, registryDigest: digest, tags: ["sha-" + request.sha, "main"],
      publicationRunId: process.env.GITHUB_RUN_ID }, null, 2) + "\n")
    docker(["image", "rm", evidence.tag, repository + ":sha-" + request.sha, repository + ":main"])
    summary.push("- " + image + ": " + digest)
  }
  const text = "Published " + request.sha + " as :sha-" + request.sha + " and :main\n" + summary.join("\n") + "\n"
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" })
  console.log(text)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2]
  if (mode === "verify") await verifyPublication()
  else if (mode === "push") await pushImages()
  else throw new Error("Usage: node scripts/publish-image.mjs verify|push")
}
