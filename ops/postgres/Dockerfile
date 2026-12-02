# syntax=docker/dockerfile:1.29.0@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# First-party derived candidate; this is not the unchanged vendor image.
FROM golang:1.27.4-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS native-tools
RUN apk add --no-cache git
COPY ops/native-components /native-recipes
RUN sh /native-recipes/build.sh gosu-1.20

FROM postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
RUN apk add --no-cache --upgrade 'brotli-libs>=1.2.1-r0' 'krb5-libs>=1.22.3-r0' 'libcurl>=8.23.0-r0' 'libxslt>=1.1.43-r4' 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'
COPY --from=native-tools /out/gosu /usr/local/bin/gosu
COPY --from=native-tools /out/notices/ /usr/local/share/native-notices/gosu/
RUN gosu --version | grep '1.20' \
 && test "$(gosu postgres id -u)" = "$(id -u postgres)"
# ENTRYPOINT, CMD, PGDATA, postgres UID/GID and volume declaration are inherited.
