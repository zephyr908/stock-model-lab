#!/usr/bin/env bash
set -uo pipefail
REPO=/project/stock-model-lab
cd "$REPO" || exit 0
BEFORE="$(git -c safe.directory='*' rev-parse HEAD 2>/dev/null || echo none)"
git -c safe.directory='*' pull --ff-only --quiet 2>/dev/null || exit 0
AFTER="$(git -c safe.directory='*' rev-parse HEAD 2>/dev/null || echo none)"
[ "$BEFORE" = "$AFTER" ] && exit 0
if git -c safe.directory='*' diff --name-only "$BEFORE" "$AFTER" 2>/dev/null | grep -qE '^deploy/(server\.cjs|stock-model-lab\.service)$'; then
  systemctl restart stock-model-lab 2>/dev/null || true
fi
