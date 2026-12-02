# syntax=docker/dockerfile:1.28.0@sha256:bb22d9815c728170f72750f4e5b0d672e06176142e1d602c7e66c050100b7e5b
# First-party derived candidate; this is not the unchanged vendor image.
FROM golang:1.27.4-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS native-tools
RUN apk add --no-cache git
COPY ops/native-components /native-recipes
RUN sh /native-recipes/build.sh gosu-1.20

FROM postgres:18.6-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b
RUN apk add --no-cache --upgrade 'brotli-libs>=1.2.1-r0' 'krb5-libs>=1.22.3-r0' 'libcurl>=8.23.0-r0' 'libxslt>=1.1.43-r4' 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'
COPY --from=native-tools /out/gosu /usr/local/bin/gosu
COPY --from=native-tools /out/notices/ /usr/local/share/native-notices/gosu/
RUN gosu --version | grep '1.20' \
 && test "$(gosu postgres id -u)" = "$(id -u postgres)"
# ENTRYPOINT, CMD, PGDATA, postgres UID/GID and volume declaration are inherited.
