import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { ExternalUnavailableError, retryExternal } from "./collect-dependency-evidence.mjs"
import { NativeAnalysisIncompleteError, requiredImageAnalysisTypes, validateImageInventory } from "./dependency-image-evidence.mjs"
import { dependencyImageApplications } from "./image-evidence.mjs"
import { infrastructure } from "./infrastructure-images.mjs"
import { prepareDependencyScanner } from "./prepare-dependency-scanner.mjs"
import { validateScannerDiagnostics } from "./scan-image-dependencies.mjs"

export const registryRepository = (repository = process.env.GITHUB_REPOSITORY ?? "Optidigi/siteinabox") => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Registry scans require a valid repository identity")
  return "ghcr.io/" + repository.toLowerCase()
}

/** Turn one registry scan report into the image shape validateImageReview expects. The image's
 *  org.opencontainers.image.revision label must name the expected source commit. */
export function registryImageInventory({ application, reference, report, scanner, sourceSHA, now = Date.now() }) {
  const runtimePlatform = { architecture: report?.Metadata?.ImageConfig?.architecture, ...(report?.Metadata?.OS ? { os: report.Metadata.OS.Family, version: report.Metadata.OS.Name } : {}) }
  const registryDigest = report?.Metadata?.RepoDigests?.find(value => value.startsWith(reference.replace(/:[^:/]+$/, "") + "@sha256:"))
  if ("linux/" + runtimePlatform.architecture !== infrastructure.verificationPlatform || !/@sha256:[a-f0-9]{64}$/.test(registryDigest ?? "")) {
    throw new Error("Registry image differs from the reviewed platform or has no immutable digest: " + reference)
  }
  let inventory, analysisGaps = null
  try {
    inventory = validateImageInventory({ image: { imageId: report.Metadata.ImageID, sourceSHA, runtimePlatform }, report, scanner,
      requiredTypes: requiredImageAnalysisTypes(application), now })
  } catch (error) {
    if (!(error instanceof NativeAnalysisIncompleteError)) throw error
    inventory = error.inventory; analysisGaps = { code: error.code, missingTargets: error.missingTargets, missingTypes: error.missingTypes }
  }
  return { application, reference, registryDigest, runtimePlatform, scanner, inventory, analysisGaps,
    osEndOfLife: report.Metadata.OS?.EOSL === true, nativeInventory: null }
}

/** Scan the published images (for example :stable or :sha-<commit>) without pulling them into Docker or rebuilding. */
export async function scanRegistryImages({ root, tag, sourceSHA, repository = registryRepository() }) {
  if (!/^[\w][\w.-]{0,127}$/.test(tag ?? "") || !/^[a-f0-9]{40}$/.test(sourceSHA ?? "")) throw new Error("Registry scans require a tag and a full source SHA")
  const output = resolve(root, "artifacts/dependency-registry-" + randomUUID())
  await mkdir(output, { recursive: true })
  const scanner = await prepareDependencyScanner(root)
  const images = []
  for (const application of dependencyImageApplications) {
    const reference = repository + "-" + application + ":" + tag
    const reportFile = resolve(output, "image-" + application + ".trivy.json")
    const diagnostics = await retryExternal(() => {
      const result = spawnSync(scanner.binary, ["image", "--config", scanner.config, "--image-src", "remote", "--platform", infrastructure.verificationPlatform,
        "--scanners", "vuln", "--pkg-types", "os,library", "--list-all-pkgs", "--format", "json", "--output", reportFile,
        "--timeout", "10m", "--exit-code", "0", "--cache-dir", scanner.cache, "--skip-db-update", "--skip-java-db-update", "--offline-scan",
        "--disable-telemetry", "--skip-version-check", "--ignorefile", "", "--no-progress", reference],
      { cwd: root, env: scanner.env, timeout: 660000, encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], maxBuffer: 16 * 1024 * 1024 })
      if (result.error || result.status !== 0) throw new ExternalUnavailableError("Registry image scan failed: " + reference + " " + String(result.stderr ?? "").trim().split("\n").at(-1))
      return result.stderr
    }, { label: "registry scan " + reference })
    if ((await stat(reportFile)).size > 128 * 1024 * 1024) throw new Error("Image scanner output exceeded its completeness bound")
    const report = JSON.parse(await readFile(reportFile, "utf8"))
    validateScannerDiagnostics(diagnostics, report)
    images.push(registryImageInventory({ application, reference, report, scanner: scanner.evidence, sourceSHA }))
  }
  return images
}
