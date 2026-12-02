import test from "node:test"
import assert from "node:assert/strict"
import { registryImageInventory, registryRepository } from "./registry-dependency-scan.mjs"
import { scannerPin } from "./dependency-image-evidence.mjs"

const now = Date.parse("2026-12-02T12:00:00Z"), sha = "a".repeat(40)
const scanner = { ...scannerPin, databaseSha256: "b".repeat(64), metadataSha256: "c".repeat(64),
  database: { Version: 2, UpdatedAt: "2026-12-02T06:00:00Z", NextUpdate: "2026-12-03T06:00:00Z", DownloadedAt: "2026-12-02T07:00:00Z" } }
const reference = "ghcr.io/optidigi/siteinabox-cms:stable"
const report = () => ({ SchemaVersion: 2, Trivy: { Version: scannerPin.version }, ArtifactType: "container_image", CreatedAt: "2026-12-02T11:00:00Z",
  Metadata: { ImageID: "sha256:" + "d".repeat(64), RepoDigests: ["ghcr.io/optidigi/siteinabox-cms@sha256:" + "e".repeat(64)], OS: { Family: "alpine", Name: "3.24.4" },
    ImageConfig: { os: "linux", architecture: "amd64", config: { Labels: { "org.opencontainers.image.revision": sha } } } },
  Results: [{ Class: "os-pkgs", Type: "alpine", Target: "os", Packages: [{ Name: "zlib", Version: "1.4-r0", Identifier: { PURL: "pkg:apk/alpine/zlib@1.4-r0" } }],
    Vulnerabilities: [{ VulnerabilityID: "CVE-2026-1", PkgName: "zlib", InstalledVersion: "1.4-r0", FixedVersion: "1.4-r1", Severity: "HIGH", PrimaryURL: "https://example.test/CVE-2026-1", PublishedDate: "2026-11-30T00:00:00Z" }] },
  { Class: "lang-pkgs", Type: "node-pkg", Target: "Node.js", Packages: [{ Name: "next", Version: "16.4.6", Identifier: { PURL: "pkg:npm/next@16.4.6" } }] }] })

test("a published image is bound to its source commit, platform and immutable digest", () => {
  const image = registryImageInventory({ application: "cms", reference, report: report(), scanner, sourceSHA: sha, now })
  assert.equal(image.nativeInventory, null); assert.equal(image.analysisGaps, null)
  assert.equal(image.registryDigest, "ghcr.io/optidigi/siteinabox-cms@sha256:" + "e".repeat(64))
  assert.equal(image.inventory.findings[0].publishedAt, "2026-11-30T00:00:00Z")
  for (const change of [r => { r.Metadata.ImageConfig.config.Labels["org.opencontainers.image.revision"] = "f".repeat(40) },
    r => { r.Metadata.ImageConfig.architecture = "arm64" }, r => { r.Metadata.RepoDigests = [] }, r => { r.Metadata.RepoDigests = ["ghcr.io/other/image@sha256:" + "e".repeat(64)] }]) {
    const changed = report(); change(changed)
    assert.throws(() => registryImageInventory({ application: "cms", reference, report: changed, scanner, sourceSHA: sha, now }))
  }
})

test("missing analyzer coverage is retained as a gap, not a clean scan", () => {
  const partial = report(); partial.Results.pop()
  assert.throws(() => registryImageInventory({ application: "cms", reference, report: partial, scanner, sourceSHA: sha, now }), /coverage/)
  const noGo = report(); noGo.Metadata.OS = undefined; noGo.Results = [noGo.Results[1]]
  const cloudflared = registryImageInventory({ application: "cloudflared", reference: "ghcr.io/optidigi/siteinabox-cloudflared:stable",
    report: { ...noGo, Metadata: { ...noGo.Metadata, RepoDigests: ["ghcr.io/optidigi/siteinabox-cloudflared@sha256:" + "e".repeat(64)] } }, scanner, sourceSHA: sha, now })
  assert.deepEqual(cloudflared.analysisGaps.missingTypes, ["gobinary"])
})

test("registry repository names are derived from the repository identity", () => {
  assert.equal(registryRepository("Optidigi/siteinabox"), "ghcr.io/optidigi/siteinabox")
  assert.throws(() => registryRepository("not a repository"))
})
