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
report = {
    "ts": {"id": 1, "bitrate": 10350184, "duration": 5, "packets": {"transport-errors": 0, "invalid-syncs": 0}},
    "services": [{"id": 1, "name": "A", "provider": "P", "pcr-pid": 101, "pmt-pid": 100, "pids": [100, 101], "original-network-id": 65280}],
    "pids": [{"id": 0, "global": True, "description": "PAT"}, {"id": 100, "pmt": True}, {"id": 101, "video": True, "packets": {"discontinuities": 2}}],
    "tables": [{"pid": 0, "tid": 0, "repetition-ms": 250, "last-version": 0}],
}
s = api.stream_info(report, 0)
checks = [s["kind"] == "SPTS", s["bitrateMbps"] == 10.35, s["networkId"] == 65280,
          [p["kind"] for p in s["pids"]] == ["psi", "psi", "video"], s["pids"][2]["pcr"] and s["pids"][2]["discontinuities"] == 2,
          s["tables"][0]["name"] == "PAT",
          api.stream_info({**report, "services": report["services"] * 2}, 0)["kind"] == "MPTS"]
for n, c in enumerate(checks):
    print(("ok  " if c else "BAD ") + f"stream_info check {n}")
    bad += not c
import json
for sc in json.load(open("../web/src/api/scenarios.json")):
    try:
        api.check_scenario(sc); print(f"ok  scenario {sc['id']}")
    except api.Bad as e:
        print(f"BAD scenario {sc['id']}: {e}"); bad += 1
sys.exit(1 if bad else 0)
PY
exit $rc
