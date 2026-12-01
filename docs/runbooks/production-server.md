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

1. Merge to `main`. After canonical `ci` passes, `staging-images.yml` copies the verified archives to
   `ghcr.io/optidigi/siteinabox-<image>-staging`, and staging updates itself within about 10 minutes.
2. Publish for production as before: `publish-image` with owner approval.
3. Promote: Optidigi/infra → Actions → **promote** → `siteinabox-cms` (and/or `-renderer`, `-landing`).
   Promote pins prod to the **approved published** image whose content is identical to what staging runs, and
   refuses if it isn't published yet. Rollback: Actions → **rollback**.

Before every prod deploy the server dumps the Postgres database (`_snapshots/`, last 3 kept), then waits for
the healthchecks and rolls back automatically if they fail.

## Edge and origin protection

All traffic reaches the server through Cloudflare Tunnels; the server publishes no web ports. Traefik admits only
requests from the tunnel (`cloudflare-only@file`), so the Authenticated Origin Pull (AOP) client certificate in
[platform-origin-authentication.md](platform-origin-authentication.md) is no longer used in production. The
`ops/traefik/*` files and the compose files under `apps/*/` in this repository describe the earlier setup and
local runs; the deployed definitions are in Optidigi/infra.
