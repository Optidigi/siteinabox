import { appendFile, readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises"
import { resolve, dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import { collectSourceEvidence, dependencyIdentities, toleratesUnavailable } from "./collect-dependency-evidence.mjs"
import { dependencyModes } from "./release-risk.mjs"
import { scanRegistryImages } from "./registry-dependency-scan.mjs"
import { validateDependencyReview, validatePublisherConstraints } from "./dependency-security-policy.mjs"
import { sha256Bytes, sha256File } from "./image-artifact.mjs"
import { rescanDependencyImages } from "./rescan-dependency-images.mjs"
import { loadDependencyImages, validateImageReview } from "./dependency-image-review.mjs"
export { normalizeAudit, validateDependencyReview, validatePublisherConstraints } from "./dependency-security-policy.mjs"

export async function checkDependencySecurity(args = process.argv.slice(2)) {
  const root = fileURLToPath(new URL("..", import.meta.url))
  // Modes: ci (PRs and main; default), publish (:main), release (:stable) and report (weekly; never fails on findings).
  const options = { mode: "ci" }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === "--release") options.mode = "release"
    else if (["--mode", "--source-evidence", "--images", "--candidate", "--archive-dir", "--registry-tag"].includes(arg) && args[index + 1] && !args[index + 1].startsWith("--")) options[arg.slice(2)] = ["--candidate", "--mode", "--registry-tag"].includes(arg) ? args[++index] : resolve(args[++index])
    else throw new Error("Unknown or incomplete dependency gate argument: " + arg)
  }
  const mode = options.mode
  if (!dependencyModes.includes(mode)) throw new Error("Unknown dependency gate mode: " + mode)
  const strict = mode === "publish" || mode === "release"
  if (mode !== "ci" && options["source-evidence"]) throw new Error("Publication, release and report checks require fresh collection, not supplied audit evidence")
  if (options["registry-tag"] && (!["release", "report"].includes(mode) || options.images)) throw new Error("Registry scans are only for release or report mode and replace --images")
  const policySHA = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
  const candidateSHA = options.candidate ?? policySHA
  if (!/^[a-f0-9]{40}$/.test(candidateSHA)) throw new Error("Candidate must be a full source SHA")
  execFileSync("git", ["merge-base", "--is-ancestor", candidateSHA, "HEAD"], { cwd: root })
  let candidateRoot = root
  let temporary = null
  if (candidateSHA !== policySHA) {
    temporary = await mkdtemp(join(tmpdir(), "siab-dependency-candidate-"))
    try { execFileSync("git", ["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", temporary, candidateSHA], { cwd: root, timeout: 60000 }) }
    catch (error) { await rm(temporary, { recursive: true, force: true }); throw error }
    candidateRoot = temporary
  }
  try {
    const reviewPath = resolve(root, "docs/dependency-security.json")
    const reviewBytes = await readFile(reviewPath)
    const reviewHash = sha256Bytes(reviewBytes)
    const record = JSON.parse(reviewBytes.toString("utf8"))
    const tolerateUnavailable = mode === "ci" && toleratesUnavailable()
    const evidence = options["source-evidence"] ? JSON.parse(await readFile(options["source-evidence"], "utf8")) : await collectSourceEvidence(candidateRoot, record.publisherFacts, record.publisherConstraints, { tolerateUnavailable })
    const unavailable = evidence.unavailable ?? []
    if (unavailable.length && mode !== "ci") throw new Error("External evidence unavailable (" + mode + " fails closed): " + unavailable.map(entry => entry.id).join(", "))
    const identities = await dependencyIdentities(candidateRoot)
    const sourceSHA = candidateSHA
    if (evidence.schemaVersion !== 2 || evidence.auditRegistry !== "https://registry.npmjs.org" || evidence.sourceSHA !== sourceSHA || evidence.graphHash !== identities.graph.sha256 ||
        evidence.configurationHash !== identities.configuration.sha256 || !Number.isFinite(Date.parse(evidence.collectedAt)) ||
        Date.parse(evidence.collectedAt) > Date.now() + 300000 || Date.now() - Date.parse(evidence.collectedAt) > 24 * 60 * 60 * 1000) {
      throw new Error("Source advisory evidence is unavailable, expired or differs from the exact candidate")
    }
    if (options["source-evidence"] && process.env.GITHUB_RUN_ID &&
        (evidence.verificationRunId !== process.env.GITHUB_RUN_ID || evidence.verificationRunAttempt !== process.env.GITHUB_RUN_ATTEMPT)) {
      throw new Error("Source advisory evidence belongs to another hosted run or attempt")
    }
    if (strict && (evidence.sourceDirty || execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim())) throw new Error("Release evidence requires a clean exact-source checkout")
    // A report (weekly, or a break-glass rollback record) lists an unmet floor instead of stopping.
    let floorWarning = null
    try { validatePublisherConstraints(record, evidence.publisherVersions) } catch (error) {
      if (mode !== "report") throw error
      floorWarning = { id: "publisher-security-floor", reason: error.message }
    }
    if (!options["source-evidence"]) {
      await mkdir(resolve(root, "artifacts"), { recursive: true })
      await writeFile(resolve(root, "artifacts/dependency-source.json"), JSON.stringify(evidence, null, 2) + "\n")
    }
    const source = validateDependencyReview({ record, ...evidence, unavailable, mode })
    let images = null
    let imageEvidence = null
    if (options["archive-dir"]) {
      if (!strict || !options.images) throw new Error("Archive rescanning requires publish or release mode and a complete candidate image directory")
      options.images = await rescanDependencyImages({ root, directory: options.images, archiveDirectory: options["archive-dir"], sourceSHA })
    }
    if (options.images) {
      imageEvidence = await loadDependencyImages(options.images, sourceSHA)
      images = validateImageReview(record, imageEvidence, mode, evidence.facts, Date.now(), new Set(unavailable.map(entry => entry.id)))
    } else if (options["registry-tag"]) {
      imageEvidence = await scanRegistryImages({ root, tag: options["registry-tag"], sourceSHA })
      images = validateImageReview(record, imageEvidence, mode, evidence.facts)
    }
    else if (mode !== "ci") throw new Error("Publication, release and report checks require application and infrastructure image evidence")
    if (await sha256File(reviewPath) !== reviewHash) throw new Error("Dependency review changed during candidate validation")
    const sourceEvidencePath = options["source-evidence"] ?? resolve(root, "artifacts/dependency-source.json")
    const result = { mode, sourceSHA, sourceDirty: evidence.sourceDirty, policySourceSHA: policySHA, reviewRecordSha256: reviewHash, collectedAt: evidence.collectedAt,
      graphHash: evidence.graphHash, configurationHash: evidence.configurationHash, sourceEvidenceSha256: await sha256File(sourceEvidencePath), source, images,
      imageEvidence: imageEvidence?.map((image) => ({ application: image.application, imageId: image.imageId, archiveSha256: image.archiveSha256,
        reportSha256: image.reportSha256, nativeInventorySha256: image.nativeInventorySha256, registryDigest: image.registryDigest, scanner: image.scanner })) ?? null,
      unavailable, warnings: [...source.warnings, ...(images?.warnings ?? [])],
      blockers: [...(floorWarning ? [floorWarning] : []), ...source.blockers, ...(images?.blockers ?? [])],
      publicationCleared: strict, // reaching this point in publish/release mode means nothing blocked publication
      releaseCleared: strict && !source.releaseBlocked && !images.releaseBlocked,
      limitation: options.images ? "Current reviewed inventory; unresolved findings still block release" : "Source inventory only; no native/OS or release clearance" }
    const output = resolve(root, "artifacts/dependency-readiness.json")
    await mkdir(dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(result, null, 2) + "\n")
    await summarizeDependencyResult(root, result, floorWarning ? { ...source, requirementBlockers: [floorWarning, ...source.requirementBlockers] } : source, images)
    const attention = result.blockers.length + result.warnings.length
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "attention=" + attention + "\n")
    if (mode === "report") console.log("Dependency report for " + sourceSHA + ": " + attention + " finding(s) block or need attention; see artifacts/dependency-report.md")
    else console.log("Dependency " + mode + " check passed; release gate " + (result.releaseCleared ? "CLEARED for this candidate" : "NOT CLEARED") + "; source " + sourceSHA + (evidence.sourceDirty ? " (dirty working tree; not release evidence)" : ""))
    return result
  } finally {
    if (temporary) {
      try { execFileSync("git", ["worktree", "remove", temporary], { cwd: root, timeout: 60000, stdio: "pipe" }) }
      catch { console.error("Preserved changed candidate worktree for inspection: " + temporary) }
    }
  }
}

const row = item => "| " + [item.scope ?? "", item.id, item.package ?? "", item.severity ?? "", (item.reason ?? item.note ?? "") + (item.note === "waiver" ? " until " + item.deadline + " (" + item.issue + ")" : "") + (item.graceEnds ? " (grace period: blocks release from " + item.graceEnds.slice(0, 10) + ")" : "")].map(value => String(value).replaceAll("|", "\\|")).join(" | ") + " |"
const table = (title, rows) => rows.length ? ["### " + title + " (" + rows.length + ")", "", "| Scope | Finding | Package | Severity | Effect |", "| --- | --- | --- | --- | --- |", ...rows.map(row), ""] : []
const external = item => item.reason?.startsWith("External evidence")

/** Plain-language summary for the step summary, warning annotations, and the weekly report. */
export function dependencyResultMarkdown(result, source, images) {
  const decisions = [source, images].filter(Boolean)
  const all = key => decisions.flatMap(decision => decision[key] ?? [])
  const releaseOnly = all("warnings").filter(item => !item.devOnly && !external(item))
  const intro = ["## Dependency security (" + result.mode + ") for " + result.sourceSHA.slice(0, 12), "",
    "Blocks CI, publication and release: known-exploited findings and critical findings in production or image scope.",
    "Blocks release (`:stable`) only: other high/unknown findings and unresolved alias coverage, unless waived or published less than 7 days ago.",
    "Dev-only (full audit) findings are reported and never block.", ""]
  const body = [
    ...table("Blocks everywhere", all("findingBlockers")),
    ...table("Blocks publication and release (verification, coverage or security floor)", all("requirementBlockers")),
    ...table("Warning now; blocks release", releaseOnly.filter(item => !item.graceEnds)),
    ...table("Warning; inside the 7-day grace period", releaseOnly.filter(item => item.graceEnds)),
    ...table("External evidence unavailable (CI continues; publication and release fail closed)", all("warnings").filter(external)),
    ...table("Dev-only, reported only", all("warnings").filter(item => item.devOnly)),
  ]
  const tracked = table("Waived or tracked (moderate/low)", all("tracked"))
  return [...intro, ...(body.length ? body : ["Nothing blocks or needs attention.", ""]),
    ...(tracked.length ? ["<details><summary>" + tracked[0].slice(4) + "</summary>", "", ...tracked.slice(2), "</details>", ""] : [])].join("\n")
}

async function summarizeDependencyResult(root, result, source, images) {
  const markdown = dependencyResultMarkdown(result, source, images)
  await writeFile(resolve(root, "artifacts/dependency-report.md"), markdown + "\n")
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown + "\n")
  if (process.env.GITHUB_ACTIONS) for (const item of result.warnings) console.log("::warning title=Dependency security::" + [item.scope, item.id, item.package].filter(Boolean).join(" ") + ": " + item.reason)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { await checkDependencySecurity() } catch (error) {
    const root = fileURLToPath(new URL("..", import.meta.url))
    const sourceSHA = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
    const reason = error instanceof Error ? error.message : String(error)
    await mkdir(resolve(root, "artifacts"), { recursive: true })
    await writeFile(resolve(root, "artifacts/dependency-readiness.json"), JSON.stringify({ sourceSHA, checkedAt: new Date().toISOString(), status: "blocked", releaseCleared: false, reason }, null, 2) + "\n")
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, "## Dependency security check failed\n\n" + reason + "\n")
    console.error(reason); process.exitCode = 1
  }
}
