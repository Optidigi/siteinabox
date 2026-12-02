# Production server (since 30 November 2026)

Production and staging run from the **Optidigi/infra** repository (private). The server applies that
repository's `main` branch by itself every minute. Don't edit files on the server: change the infra repo.

## Where things are

| | Prod | Staging |
|---|---|---|
| CMS (admin) | `admin.siteinabox.nl` | `admin-staging.siteinabox.nl` |
| Landing site | `siteinabox.nl`, `www` | `staging.siteinabox.nl` |
| Customer sites (renderer) | customer domains via the renderer's own tunnel `siteinabox-renderer-prod` | `demo-staging.siteinabox.nl` via tunnel `siteinabox-renderer-staging` |
| Definition | `apps/siteinabox-{cms,renderer,landing}/compose.yaml` + `prod.env` | same files + `staging.env` |
| Secrets | `secrets/siteinabox-*/prod.env` and `prod.files/` (sops-encrypted) | `…/staging.*` |
| Data | `/srv/data/siteinabox-cms/prod/{postgres,payload}` | `/srv/data/siteinabox-cms/staging/…` |

Staging uses synthetic data only. Commerce is `disabled` (no Mollie/Openprovider writes), there is no Exchange
worker or CMS tunnel, site generation uses the `mock` provider, and every staging host is behind Cloudflare Access
(except the renderer's API path `/api/renderer`).

## Releasing

Every image is one package, `ghcr.io/optidigi/siteinabox-<image>` (cms, renderer, site, postgres, exchange-worker,
cloudflared), with three kinds of tags. Optidigi/infra decides which tag each environment follows.

| Tag | Moved by | Followed by |
|---|---|---|
| `sha-<full commit>` | `publish-images.yml`, for every green commit on `main` | release and rollback input |
| `main` | `publish-images.yml`, after each green merge | staging |
| `stable` | `release.yml` | prod |

1. Merge to `main`. After canonical `ci` passes, `publish-images.yml` pushes the archives CI verified (no
   rebuild) as `sha-<commit>` and `main`. Staging updates itself within about 10 minutes.
2. Release: Actions → **release** moves `stable` to the `sha-<commit>` images of current `main`, or of the
   commit you enter (an older commit is a rollback). Pushing a `v*` tag releases that commit. On weekdays at
   09:00 UTC it releases by itself when every commit since the last release came from Renovate and CI on it is
   green. It only re-tags existing images, so prod gets the exact bytes staging ran, and it marks the released
   commit with the git tag `stable`. Prod follows within about 5 minutes.

There is no separate approval step: CI, the publish checks and the server's health checks with automatic
rollback are the gates.

Before every prod deploy the server dumps the Postgres database (`_snapshots/`, last 3 kept), then waits for
the healthchecks and rolls back automatically if they fail.

## Edge and origin protection

All traffic reaches the server through Cloudflare Tunnels; the server publishes no web ports. Traefik admits only
requests from the tunnel (`cloudflare-only@file`), so the Authenticated Origin Pull (AOP) client certificate in
[platform-origin-authentication.md](platform-origin-authentication.md) is no longer used in production. The
`ops/traefik/*` files and the compose files under `apps/*/` in this repository describe the earlier setup and
local runs; the deployed definitions are in Optidigi/infra.
