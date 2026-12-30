#!/bin/sh
# One previously joined phone over a 1 Mbit/s, ~600 ms RTT path with 5% packet loss.
set -eu
project=nyp-link-check-$$
node=$project-client
network=$project-link
scratch=$(mktemp -d)
cleanup() { docker rm -f "$node" "$network" >/dev/null 2>&1 || :; rm -rf "$scratch"; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cat >"$scratch/Dockerfile" <<'DOCKER'
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends iproute2 && rm -rf /var/lib/apt/lists/*
DOCKER
docker build --quiet -t ssbs-nyp-netem:qa "$scratch" >/dev/null
docker run -d --network none --cap-add NET_ADMIN --name "$network" ssbs-nyp-netem:qa sleep 240 >/dev/null
docker exec "$network" tc qdisc replace dev lo root netem delay 300ms loss 5% rate 1mbit
docker run --name "$node" --network "container:$network" -e NODE_ENV=test "${NYP_TEST_IMAGE:-ssbs-nyp:local-qa}" node --experimental-strip-types scripts/rehearse-impaired.ts
docker exec "$network" tc -s qdisc show dev lo
