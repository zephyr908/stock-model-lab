#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PREFIX="$(cd "$HERE/.." && pwd)"
CONF_DIR=/etc/nginx/sites-enabled
STAMP="$(date +%Y%m%d%H%M%S)"

command -v node >/dev/null || { echo "INSTALL_FAIL node not found"; exit 1; }
command -v nginx >/dev/null || { echo "INSTALL_FAIL nginx not found"; exit 1; }
[ -f "$PREFIX/lab-query.html" ] || { echo "INSTALL_FAIL static assets missing at $PREFIX"; exit 1; }

CONF=""
for f in "$CONF_DIR"/*; do
  [ -f "$f" ] || continue
  grep -q 'server[[:space:]]*{' "$f" || continue
  if [ -z "$CONF" ]; then CONF="$f"; fi
  if grep -qiE 'qw-ams|tg668' "$f"; then CONF="$f"; break; fi
done
[ -n "$CONF" ] || { echo "INSTALL_FAIL nginx server block not found"; exit 1; }

if ! grep -q 'location /lab/' "$CONF"; then
  BAK="$CONF.bak.lab.$STAMP"
  cp -a "$CONF" "$BAK"
  python3 - "$CONF" "$HERE/nginx-lab.conf" <<'PY'
import re, sys
conf, frag = sys.argv[1], sys.argv[2]
s = open(conf, encoding='utf-8').read()
add = open(frag, encoding='utf-8').read()
m = re.search(r'server\s*\{', s)
if not m:
    raise SystemExit('no server block')
j = m.end()
s = s[:j] + '\n' + add + s[j:]
open(conf, 'w', encoding='utf-8').write(s)
PY
  if ! nginx -t >/dev/null 2>&1; then
    cp -a "$BAK" "$CONF"
    echo "INSTALL_FAIL nginx -t failed, restored $BAK"
    exit 1
  fi
  echo "NGINX_LOCATION_ADDED $CONF (backup $BAK)"
else
  echo "NGINX_LOCATION_EXISTS"
fi

if [ -f /etc/systemd/system/stock-model-lab.service ]; then
  cp -a "$HERE/stock-model-lab.service" /etc/systemd/system/stock-model-lab.service
  systemctl daemon-reload
  systemctl restart stock-model-lab
else
  cp -a "$HERE/stock-model-lab.service" /etc/systemd/system/stock-model-lab.service
  systemctl daemon-reload
  systemctl enable --now stock-model-lab
fi
systemctl is-active --quiet stock-model-lab || { echo "INSTALL_FAIL service not active"; exit 1; }
cp -a "$HERE/lab-sync.service" "$HERE/lab-sync.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now lab-sync.timer
systemctl is-active --quiet lab-sync.timer || { echo "INSTALL_FAIL sync timer not active"; exit 1; }
nginx -t >/dev/null 2>&1 && systemctl reload nginx
curl -fsS http://127.0.0.1:8791/api/health
echo
echo "INSTALL_OK http://<your-domain>/lab/"
