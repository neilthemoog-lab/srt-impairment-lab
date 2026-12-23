#!/bin/bash
# Syntax-checks the startup script and the scripts it installs, then dry-runs srtlab-run.
set -u
cd "$(dirname "$0")/.."
bash -n srtlab-startup.sh && echo "startup script: ok"
out=$(mktemp -d)
awk -v out="$out" '
  /^cat > \/usr\/local\/sbin\/[a-z-]+ <<.EOF.$/ { n = split($3, a, "/"); f = out "/" a[n]; next }
  /^EOF$/ { f = ""; next }
  f { print > f }
' srtlab-startup.sh
for f in "$out"/*; do
  if head -1 "$f" | grep -q python; then python3 -m py_compile "$f"; else bash -n "$f"; fi && echo "$(basename "$f"): ok"
done

env=$(mktemp)
sed -e 's#/etc/srtlab.env#'"$env"'#' -e 's#/usr/bin/tsp#echo tsp#' "$out/srtlab-run" > "$out/run"
cat > "$env" <<'E'
PASSPHRASE=abcdefghij0123
PBKEYLEN=16
LATENCY_IN=500
LATENCY_OUT=500
IN_MODE=listener
IN_PORT=9000
OUT_PORT=9001
ENC_HOST=
ENC_PORT=
ENC_PASSPHRASE=
E
echo "--- listener mode"; bash "$out/run" in; bash "$out/run" out
printf '%s=%q\n' IN_MODE caller ENC_HOST enc.example.net ENC_PORT 7001 ENC_PASSPHRASE 'my pass $word' PASSPHRASE 'my pass $word' >> "$env"
echo "--- caller mode, passphrase with a space and a dollar sign"; bash "$out/run" in; bash "$out/run" out
printf '%s=%q\n' ENC_PASSPHRASE '' PASSPHRASE '' >> "$env"
echo "--- caller mode, no encryption"; bash "$out/run" in; bash "$out/run" out
