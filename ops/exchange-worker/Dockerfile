# syntax=docker/dockerfile:1.29.0@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM ubuntu:24.04@sha256:261d8cb462e9e7dba34577fd5e443220b1d9cc650157958bbab4523a5c5124e2

ENV DEBIAN_FRONTEND=noninteractive \
    POWERSHELL_TELEMETRY_OPTOUT=1 \
    HOME=/home/exchange-worker \
    EXCHANGE_WORKER_LISTEN_URL=http://+:8081/

RUN apt-get update \
 && apt-get upgrade --yes --no-install-recommends \
 && apt-get install --yes --no-install-recommends ca-certificates curl bind9-dnsutils \
 && rm -rf /var/lib/apt/lists/*

ARG POWERSHELL_VERSION=7.6.9
ARG POWERSHELL_DEB_SHA256=491b1a51e257e2ac86af33e3a4dc9aa91adb1b3926a57967af39d9a1ca38dc79
RUN curl --fail --silent --show-error --location \
      "https://github.com/PowerShell/PowerShell/releases/download/v${POWERSHELL_VERSION}/powershell_${POWERSHELL_VERSION}-1.deb_amd64.deb" \
      --output /tmp/powershell.deb \
 && echo "${POWERSHELL_DEB_SHA256}  /tmp/powershell.deb" | sha256sum --check --status \
 && apt-get update \
 && apt-get install --yes --no-install-recommends /tmp/powershell.deb \
 && rm -f /tmp/powershell.deb \
 && rm -rf /var/lib/apt/lists/*

# The Gallery version-search endpoint can fail independently of package download.
# Fetch exact, publisher-hash-reviewed archives and include all module dependencies.
COPY modules.json Install-ExchangeModules.ps1 /tmp/exchange-worker-build/
RUN pwsh -NoLogo -NoProfile -NonInteractive -File /tmp/exchange-worker-build/Install-ExchangeModules.ps1 \
 && rm -rf /tmp/exchange-worker-build \
 && useradd --system --create-home --home-dir /home/exchange-worker --uid 10001 exchange-worker \
 && chown -R exchange-worker:exchange-worker /home/exchange-worker

COPY --chown=exchange-worker:exchange-worker Invoke-ExchangeWorker.ps1 Get-WorkerRuntimeInventory.ps1 /app/
USER exchange-worker
WORKDIR /app
EXPOSE 8081
ENTRYPOINT ["pwsh", "-NoLogo", "-NoProfile", "-NonInteractive", "-File", "/app/Invoke-ExchangeWorker.ps1"]
