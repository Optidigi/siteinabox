# syntax=docker/dockerfile:1.28.0@sha256:bb22d9815c728170f72750f4e5b0d672e06176142e1d602c7e66c050100b7e5b
FROM golang:1.27.4-alpine@sha256:0a5f7fe796599ff487605987432e7619ae45beeb2fba4c2ce0b907879932aebf AS native
RUN apk add --no-cache git
COPY ops/cloudflared /recipes
RUN sh /recipes/build.sh

# Reuse the current pinned publisher trust bundle, without shipping Node or its OS.
FROM node:24.22.3-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS certificates

FROM scratch AS runtime
COPY --from=native /out/cloudflared /usr/local/bin/cloudflared
COPY --from=native /out/notices/ /usr/local/share/cloudflared/notices/
COPY --from=native --chown=1000:1000 /out/tmp/ /tmp/
COPY --from=certificates /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
ENV PATH=/usr/local/bin SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt HOME=/tmp
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/cloudflared", "--no-autoupdate"]

FROM runtime AS trust-proof
COPY --from=native /out/Test-Trust /test-trust
RUN ["/test-trust"]

FROM runtime
COPY --from=trust-proof /tmp/trust-proof.json /usr/local/share/cloudflared/trust-proof.json
