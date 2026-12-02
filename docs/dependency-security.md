# Dependency and release security

The owner approved `production-risk-v3` on 2026-12-02. It replaces `production-risk-v2`
(2026-12-01). Under v2, every new high advisory, including dev-only ones and ones published that
morning, and every failed fetch of external data turned CI on main red. From 2 November to
2 December none of those red main runs caught an application bug. v3 keeps CI red for things that must
never ship and moves the rest of the decision to release time, when `:stable` moves. Older
policies are in [historical receipts](dependency-security-history.md).

## What blocks where

`scripts/release-risk.mjs` owns the decision. "CI" means pull requests and pushes to main
(`ci.yml`). "Publication" means `publish-images.yml`, which pushes `:main` (staging). "Release"
means `release.yml`, which moves `:stable` (production). The weekly report never fails.

| What | CI | Publication (`:main`) | Release (`:stable`) |
|---|---|---|---|
| Tests, type checks, builds, image smoke, "publish exactly the bytes CI tested" checks | Blocks | Blocks | Uses the bytes published from green CI |
| Known-exploited finding (CISA catalog, matched through advisory aliases), any severity | Blocks | Blocks | Blocks |
| Critical finding in production scope or an image, with a fix | Blocks | Blocks | Blocks |
| Critical finding in production scope or an image, without a fix | Blocks unless waived | Blocks unless waived | Blocks unless waived |
| Other high or unknown-severity finding, with or without a fix | Warns | Warns | Blocks unless waived |
| Alias coverage unresolved (known-exploited status cannot be checked) | Warns | Warns | Blocks unless waived |
| Any of the two rows above, advisory first published less than 7 days ago | Warns | Warns | Warns (grace period) |
| Dev-only finding (the `full` audit, which includes devDependencies), any severity | Reported | Reported | Reported |
| Moderate, low or info finding | Tracked | Tracked | Tracked |
| Image analysis or coverage gap, failed required verification | Reported | Blocks | Blocks |
| Publisher package below its security floor (`minimumQualifiedVersion`) | Blocks | Blocks | Blocks |
| External source still unreachable after retries | Warns | Blocks | Blocks |
| Exception: scanner or its advisory database cannot be downloaded after retries | Blocks | Blocks | Blocks |

"Warns" means a warning annotation and a table in the job's step summary. Each finding also
appears in production scope or under an image, so a dev-only row never hides something that ships.
One caveat: if `pnpm audit --prod` is unreachable in CI, production findings appear only as
dev-only warnings for that run. Publication runs a fresh audit and still catches them.

CI fails if the scanner or its advisory database can't be downloaded after retries, because an
image scan without them is worthless. The scanner download falls back to its pinned digests only
when GitHub's release information is unavailable.

### Waivers

A waiver is a record in `docs/dependency-security.json` `findings` with state `affected` or
`under_investigation`, a `reviewOwner`, a `reason`, an `https://` `issue`, and a `deadline` at most
30 days after `reviewedAt`. It covers a high, unknown or alias-unresolved finding with or without a
fix, and a critical finding without a fix. It never covers a known-exploited finding or a critical
finding with a fix. When the deadline passes, the finding blocks release again. Records are keyed
by scope, advisory and package, so a package rebuild or an advisory text edit keeps the waiver.
Records whose finding disappeared are reported as `staleDispositions` and never block.

A `not_affected`/`fixed` claim still needs exact scoped evidence (scope, platform, component
fingerprint, advisory semantics) and a review window of at most 90 days. Release and the weekly
report scan the published images, which have no native inventory fingerprint, so a claim bound to
CI evidence does not apply there; use a waiver instead. There is no wildcard suppression, and no
waiver has been granted.

### Grace period

A high or alias-unresolved finding whose advisory was first published less than 7 days ago
(pnpm audit `created`, Trivy `PublishedDate`) does not block release yet. The summary shows the
date from which it will. Findings without a publication date get no grace period.

### Publisher security floors

`publisherConstraints` lists 13 reviewed packages. Every version of each package in the lockfile
must be at or above its `minimumQualifiedVersion`. The exact specifier and locked version are no
longer pinned, so Renovate updates above the floor need no edit here. Publisher pins
(`role: pin`) are still hash-checked; advisory and monitor facts are inputs, not review triggers.

### External sources

Publisher facts, advisory data (`pnpm audit`, GitHub advisories, Go vulnerability records), the
CISA catalog, the scanner download and its advisory database are retried with backoff. CI sets
`SIAB_EXTERNAL_FETCH=warn`. If a source is still unreachable in CI, the check continues with a
warning. Scanner downloads still verify the SHA-256 digests pinned in
`scripts/dependency-image-evidence.mjs`. Without the CISA catalog, findings are marked
`knownExploitedUnchecked`. Publication, release and the weekly report fail closed.

### Where each check runs

- `ci.yml`: `pnpm dependency:check` (source audits), the `image-security` job and `required-ci`
  check in `ci` mode.
- `publish-images.yml`: `--mode publish` rescans the exact CI archives before pushing `:main`.
- `release.yml`: checks out main and selects the commit. That commit must be on main. On the
  weekday schedule, it releases only when every commit since the last release came from Renovate,
  nothing is under `MANUAL_PATHS`, and CI on the commit is green. Then the "Dependency release
  gate" step runs `--mode release` against the `sha-<commit>` images in GHCR and a fresh audit of
  that commit, using the policy and waivers on main. The Release step runs only if the gate passed
  on that exact commit. It retags only the image digests the gate scanned and aborts if a tag now
  points elsewhere. When the gate blocks a scheduled run, the run ends with a warning and releases
  nothing. Manual and tag runs fail.
- Tag pushes (`v*`): GitHub runs the `release.yml` from the tagged commit. A tag on a commit made
  before this gate existed therefore runs the old, ungated workflow. Release by Actions →
  release, commit=<sha>, rather than by tagging old commits.
- Emergency rollback: Actions → release with `commit` and `override_reason`. The gate still runs
  and reports, but does not block. The reason, actor and findings go to the step summary and a
  warning. The override exists only for manual runs, never for the schedule or tag pushes. See
  [image publication](runbooks/image-publication.md#emergency-rollback-past-the-dependency-gate).
- `dependency-security.yml` (weekly): `--mode report` scans the `:stable` images and the commit
  tagged `stable`. It opens or updates the issue "Dependency security: production (:stable) needs
  attention" while anything blocks or warns, and closes it when the scan is clean.

Base images are refreshed by Renovate's weekly "reviewed base images" PR and the Alpine security
floors use `>=`, so upstream fixes arrive without manual pinning.

## Evidence and scope

Full and production audits remain complete. All six owned images retain
exact source/run/attempt, archive/config/manifest/rootfs,
scanner/database and native/managed inventory evidence. Required Go targets
must have populated scanner coverage. Worker duplicate and alternate-platform
files remain visible; missing mapping is not presumed harmless.

Native readiness uses finite validated coverage/support and functional receipts,
not a permanent generic `blocked` marker. Actual startup/migration/restore,
authentication, tenancy, privacy, browser and publication approval checks remain
at their owning interfaces. Their absence cannot be overridden by a disposition.

CISA's authoritative known-exploited catalog is read on each source collection.
Missing or malformed catalog data fails verification. Component/advisory aliases
are matched against it, rather than trusting a reviewer-supplied exploitation flag.

Raw reports and their hashes remain intact. Security fingerprints bind component,
version, path/platform, affected/fixed range, severity and source provenance.
Informational reference links and metadata dates remain auditable without
reopening unchanged applicability decisions. New finding identities or changed
security semantics require triage.

## Workflow

Use the canonical commands and prerequisites in
[the verification matrix](verification-matrix.json),
[local development](runbooks/local-development.md) and
[protected delivery](runbooks/protected-delivery.md).

```bash
pnpm dependency:policy:test
pnpm dependency:inventory
pnpm dependency:check
pnpm dependency:release --images artifacts/candidate-images --archive-dir artifacts/candidate-images
node scripts/check-dependency-security.mjs --mode report --candidate "$(git rev-parse stable)" --registry-tag stable
```

Inventory qualification and release readiness are separate outputs. Publication,
release and report modes require fresh collection and image evidence (CI archives
or the published images); cached supplied audits cannot grant clearance. Each run
writes `artifacts/dependency-readiness.json` and `artifacts/dependency-report.md`. Promotion still requires successful
trusted-main CI and configured owner approval for the selected immutable bytes.
See [image publication](runbooks/image-publication.md).

## GraphQL scalar advisory range correction (2026-10-30)

The publisher corrected GHSA-x8rm-f576-gq67's machine-readable affected range
from `<= 2.0.0` to `>= 1.24.1, <= 2.0.0`. This now agrees with the advisory's
existing description of the vulnerable PhoneNumber regular expression. The
installed `graphql-scalars` 1.22.2 is outside that range, and fresh full and
production audits no longer enumerate it. The two source `not_affected`
dispositions are therefore stale and removed; the enrolled primary advisory
fingerprint records the corrected range. Severity remains high for affected
versions and the patched version remains 2.0.1. No risk threshold, remaining
finding, deadline or publication control changes. Exact-source image rescanning
and the normal release decision are still required before publication.

Primary source: [GHSA-x8rm-f576-gq67](https://github.com/advisories/GHSA-x8rm-f576-gq67).

## Publisher readback on 2026-11-04

Fresh primary advisories changed security fingerprints: GO-2026-5932 now names
the separate OpenPGP module and a fixed x/crypto pseudo-version; the affected
package family remains OpenPGP. GHSA-gcqx-w48m-w2h4 now supplies CVE-2026-93753;
its low severity and deepmerge affected range remain unchanged. Publisher facts
are reconciled to those exact responses. The existing scoped dispositions,
issues, deadlines and image-evidence bindings are retained; this metadata update
does not refresh or waive a failed image finding. Fresh exact-source scans must
still satisfy every binding before release.

## Exact-image refresh on 2026-11-04

Canonical run 41868794418 rebuilt every owned image and passed runtime tests.
Its security gate correctly stopped on changed cloudflared/Exchange metadata
and newly reported landing libexpat findings. The landing recipe now requests
[Alpine's fixed libexpat 2.10.0-r0](https://pkgs.alpinelinux.org/package/v3.24/main/x86_64/libexpat); new image verification must prove the old
2.9.0-r0 findings disappear. No high/unknown finding is waived.

Fresh govulncheck 1.9.0 analysis of the exact cloudflared executable retained
GO-2026-5932 only at module level; its 34,611 extracted symbols contain no OpenPGP.
The native fingerprint and existing deadline are unchanged. Fresh Exchange runtime
proof again resolves the private old Pkcs request only to host 10.0.14 in Default,
above [Microsoft's 10.0.13 fix](https://github.com/dotnet/runtime/security/advisories/GHSA-846f-f764-76mx); that exact assessment has a new seven-day review.
The libc-bin/libc6 moderate findings remain under investigation with their
existing deadline. Raw reports and executable/runtime identities remain retained.

Eleven obsolete Exchange dispositions (seven older PCRE findings, three older
BIND findings and one gnutls finding) are absent from the fresh complete report
and are removed from the current verdict. Prior raw reports remain historical
evidence; absence from the new scanner inventory is not a blanket suppression.
The Windows-only Pkcs assessment is also re-bound to the reviewed Linux image;
its existing deadline is unchanged.

The mail implementation's protocol2 worker has its own exact native fingerprint.
Canonical run 41868904486 passed its actual image/HTTP/runtime verifier; managed
files and assembly-resolution evidence match the protocol1 proof, while the
reviewed entrypoint hash differs. Both Pkcs dispositions are bound to that
protocol2 image without extending their review deadlines.

## APT package refresh review on 2026-11-04

The complete `875cf9b0` image inventory updates apt/libapt-pkg from 2.8.3 to
2.8.4ubuntu0.1. All managed files, worker entrypoint and assembly-resolution
readbacks match the prior qualified runtime. The two scoped Pkcs assessments
are re-bound to the exact new native/OS inventory; findings, justifications and
existing deadlines remain applicable. No high-severity waiver or policy rule
change is introduced. Inventory CI success and release-risk readiness are
separate checks; publication remains blocked until the current assessment is
on main and fresh admission validates the selected archive.

## Next.js update and withdrawn deepmerge advisory on 2026-11-30

Fresh audits enumerate seven moderate Next.js advisories against 16.4.3
(GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2, GHSA-mfr8-8qww-v76h,
GHSA-pc58-hwjq-p385, GHSA-rhh4-g77r-r9qj, GHSA-vc7v-qv4w-wrv8 and
GHSA-vvgp-ww4w-46vf). All are fixed from 16.4.5. The CMS now pins 16.4.6 and the
qualified floor is 16.4.5; no disposition is recorded for them.

GitHub withdrew GHSA-gcqx-w48m-w2h4 on 2026-11-16 as not describing a security
vulnerability, and audits no longer enumerate it. Its two source dispositions
and enrolled advisory fact are removed (issue #140). No exception, deadline or
policy rule changes.

Primary source: [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4).

The landing image's `libexpat` pin moves from 2.10.0-r0 to 2.11.0-r0. Alpine 3.24
no longer serves 2.10.0-r0, so the image failed to build. The replacement is
later than the 2.10.0-r0 security fix recorded on 2026-11-04.

## Image findings on 2026-11-30

Fixed in the images, with no disposition recorded:

- CMS and renderer: the Alpine `libcrypto3` and `libssl3` packages have a floor of
  3.5.9-r1 (CVE-2026-88822, CVE-2026-88823, CVE-2026-95691, CVE-2026-95692,
  CVE-2026-107496). This does not change the OpenSSL 3.5.9 built into the Node
  runtime, which the scanner does not report; that needs a Node release.
- CMS and renderer: `zlib` floor 1.4-r0 (CVE-2026-4738); its two dispositions are
  removed (issue #167).
- cloudflared: OpenTelemetry Go moves from 1.45.0 to 1.47.0 in the derived module
  graph (CVE-2026-128085). The same resolution adds `otel/log` and moves testify to
  1.12.1 and protobuf to 1.36.12.

Next.js 16.4.6, unlike 16.4.5, also compresses route handler responses by default.

Exchange worker, where the scanner reports no fixed Ubuntu package: seven new
moderate or low findings are recorded as under investigation, eleven with changed
advisory data are re-reviewed without extending their deadlines, and six that the
inventory no longer reports are removed. CVE-2026-40228 keeps its original
deadline across the systemd package revision. Severities are Ubuntu ratings; some
other vendors rate CVE-2026-76642, CVE-2026-88647, CVE-2026-95184 and
CVE-2026-121876 higher. None is in the known-exploited catalog. The repository
owner approved recording these entries on 2026-11-30. No policy rule changes.

## Payload 3.94.2 and Node 24.22.3 on 2026-11-30

The CMS moves from Payload 3.92.1 to 3.94.2 for the security fixes the publisher
marks in [3.93.0](https://github.com/payloadcms/payload/releases/tag/v3.93.0) and
[3.94.2](https://github.com/payloadcms/payload/releases/tag/v3.94.2); the
qualified floor is 3.94.2. Payload 3.94 requires Node 24.22.3 or later, which
moves the runtime pin and base images.

Payload 3.94.1 shortens Postgres identifiers over 63 characters, so migration
`20261130_134834_payload_3_94_identifiers` renames 21 foreign keys. No table,
column, row or delete rule changes.
Hand-written migrations differ from the generated snapshot on many foreign keys,
mostly in delete rules; the migration header lists only the four this upgrade ran
into. Review every later generated foreign key change. The production image runs
migrations forward only, so rolling back to the previous image keeps the new
names. No exception, deadline or policy rule changes.

Payload 3.94 loads `drizzle-kit` through Node itself, so the CMS standalone output
no longer traces it or its esbuild 0.25.12 binary; production does not push or
generate schemas. The CMS esbuild security rebuild and its publisher fact are
removed, and the image build fails if an esbuild binary reappears.

## Release-time gate, production-risk-v3, on 2026-12-02

The owner approved the matrix in [What blocks where](#what-blocks-where). From 2 November to
2 December, none of the red main CI runs caught an application bug. The causes were advisory gates,
including dev-only advisories, external fetch failures, one CMS image build killed for memory, and
one intermittent mail-authority browser test. Changes:

- High and alias-unresolved findings warn in CI and block only `release.yml`, unless waived or
  under the 7-day grace period. Waivers now also cover high findings that have a fix.
- Dev-only (full audit) findings are reported only.
- Publisher constraints keep their security floors and drop the exact specifier and lock pins.
- External sources are retried. CI then continues with a warning, and publication and release fail closed.
- The weekly workflow scans `:stable` instead of rebuilding and keeps one tracking issue up to date.
- The CMS image builder may use 12 GB of the 16 GB runner instead of 6 GB. The intermittent
  mail-authority six-step browser test is retried once, and no other test is.

The required status checks on main no longer need to be up to date with main before merging
(`ops/github/main-ruleset.json`). Main's own CI run still gates publication. The live ruleset
change is a separate administrative step; see [protected delivery](runbooks/protected-delivery.md).
