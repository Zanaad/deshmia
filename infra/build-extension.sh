#!/usr/bin/env bash
# Out-of-tree build of tlsn-extension into .build/, so vendor/ stays clean (SPEC §20.4)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/.build/tlsn-extension"

rm -rf "$out" && mkdir -p "$out"
git -C "$root/vendor/tlsn-extension" archive HEAD | tar -x -C "$out"
(cd "$out" && npm ci && npm run build)
echo "$out/packages/extension/build"
