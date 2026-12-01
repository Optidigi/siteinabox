# Dependency and release security

The owner approved `production-risk-v2` on 2026-12-01. It replaces `production-risk-v1`
(2026-10-28), which required a version- and text-bound record for every finding and turned CI
red on every upstream package rebuild or advisory edit. The historical zero-enumeration policy is
retained in [historical receipts](dependency-security-history.md).

## One decision

`scripts/release-risk.mjs` owns the risk decision. Source and image validators
check evidence, then invoke it. CI fails on finding blockers; publication fails on
every blocker (findings plus required verification and coverage).

| Finding | Effect |
|---|---|
| Known-exploited (CISA catalog, matched through advisory aliases), any severity | Blocks |
| Alias coverage unresolved (known-exploited status cannot be checked) | Blocks |
| High/critical with a fixed version available | Blocks: upgrade |
| High/critical/unknown without a fix | Blocks unless a current exception record exists |
| Moderate/low/info, with or without a fix | Never blocks; reported as `tracked` |
| Analysis/coverage gaps (native analysis, unversioned components, worker mapping) | Block publication, not CI |

- An exception record names the owner, a reason, an `https://` issue and a deadline at most
  30 days after review. It expires; an expired exception blocks again.
- A `not_affected`/`fixed` claim still needs exact scoped evidence (scope, platform, component
  fingerprint, advisory semantics) and a review window of at most 90 days.
- Records are keyed by scope + advisory + package. A package rebuild to a new version, new paths
  or an edited advisory text does not invalidate a record. Records whose finding disappeared
  are reported as `staleDispositions` and can be deleted at leisure; they never block.
- Publisher pins (`role: pin`) are still hash-checked; advisory and monitor facts are inputs,
  not review triggers.
- There is no wildcard suppression. No high/critical exception has been granted.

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
```

Inventory qualification and release readiness are separate outputs. Release
requires fresh collection and complete exact-source image evidence; cached
supplied audits cannot grant clearance. Promotion still requires successful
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
