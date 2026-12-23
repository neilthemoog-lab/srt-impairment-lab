#!/bin/bash
# Syntax-checks the server scripts and unit-tests the impairment -> netem translation.
set -u
export PYTHONDONTWRITEBYTECODE=1
cd "$(dirname "$0")/../server"
rc=0
for f in install.sh bin/srtlab-net bin/srtlab-run bin/impair bin/srtlab-info bin/srtlab-inline; do
  tr -d '\r' < "$f" | bash -n && echo "$f: ok" || { echo "$f: FAILED"; rc=1; }
done
python3 -m py_compile bin/srtlab-stats && echo "bin/srtlab-stats: ok" || rc=1
python3 -m py_compile api/srtlab-api.py && echo "api/srtlab-api.py: ok" || rc=1

python3 - <<'PY' || rc=1
import importlib.util, sys, types
sys.modules.setdefault("aiohttp", types.SimpleNamespace(web=types.SimpleNamespace(middleware=lambda f: f)))
spec = importlib.util.spec_from_file_location("api", "api/srtlab-api.py")
api = importlib.util.module_from_spec(spec); spec.loader.exec_module(api)
C = api.CLEAN
cases = [
    ({}, ""),
    ({"lossPct": 2}, "loss 2%"),
    ({"delayMs": 100, "jitterMs": 20}, "delay 100ms 20ms rate 10gbit"),
    ({"delayMs": 100, "jitterMs": 20, "jitterReorder": True}, "delay 100ms 20ms"),
    ({"lossPct": 4, "lossModel": "burst", "burstLen": 4}, "loss gemodel 1.0417% 25.0000%"),
    ({"lossPct": 100, "lossModel": "burst"}, "loss 100%"),
    ({"reorderPct": 25}, "delay 10ms reorder 25%"),
    ({"rateMbps": 8, "jitterMs": 5}, "delay 0ms 5ms rate 8mbit"),
    ({"duplicatePct": 1, "corruptPct": 0.5}, "duplicate 1% corrupt 0.5%"),
]
bad = 0
for patch, want in cases:
    got = " ".join(api.netem_args(api.check_impairment({**C, **patch}, "t")))
    ok = got == want
    bad += not ok
    print(("ok  " if ok else "BAD ") + f"{patch} -> {got!r}" + ("" if ok else f" (want {want!r})"))
for bad_input in ({"lossPct": 101}, {"lossModel": "x"}, {"rateMbps": "fast"}, {"jitterReorder": "yes"}):
    try:
        api.check_impairment({**C, **bad_input}, "t"); print(f"BAD accepted {bad_input}"); bad += 1
    except api.Bad as e:
        print(f"ok  rejected {bad_input}: {e}")
for ep in ({"mode": "caller", "host": "", "port": 9000, "latencyMs": 500}, {"mode": "listener", "port": 9000, "latencyMs": 500, "passphrase": "short"},
           {"mode": "caller", "host": "a; rm -rf /", "port": 9000, "latencyMs": 500}):
    try:
        api.check_endpoint(ep, "Input"); print(f"BAD accepted {ep}"); bad += 1
    except api.Bad as e:
        print(f"ok  rejected endpoint: {e}")
sys.exit(1 if bad else 0)
PY
exit $rc
