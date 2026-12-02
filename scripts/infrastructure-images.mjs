import { readFileSync } from "node:fs"

// Reviewed facts Renovate cannot maintain (vendor cloudflared trust facts, the rehearsal baseline,
// BuildKit, the allowed Action list) live in docs/infrastructure-images.json. Renovate-managed base
// images are read from the file that pins them, so a Renovate update needs no second, hand-edited
// copy; the contract test checks that every other copy agrees with these canonical pins.
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8")

export const pinnedBaseImages = {
  node: { file: "apps/cms/Dockerfile", pattern: /^FROM (node:\S+)/m, registry: "docker.io/library/" },
  postgres: { file: "ops/postgres/Dockerfile", pattern: /^FROM (postgres:\S+)/m, registry: "docker.io/library/" },
  nginx: { file: "apps/landing/Dockerfile", pattern: /^ARG NGINX_VERSION=(\S+)/m, registry: "docker.io/library/nginx:" },
  dockerfile: { file: "apps/cms/Dockerfile", pattern: /^# syntax=(\S+)/m, registry: "docker.io/" },
  nativeBuilder: { file: "ops/cloudflared/Dockerfile", pattern: /^FROM (golang:\S+)/m, registry: "docker.io/library/" },
  ciBrowser: { file: ".github/workflows/ci.yml", pattern: /^\s+image: (mcr\.microsoft\.com\/playwright:\S+)/m, registry: "" },
}

export function pinnedImage(name, source = read(pinnedBaseImages[name].file)) {
  const { file, pattern, registry } = pinnedBaseImages[name]
  const reference = registry + (source.match(pattern)?.[1] ?? "")
  const version = reference.match(/:v?(\d+(?:\.\d+)+)(?:-[\w.]+)?@sha256:[a-f0-9]{64}$/)?.[1]
  if (!version) throw new Error("Base image " + name + " is not pinned as <name>:<version>[-variant]@sha256:<digest> in " + file)
  return { version, reference }
}

const reviewed = JSON.parse(read("docs/infrastructure-images.json"))
const pinned = Object.fromEntries(Object.keys(pinnedBaseImages).map((name) => [name, pinnedImage(name)]))

export const infrastructure = {
  ...reviewed,
  images: {
    node: { ...pinned.node, verificationOnly: false },
    postgres: { ...pinned.postgres, verificationOnly: false },
    nginx: { ...pinned.nginx, verificationOnly: false },
    dockerfile: { ...pinned.dockerfile, verificationOnly: false },
    ...reviewed.images,
  },
  nativeBuilder: { ...pinned.nativeBuilder, buildOnly: true, verificationOnly: false },
  ciBrowser: { ...pinned.ciBrowser, verificationOnly: true },
}
