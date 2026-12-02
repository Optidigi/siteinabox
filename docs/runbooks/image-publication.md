# Image verification and publication

Canonical `ci.yml` builds and smoke-tests all six owned images on pull
requests, main pushes and manual verification runs. It uses read-only permissions,
no registry login and no registry cache exports. Trusted main runs additionally
retain the verified TAR archives; PR runs retain JSON/raw-scan evidence only. `pnpm publication:check` protects this boundary and tests
the publication admission checks. The canonical CI image matrix and
`required-ci` remain required evidence; see
[protected delivery](protected-delivery.md).

## Producers and admission

The application matrix remains CMS, renderer and landing. The CMS verifier also
builds the owned PostgreSQL recipe, runs its lifecycle/recovery contract and uses
those bytes for actual CMS migration/restart/logical-restore checks. Its trusted
main run exports a separate `image-postgres` artifact. The existing parallel
worker job exports `image-exchange-worker`; it retains runtime/module/dpkg and
shared scanner evidence rather than inventing Node runtime fields.

The same CMS producer builds `ops/cloudflared/Dockerfile` and exports
`image-cloudflared`. It builds the exact upstream source with a frozen module
graph containing the go-jose security fix. The static runtime ships a pinned
publisher CA bundle, with positive/negative Go TLS trust tests and explicit
rejection of the compromised roots. Packaged checks cover nonroot execution,
both ingress configurations, catch-all rejection, metrics startup and graceful
SIGTERM with a synthetic token and no network access. This is an owned build,
not an unchanged Cloudflare publisher image; source, module and license notices
remain in the archive.

The aggregate and dependency review bind the same six owned image records.
The vendor PostgreSQL image is a build/rehearsal input, not the production image
being promoted. Source production Compose requires `SIAB_POSTGRES_IMAGE_DIGEST`
from a published owned image; local test Compose retains its vendor
baseline. Both tunnel services require a published `SIAB_CLOUDFLARED_IMAGE_DIGEST`.
Updating source Compose does not change an installed production stack.

Each saved archive binds the selected tag (or immutable vendor reference),
source, platform, config, layers and rootfs. Docker may expose a config digest,
platform manifest digest or parent index digest as the loaded image ID. Nested
OCI indexes are hash-verified through the selected AMD64 manifest; vendor
collection also checks the observed registry reference. If Docker exports only
the platform image, collection retains hash-verified immutable registry root and
platform manifests, binds their config and layer/rootfs identities to the archive,
and preserves that proof for offline rescanning. No parent index is invented. Admission verifies the actual relationship, preserves both identities,
and records the observed publication image ID separately. The scanner continues
to report the archive config identity; its output is never rewritten.

Publication always covers all six images of one commit, and the complete
release assessment rescans every archive from that exact-source run.
Worker managed/native mapping gaps are concrete blockers, not a clean scan.
The canonical risk evaluator consumes validated findings and finite coverage
requirements. Accountable lower-risk tracking and scoped nonaffected evidence
never replace source/byte/run verification.

## Verify

With the repository Node/pnpm toolchain and a local Docker engine, commit the
source and run `pnpm image:verify cms`, `pnpm image:verify renderer` or
`pnpm image:verify site`. The command rejects dirty source. It creates only its
uniquely named containers/network and temporary database/media, then cleans them
up. It never connects to application provider accounts. CMS jobs are disabled
and AI uses mocks. The renderer bundles its existing deterministic host-routing
fixture into the disposable container before importing the actual server entry.
The harness checks the configured production command and retains the governed
Node entrypoint. Its mock CMS stays on container loopback and the test port binds only host
loopback; qualification needs no host-gateway access or firewall changes. The landing image runs its actual Nginx health contract.

Each successful run writes an archive and JSON evidence under ignored
`artifacts/`: full source SHA, local image ID, archive SHA-256, smoke result and
workflow run/attempt. Evidence also records the exact Node build version and LTS
marker, plus the measured packaged Node LTS marker for CMS/renderer. Landing
records a null Node runtime marker because it serves through Nginx. Missing or
mismatched LTS evidence rejects archive admission; older Current-era archives
must be replaced by verification of a reviewed LTS source before promotion.
Recheck official support at the actual release/deployment time. Hosted image workflows retain these as immutable Actions
artifacts for seven days. Publication must happen while they exist; `publish-images`
retains its own evidence for 90 days. Reverify if an archive expires.

Landing verification accepts a synthetic analytics project token when the
public build token is unavailable (for example, fork PRs). Its evidence is then
marked unpublishable. A publishable landing archive must have been built with
the configured public `POSTHOG_PROJECT_TOKEN`; runtime provider keys never enter
the image. Changing a build input requires a fresh verified archive.

## Publish and release

`publish-images.yml` runs after every successful `ci` push run on main (or by
dispatch with a `verification_run_id`, which also moves `:main` to that commit).
Before it logs in to the registry, `node scripts/publish-image.mjs verify`
requires:

- a successful main `ci.yml` run whose source is an ancestor of main, with every
  canonical job (all test partitions, all image variants and `required-ci`)
  completed green; missing, failed, cancelled or skipped work blocks;
- for each of the six images, archive bytes, source, image, run and attempt that
  match the CI evidence, a passed packaged smoke and publishable build inputs;
- the dependency publication gate (`--mode publish`) over a fresh rescan of all
  six archives. It blocks on known-exploited or critical production/image
  findings, coverage gaps and unreachable external sources. Other high findings
  only warn here; they block the release to `:stable`.

`node scripts/publish-image.mjs push` then re-checks each archive, loads it,
checks the loaded image ID against the archive identity and pushes
`ghcr.io/optidigi/siteinabox-<image>:sha-<full-source-sha>` and `:main`. It never
rebuilds, exports registry caches or deploys. `published-<image>.json` records the
immutable registry digest and run and is retained for 90 days. The checks run
from the trusted main workflow revision; inputs never select executable code.
A re-run pushes the same bytes again and is safe.

Staging follows `:main`. Production follows `:stable`, which only `release.yml`
moves: it re-tags the `sha-<commit>` manifests of one commit as `:stable` (same
digests, no rebuild) and moves the git tag `stable`. Run it from Actions for
current main or a chosen commit (an older commit is a rollback), push a `v*` tag,
or let the weekday schedule release Renovate-only changes once their CI is green.
Before re-tagging, its dependency release gate scans the commit's `sha-<commit>`
images and dependencies (`--mode release`) and blocks on unwaived high findings
too; see [what blocks where](../dependency-security.md#what-blocks-where). The
Release step retags only the digests the gate scanned. A `v*` tag runs the
workflow file of the tagged commit, so tagging a commit from before the gate
releases it ungated; use Actions → release instead.
See [production server](production-server.md#releasing).

### Emergency rollback past the dependency gate

A rollback to an older commit can fail the gate on today's advisories or
security floors. If production must roll back anyway:

1. Actions → release → Run workflow, with `commit` set to the commit to restore.
2. Set `override_reason` to why, including the incident or issue link.

The gate still scans and reports. It doesn't block. Your name, the reason and the
findings are written to the run summary, a warning annotation and the
`dependency-release-gate` artifact. Then fix forward or add waivers. The override
is ignored on scheduled runs and tag pushes.

## Public publisher metadata and quota resets

Public metadata remains credential-free first. In publication, the collector may
wait once for GitHub's advertised anonymous quota reset (including Retry-After),
within a 61-minute budget, then retry the same public endpoint anonymously.
This follows [GitHub's rate-limit guidance](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api#rate-limit-errors).
Authenticated access can be IP-restricted even when
[anonymous public access is supported](https://docs.github.com/en/enterprise-cloud@latest/organizations/keeping-your-organization-secure/managing-allowed-ip-addresses-for-your-organization).
Do not add credentials, switch endpoints/IPs to evade a limit, or replace fresh
advisory data with cached facts. Missing/invalid reset headers, an excessive wait,
a second failed request and ordinary permission refusals fail closed. Network
errors, timeouts, 5xx and unexplained 429 responses are first retried with
backoff. Only canonical CI (`SIAB_EXTERNAL_FETCH=warn`) may then continue with a
warning; publication and release fail closed.

The publication job is bounded to 90 minutes to accommodate that
provider reset plus archive verification. No freshness, risk or archive
identity check is skipped while waiting. Other collectors retain the existing
confirmed-quota authenticated CLI fallback unless this bounded-wait mode is
explicitly selected. The publication concurrency group has one pending slot: when
several merges land quickly, an older pending run is cancelled and the newest
commit is published. Dispatch `publish-images` with that older run ID if its
`sha-` images are needed.

## Bootstrap and installed controls

Source policy is not evidence of installed protection. Before the first
publication-affecting merge, inventory all active/queued/waiting publishers and
historical reruns. Old workflow definitions can still publish. Prepare any
necessary live containment for explicit owner approval: stop new invocations of
the three old publishers, cancel pending old runs and prevent historical retries
from obtaining package-write credentials. Do not assume this PR cancels old runs.
Do not disable canonical CI or weaken any existing required check/review.

For the baseline publishers, all registry paths use Docker setup/login/build
actions. A repository Actions allowlist permitting GitHub-owned actions and
`pnpm/action-setup@*`, with other verified creators disabled, blocks these old
definitions (including historical retries) while preserving canonical CI and
the new Docker-CLI verification/publication paths. Inventory and cancel existing
pending publishers first, because a policy change cannot undo a running push.
Read back effective settings after the approved operation and recheck the queue
before merging. Keep the Docker actions excluded after bootstrap; adding them
back would reopen historical publisher paths. This policy is a live control
proposal until separately approved and installed. Preserve running Amicare
images, container configuration, data, domains and access throughout.
