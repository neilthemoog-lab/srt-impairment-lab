#!/usr/bin/env python3
"""SRT lab control API: REST under /api, live feed on /api/ws.

Listens on 127.0.0.1 only; Caddy adds HTTPS and the login in front of it.
SRT settings live in /etc/srtlab.env (shared with srtlab-run and srtlab-net).
Impairments, bypass and custom scenarios live in STATE_FILE.
The message formats match web/src/api/types.ts.
"""
import asyncio
import copy
import json
import os
import re
import shlex
import socket
import subprocess
import time
from collections import deque

from aiohttp import web

ENV_FILE = "/etc/srtlab.env"
STATE_FILE = "/var/lib/srtlab/state.json"
SCENARIO_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scenarios.json")
IMPAIR = "/usr/local/sbin/impair"
TARGETS = ("in.media", "in.return", "out.media", "out.return")
LEGS = ("in", "out")
HISTORY = 3600
MAX_LOGS = 1000
LOG_LINES_PER_SEC = 20
STALE_S = 3.0
ANALYZE_FILE = "/run/srtlab-in/analyze.json"
ANALYZE_STALE_S = 15.0
CONNECT_RE = re.compile(r"connected (?:from|to) (\S+):(\d+)")
TABLE_NAMES = {0x00: "PAT", 0x01: "CAT", 0x02: "PMT", 0x40: "NIT", 0x41: "NIT (other)", 0x42: "SDT",
               0x46: "SDT (other)", 0x4A: "BAT", 0x4E: "EIT p/f", 0x4F: "EIT p/f (other)", 0x70: "TDT",
               0x73: "TOT", 0xC7: "ATSC MGT", 0xC8: "ATSC TVCT", 0xFC: "SCTE 35"}

CLEAN = {
    "profile": "clean", "lossPct": 0, "lossModel": "random", "burstLen": 4, "delayMs": 0,
    "jitterMs": 0, "jitterReorder": False, "duplicatePct": 0, "reorderPct": 0, "corruptPct": 0,
    "rateMbps": None,
}
DISCONNECTED = {
    "connected": False, "peer": None, "peerName": None, "connectedSince": None, "rateMbps": 0, "rttMs": 0,
    "packets": 0, "lost": 0, "retrans": 0, "unrecovered": 0, "negotiatedLatencyMs": None,
}


class Bad(Exception):
    """Invalid request; reported to the client as 400."""


def now_ms():
    return int(time.time() * 1000)


async def run(*cmd):
    p = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    out, err = await p.communicate()
    if p.returncode:
        raise RuntimeError(f"{' '.join(cmd)}: {err.decode().strip() or p.returncode}")
    return out.decode()


# ---------------- settings files ----------------

def read_env():
    out = subprocess.run(["bash", "-c", f"set -a; . {ENV_FILE}; env -0"], capture_output=True, check=True).stdout
    env = dict(x.split("=", 1) for x in out.decode().split("\0") if "=" in x)

    def endpoint(p, port):
        return {
            "mode": "caller" if env.get(f"{p}_MODE") == "caller" else "listener",
            "host": env.get(f"{p}_HOST", ""),
            "port": int(env.get(f"{p}_PORT") or port),
            "latencyMs": int(env.get(f"{p}_LATENCY") or 500),
            "passphrase": env.get(f"{p}_PASSPHRASE", ""),
            "pbkeylen": int(env.get(f"{p}_PBKEYLEN") or 16),
        }

    return {"input": endpoint("IN", 9000), "output": endpoint("OUT", 9001)}


def write_env(eps):
    lines = ["# Written by the web UI. To edit by hand: systemctl restart srtlab-net srtlab-in srtlab-out srtlab-api"]
    for p, e in (("IN", eps["input"]), ("OUT", eps["output"])):
        vals = {"MODE": e["mode"], "HOST": e["host"], "PORT": e["port"], "LATENCY": e["latencyMs"],
                "PASSPHRASE": e["passphrase"], "PBKEYLEN": e["pbkeylen"]}
        lines += [f"{p}_{k}={shlex.quote(str(v))}" for k, v in vals.items()]
    tmp = ENV_FILE + ".tmp"
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write("\n".join(lines) + "\n")
    os.replace(tmp, ENV_FILE)


# ---------------- validation ----------------

HOST_RE = re.compile(r"^[A-Za-z0-9.-]{1,253}$")
ID_RE = re.compile(r"^[a-z0-9-]{1,40}$")


def num(v, lo, hi, name, integer=False):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise Bad(f"{name} must be a number")
    if not lo <= v <= hi:
        raise Bad(f"{name} must be between {lo} and {hi}")
    return int(v) if integer else float(v)


def check_endpoint(e, name):
    if not isinstance(e, dict):
        raise Bad(f"{name} is missing")
    mode = e.get("mode")
    if mode not in ("listener", "caller"):
        raise Bad(f"{name}: mode must be listener or caller")
    host = str(e.get("host", "")).strip()
    if (mode == "caller" or host) and not HOST_RE.match(host):
        raise Bad(f"{name}: a valid address is needed in caller mode")
    pw = e.get("passphrase", "")
    if not isinstance(pw, str) or (pw and not 10 <= len(pw) <= 79) or any(c in pw for c in "\r\n\0"):
        raise Bad(f"{name}: the passphrase must be empty or 10 to 79 characters")
    if e.get("pbkeylen", 16) not in (16, 24, 32):
        raise Bad(f"{name}: key length must be 16, 24 or 32")
    return {
        "mode": mode, "host": host,
        "port": num(e.get("port"), 1, 65535, f"{name} port", True),
        "latencyMs": num(e.get("latencyMs"), 20, 8000, f"{name} latency", True),
        "passphrase": pw, "pbkeylen": e.get("pbkeylen", 16),
    }


def check_impairment(i, name):
    if not isinstance(i, dict):
        raise Bad(f"{name} is missing")
    i = {**CLEAN, **i}
    if i["lossModel"] not in ("random", "burst"):
        raise Bad(f"{name}: loss distribution must be random or burst")
    if not isinstance(i["jitterReorder"], bool):
        raise Bad(f"{name}: jitterReorder must be true or false")
    rate = i["rateMbps"]
    return {
        "profile": str(i["profile"])[:40],
        "lossPct": num(i["lossPct"], 0, 100, f"{name} loss"),
        "lossModel": i["lossModel"],
        "burstLen": num(i["burstLen"], 1, 1000, f"{name} burst length"),
        "delayMs": num(i["delayMs"], 0, 10000, f"{name} delay"),
        "jitterMs": num(i["jitterMs"], 0, 5000, f"{name} jitter"),
        "jitterReorder": i["jitterReorder"],
        "duplicatePct": num(i["duplicatePct"], 0, 100, f"{name} duplication"),
        "reorderPct": num(i["reorderPct"], 0, 100, f"{name} reordering"),
        "corruptPct": num(i["corruptPct"], 0, 100, f"{name} corruption"),
        "rateMbps": None if rate is None else num(rate, 0.01, 10000, f"{name} bandwidth limit"),
    }


def check_scenario(s):
    if not isinstance(s, dict) or not ID_RE.match(str(s.get("id", ""))):
        raise Bad("Scenario id must be 1 to 40 characters: a-z, 0-9 and -")
    name = str(s.get("name", "")).strip()[:80]
    steps = s.get("steps")
    if not name or not isinstance(steps, list) or not 1 <= len(steps) <= 100:
        raise Bad("Scenario needs a name and 1 to 100 steps")
    out = []
    for n, st in enumerate(steps, 1):
        if not isinstance(st, dict) or st.get("target") not in TARGETS:
            raise Bad(f"Step {n}: target must be one of {', '.join(TARGETS)}")
        imp = st.get("impairment", {})
        if not isinstance(imp, dict):
            raise Bad(f"Step {n}: impairment must be an object")
        check_impairment(imp, f"Step {n}")
        out.append({"label": str(st.get("label", f"Step {n}"))[:80], "target": st["target"], "impairment": imp,
                    "seconds": num(st.get("seconds"), 1, 3600, f"Step {n} seconds", True)})
    return {"id": s["id"], "name": name, "description": str(s.get("description", ""))[:300], "builtIn": False, "steps": out}


# ---------------- impairment -> netem ----------------

def g(v):
    return f"{v:g}"


def netem_args(i):
    a = []
    delay, jit = i["delayMs"], i["jitterMs"]
    if i["reorderPct"] > 0 and delay <= 0:
        delay = 10  # netem only reorders when the other packets are delayed
    if delay > 0 or jit > 0:
        a += ["delay", f"{g(delay)}ms"] + ([f"{g(jit)}ms"] if jit > 0 else [])
    loss = i["lossPct"]
    if loss > 0:
        r = 100 / i["burstLen"]
        p = loss * r / (100 - loss) if loss < 100 else 101
        if i["lossModel"] == "burst" and p <= 100:
            a += ["loss", "gemodel", f"{p:.4f}%", f"{r:.4f}%"]
        else:
            a += ["loss", f"{g(loss)}%"]
    if i["duplicatePct"] > 0:
        a += ["duplicate", f"{g(i['duplicatePct'])}%"]
    if i["reorderPct"] > 0:
        a += ["reorder", f"{g(i['reorderPct'])}%"]
    if i["corruptPct"] > 0:
        a += ["corrupt", f"{g(i['corruptPct'])}%"]
    if i["rateMbps"] is not None:
        a += ["rate", f"{g(i['rateMbps'])}mbit"]
    elif jit > 0 and not i["jitterReorder"]:
        # with a rate set, netem never sends a packet before the one ahead of it
        a += ["rate", "10gbit"]
    return a


def describe(i):
    return " ".join(netem_args(i)) or "none"


# ---------------- TSDuck analyze report -> stream info ----------------

def mbps(bps):
    return round((bps or 0) / 1e6, 3)


def stream_info(a, t):
    """Condenses a `tsp -P analyze --json` report into the StreamInfo shape in types.ts."""
    ts = a.get("ts", {})
    pcr_pids = set()
    services = []
    for s in a.get("services", []):
        if s.get("pcr-pid") is not None:
            pcr_pids.add(s["pcr-pid"])
        services.append({
            "id": s.get("id"), "name": s.get("name", ""), "provider": s.get("provider", ""),
            "typeName": s.get("type-name", ""), "bitrateMbps": mbps(s.get("bitrate")),
            "pmtPid": s.get("pmt-pid"), "pcrPid": s.get("pcr-pid"), "scrambled": bool(s.get("is-scrambled")),
            "pids": s.get("pids", []),
        })
    pids = []
    for p in a.get("pids", []):
        kind = ("video" if p.get("video") else "audio" if p.get("audio") else "ecm" if p.get("ecm") else
                "emm" if p.get("emm") else "psi" if p.get("pmt") or p.get("global") else "data")
        pk = p.get("packets", {})
        pids.append({
            "pid": p.get("id"), "kind": kind, "description": p.get("description", ""),
            "bitrateMbps": mbps(p.get("bitrate")), "language": p.get("language"),
            "scrambled": bool(p.get("is-scrambled")), "discontinuities": pk.get("discontinuities", 0),
            "pcr": p.get("id") in pcr_pids or pk.get("pcr", 0) > 0, "services": p.get("services", []),
        })
    tables = [{
        "pid": x.get("pid"), "tid": x.get("tid"), "name": TABLE_NAMES.get(x.get("tid"), f"Table 0x{x.get('tid', 0):02X}"),
        "repetitionMs": x.get("repetition-ms"), "version": x.get("last-version"),
    } for x in a.get("tables", [])]
    onid = next((s.get("original-network-id") for s in a.get("services", []) if s.get("original-network-id") is not None), None)
    pk = ts.get("packets", {})
    return {
        "t": t, "intervalS": ts.get("duration", 0), "tsId": ts.get("id"), "networkId": onid,
        "kind": "MPTS" if len(services) > 1 else "SPTS", "bitrateMbps": mbps(ts.get("bitrate")),
        "transportErrors": pk.get("transport-errors", 0), "invalidSyncs": pk.get("invalid-syncs", 0),
        "services": services, "pids": pids, "tables": tables,
    }


# ---------------- the lab ----------------

class Lab:
    def __init__(self):
        st = {}
        if os.path.exists(STATE_FILE):
            with open(STATE_FILE) as f:
                st = json.load(f)
        self.impairments = {k: check_impairment(st.get("impairments", {}).get(k, CLEAN), k) for k in TARGETS}
        self.bypass = bool(st.get("bypass", False))
        self.custom = st.get("scenarios", [])
        with open(SCENARIO_FILE) as f:
            self.builtin = json.load(f)
        ids = {b["id"] for b in self.builtin}
        self.custom = [s for s in self.custom if s.get("id") not in ids]
        self.endpoints = read_env()
        self.running = False
        self.outage_until = {}
        self.scenario = None
        self.scenario_task = None
        self.scenario_base = None
        self.step_acc = None
        self.latest = {leg: None for leg in LEGS}
        self.pending = {leg: [] for leg in LEGS}
        self.peers = {leg: None for leg in LEGS}  # (ip, port, connected epoch ms)
        self.peer_names = {}
        self.stream = None
        self.stream_mtime = 0.0
        self.journal = None
        self.queues = {k: {"sentPackets": 0, "dropped": 0, "backlog": 0} for k in TARGETS}
        self.history = deque(maxlen=HISTORY)
        self.logs = deque(maxlen=MAX_LOGS)
        self.log_budget = {}
        self.clients = set()
        self.lock = asyncio.Lock()
        self.dev = subprocess.run(["bash", "-c", "ip -4 route show default | awk '{print $5; exit}'"],
                                  capture_output=True, text=True).stdout.strip()

    # ----- state -----

    def state(self):
        return {
            "running": self.running,
            "bypass": self.bypass,
            "config": {**copy.deepcopy(self.endpoints), "impairments": copy.deepcopy(self.impairments)},
            "outageUntil": {k: v for k, v in self.outage_until.items() if v > now_ms()},
            "scenario": copy.deepcopy(self.scenario),
        }

    def save(self):
        imps = {**self.impairments, **(self.scenario_base or {})}
        os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump({"impairments": imps, "bypass": self.bypass, "scenarios": self.custom}, f, indent=1)
        os.replace(tmp, STATE_FILE)

    def scenarios(self):
        return self.builtin + self.custom

    def scenario_active(self):
        return self.scenario is not None and not self.scenario["finished"]

    # ----- live feed -----

    def emit(self, kind, data):
        if not self.clients:
            return
        text = json.dumps({"type": kind, "data": data})
        for ws in list(self.clients):
            if ws.closed:
                self.clients.discard(ws)
            else:
                asyncio.ensure_future(ws.send_str(text))

    def push_state(self):
        s = self.state()
        self.emit("state", s)
        return s

    def log(self, level, source, message):
        sec = int(time.time())
        used = self.log_budget.get(source, (sec, 0))
        used = (sec, used[1] + 1) if used[0] == sec else (sec, 1)
        self.log_budget[source] = used
        if used[1] > LOG_LINES_PER_SEC:
            if used[1] == LOG_LINES_PER_SEC + 1:
                message, level = f"More than {LOG_LINES_PER_SEC} lines this second; skipping the rest", "warn"
            else:
                return
        e = {"t": now_ms(), "level": level, "source": source, "message": message}
        self.logs.append(e)
        self.emit("log", e)

    # ----- applying impairments -----

    async def apply_target(self, k):
        leg, d = k.split(".")
        if self.outage_until.get(leg, 0) > now_ms():
            args = ["loss", "100%"]
        elif self.bypass:
            args = []
        else:
            args = netem_args(self.impairments[k])
        await run(IMPAIR, leg, *(["--back"] if d == "return" else []), *(args or ["off"]))

    async def apply_all(self):
        for k in TARGETS:
            await self.apply_target(k)

    async def refresh_running(self):
        p = await asyncio.create_subprocess_exec("systemctl", "is-active", "--quiet", "srtlab-in", "srtlab-out")
        running = await p.wait() == 0
        if running != self.running:
            self.running = running
            self.push_state()

    # ----- operations -----

    async def set_config(self, body):
        if self.scenario_active():
            raise Bad("Stop the scenario before changing the configuration")
        if not isinstance(body, dict):
            raise Bad("Expected a configuration object")
        new = {"input": check_endpoint(body.get("input"), "Input"), "output": check_endpoint(body.get("output"), "Output")}
        imps = body.get("impairments")
        if not isinstance(imps, dict):
            raise Bad("impairments is missing")
        imps = {k: check_impairment(imps.get(k), k) for k in TARGETS}
        i, o = new["input"], new["output"]
        if i["mode"] == o["mode"] == "listener" and i["port"] == o["port"]:
            raise Bad("The input and output legs cannot listen on the same port")
        for e in (i, o):
            if e["mode"] == "listener" and e["port"] in (22, 80, 443, 5000, 8000):
                raise Bad(f"Port {e['port']} is used by the lab itself")

        async with self.lock:
            old = self.endpoints
            rebuilt = False
            if new != old:
                write_env(new)
                self.endpoints = new
                net = lambda e: (e["mode"], e["host"], e["port"])
                if net(old["input"]) != net(i) or net(old["output"]) != net(o):
                    await run("systemctl", "restart", "srtlab-net")
                    rebuilt = True
                for leg, key in (("in", "input"), ("out", "output")):
                    if old[key] != new[key]:
                        self.log("warn", f"srtlab-{leg}", "SRT settings changed, restarting this leg")
                        if self.running:
                            await run("systemctl", "restart", f"srtlab-{leg}")
            changed = [k for k in TARGETS if imps[k] != self.impairments[k]]
            self.impairments = imps
            for k in TARGETS if rebuilt else changed:
                await self.apply_target(k)
            for k in changed:
                self.log("info", "impair", f"{k}: {describe(imps[k])}")
            self.save()
        return self.push_state()

    async def set_running(self, running):
        await run("systemctl", "start" if running else "stop", "srtlab-in", "srtlab-out")
        self.log("info" if running else "warn", "lab", "Pipeline started" if running else "Pipeline stopped")
        if not running and self.scenario_task:
            self.scenario_task.cancel()
        await self.refresh_running()
        return self.push_state()

    async def set_bypass(self, enabled):
        async with self.lock:
            self.bypass = bool(enabled)
            await self.apply_all()
            self.save()
        self.log("info", "impair", "Bypass on: impairments suspended" if self.bypass else "Bypass off: impairments restored")
        return self.push_state()

    async def outage(self, leg, seconds):
        if leg not in LEGS:
            raise Bad("leg must be in or out")
        seconds = num(seconds, 1, 120, "Outage length", True)
        until = now_ms() + seconds * 1000
        self.outage_until[leg] = until
        async with self.lock:
            for d in ("media", "return"):
                await self.apply_target(f"{leg}.{d}")
        self.log("warn", "impair", f"Outage on the {'encoder' if leg == 'in' else 'decoder'} leg for {seconds} s")

        async def end():
            await asyncio.sleep(seconds)
            if self.outage_until.get(leg) == until:
                del self.outage_until[leg]
                async with self.lock:
                    for d in ("media", "return"):
                        await self.apply_target(f"{leg}.{d}")
                self.log("info", "impair", f"Outage on the {'encoder' if leg == 'in' else 'decoder'} leg ended")
                self.push_state()

        asyncio.ensure_future(end())
        return self.push_state()

    async def save_scenario(self, body):
        s = check_scenario(body)
        if any(b["id"] == s["id"] for b in self.builtin):
            raise Bad("That id belongs to a built-in scenario; choose another")
        self.custom = [x for x in self.custom if x["id"] != s["id"]] + [s]
        self.save()
        self.log("info", "scenario", f'Saved scenario "{s["name"]}"')
        return self.scenarios()

    async def run_scenario(self, sid):
        s = next((x for x in self.scenarios() if x["id"] == sid), None)
        if s is None:
            raise Bad(f"No scenario {sid}")
        if self.scenario_active():
            raise Bad("A scenario is already running")
        if not self.running:
            raise Bad("Start the pipeline first")
        self.scenario = {"scenarioId": s["id"], "name": s["name"], "step": 0, "total": len(s["steps"]),
                         "stepEndsAt": 0, "results": [], "finished": False}
        self.scenario_task = asyncio.ensure_future(self._scenario(s))
        return self.push_state()

    async def _scenario(self, s):
        run_ = self.scenario
        self.scenario_base = {k: copy.deepcopy(self.impairments[k]) for k in {st["target"] for st in s["steps"]}}
        self.log("info", "scenario", f'Running "{s["name"]}" ({len(s["steps"])} steps)')
        cancelled = False
        try:
            for n, st in enumerate(s["steps"]):
                k = st["target"]
                async with self.lock:
                    self.impairments[k] = {**check_impairment(st["impairment"], k), "profile": "custom"}
                    await self.apply_target(k)
                run_["step"], run_["stepEndsAt"] = n, now_ms() + st["seconds"] * 1000
                self.step_acc = {"leg": k.split(".")[0], "rtt": 0.0, "n": 0, "pkts": 0, "lost": 0, "retrans": 0, "unrec": 0}
                self.log("info", "scenario", f"Step {n + 1}/{len(s['steps'])}: {st['label']}")
                self.push_state()
                await asyncio.sleep(st["seconds"])
                a = self.step_acc
                run_["results"].append({
                    "label": st["label"],
                    "rttMs": a["rtt"] / a["n"] if a["n"] else 0,
                    "lostPct": 100 * a["lost"] / a["pkts"] if a["pkts"] else 0,
                    "retrans": a["retrans"], "unrecovered": a["unrec"],
                })
        except asyncio.CancelledError:
            cancelled = True
        except Exception as e:  # noqa: BLE001 - report and restore
            self.log("error", "scenario", f"Scenario failed: {e}")
        async with self.lock:
            self.impairments.update(self.scenario_base)
            self.scenario_base = None
            self.step_acc = None
            await self.apply_all()
        run_["finished"] = True
        self.log("warn" if cancelled else "info", "scenario", f'{"Stopped" if cancelled else "Finished"} "{s["name"]}"')
        self.push_state()

    async def stop_scenario(self):
        if self.scenario_task and not self.scenario_task.done():
            self.scenario_task.cancel()
            try:
                await self.scenario_task
            except asyncio.CancelledError:
                pass
        return self.push_state()

    # ----- statistics -----

    def note_peer(self, leg, m, t):
        c = CONNECT_RE.search(m)
        if c:
            self.peers[leg] = (c[1], int(c[2]), t)
            self.lookup_name(c[1])
        elif m.endswith("disconnected"):
            self.peers[leg] = None

    async def prime_peers(self):
        """Picks up connections made before the API started, from each leg's current run."""
        for leg in LEGS:
            try:
                inv = (await run("systemctl", "show", "-P", "InvocationID", f"srtlab-{leg}")).strip()
                if not inv:
                    continue
                out = await run("journalctl", f"_SYSTEMD_INVOCATION_ID={inv}", "-o", "json", "--no-pager",
                                "--grep", "connected")
            except RuntimeError:
                continue  # nothing logged yet
            for line in out.splitlines():
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if isinstance(e.get("MESSAGE"), str):
                    self.note_peer(leg, e["MESSAGE"].strip(), int(e.get("__REALTIME_TIMESTAMP", 0)) // 1000)

    async def read_journal(self):
        await self.prime_peers()
        while True:
            p = self.journal = await asyncio.create_subprocess_exec(
                "journalctl", "-f", "-n", "0", "-o", "json", "-u", "srtlab-in", "-u", "srtlab-out",
                stdout=asyncio.subprocess.PIPE, limit=1 << 20)
            async for line in p.stdout:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                msg = e.get("MESSAGE")
                if isinstance(msg, list):
                    msg = bytes(msg).decode(errors="replace")
                if not isinstance(msg, str):
                    continue
                unit = e.get("UNIT") or e.get("_SYSTEMD_UNIT", "")
                leg = "in" if unit.startswith("srtlab-in") else "out" if unit.startswith("srtlab-out") else None
                if leg is None:
                    continue
                if "SRTSTATS" in msg:
                    try:
                        s = json.loads(msg.split("SRTSTATS", 1)[1])
                    except ValueError:
                        continue
                    self.latest[leg] = (time.time(), s)
                    self.pending[leg].append(s)
                else:
                    m = msg.strip()
                    self.note_peer(leg, m, now_ms())
                    level = "error" if ("!E:" in m or "Error" in m or "error:" in m) else \
                        "warn" if ("!W:" in m or "continuity" in m or "Failed" in m) else "info"
                    self.log(level, f"srtlab-{leg}", m)
            await p.wait()
            await asyncio.sleep(2)

    def lookup_name(self, ip):
        if ip in self.peer_names:
            return
        self.peer_names[ip] = None

        async def go():
            try:
                name = await asyncio.wait_for(asyncio.get_running_loop().run_in_executor(None, socket.gethostbyaddr, ip), 5)
                self.peer_names[ip] = name[0]
            except (OSError, asyncio.TimeoutError):
                pass

        asyncio.ensure_future(go())

    def leg_stats(self, leg):
        lt = self.latest[leg]
        msgs, self.pending[leg] = self.pending[leg], []
        if not self.running or lt is None or time.time() - lt[0] > STALE_S:
            return dict(DISCONNECTED)
        side = "receive" if leg == "in" else "send"
        s = lt[1]
        ep = self.endpoints["input" if leg == "in" else "output"]
        peer = self.peers[leg]

        def total(key):
            return sum(int(m[side]["interval"].get(key, 0)) for m in msgs)

        return {
            "connected": True,
            "peer": f"{peer[0]}:{peer[1]}" if peer else f"{ep['host']}:{ep['port']}" if ep["mode"] == "caller" else None,
            "peerName": self.peer_names.get(peer[0]) if peer else None,
            "connectedSince": peer[2] if peer else None,
            "rateMbps": s[side]["interval"].get("rate-mbps" if leg == "in" else "send-rate-mbps", 0),
            "rttMs": s["global"]["instant"].get("rtt-ms", 0),
            "packets": total("packets"),
            "lost": total("lost-packets"),
            "retrans": total("retransmitted-packets" if leg == "in" else "retransmit-packets"),
            "unrecovered": total("dropped-packets"),
            "negotiatedLatencyMs": s[side]["instant"].get("delivery-delay-ms"),
        }

    async def read_queues(self):
        where = {("ifb0", "40:"): "in.media", (self.dev, "40:"): "in.return",
                 (self.dev, "50:"): "out.media", ("ifb0", "50:"): "out.return"}
        for dev in (self.dev, "ifb0"):
            try:
                qs = json.loads(await run("tc", "-s", "-j", "qdisc", "show", "dev", dev))
            except (RuntimeError, ValueError):
                continue
            for q in qs:
                k = where.get((dev, q.get("handle")))
                if k:
                    self.queues[k] = {"sentPackets": q.get("packets", 0), "dropped": q.get("drops", 0), "backlog": q.get("qlen", 0)}

    def read_stream(self):
        try:
            mtime = os.stat(ANALYZE_FILE).st_mtime
        except OSError:
            mtime = 0.0
        if mtime and mtime != self.stream_mtime:
            try:
                with open(ANALYZE_FILE) as f:
                    a = json.load(f)
            except ValueError:
                return  # caught mid-write; the next pass reads it
            self.stream_mtime = mtime
            self.stream = stream_info(a, int(mtime * 1000))
            self.emit("stream", self.stream)
        elif self.stream and (not self.running or time.time() - mtime > ANALYZE_STALE_S):
            self.stream = None
            self.emit("stream", None)

    async def sampler(self):
        n = 0
        while True:
            await asyncio.sleep(1)
            n += 1
            if n % 5 == 0:
                await self.refresh_running()
            self.read_stream()
            await self.read_queues()
            legs = {leg: self.leg_stats(leg) for leg in LEGS}
            sample = {"t": now_ms(), "intervalMs": 1000, "legs": legs, "queues": copy.deepcopy(self.queues)}
            self.history.append(sample)
            a = self.step_acc
            if a and legs[a["leg"]]["connected"]:
                x = legs[a["leg"]]
                a["rtt"] += x["rttMs"]; a["n"] += 1; a["pkts"] += x["packets"]
                a["lost"] += x["lost"]; a["retrans"] += x["retrans"]; a["unrec"] += x["unrecovered"]
            self.emit("stats", sample)


# ---------------- HTTP ----------------

lab: Lab


@web.middleware
async def errors(request, handler):
    try:
        return await handler(request)
    except Bad as e:
        return web.Response(status=400, text=str(e))
    except RuntimeError as e:
        lab.log("error", "api", str(e))
        return web.Response(status=500, text=str(e))


async def body(request):
    try:
        return await request.json()
    except ValueError:
        raise Bad("Expected a JSON body") from None


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=30)
    await ws.prepare(request)
    lab.clients.add(ws)
    await ws.send_str(json.dumps({"type": "state", "data": lab.state()}))
    await ws.send_str(json.dumps({"type": "stream", "data": lab.stream}))
    try:
        async for _ in ws:
            pass
    finally:
        lab.clients.discard(ws)
    return ws


def routes():
    j = web.json_response
    r = web.RouteTableDef()

    @r.get("/api/state")
    async def _(req): return j(lab.state())

    @r.put("/api/config")
    async def _(req): return j(await lab.set_config(await body(req)))

    @r.post("/api/start")
    async def _(req): return j(await lab.set_running(True))

    @r.post("/api/stop")
    async def _(req): return j(await lab.set_running(False))

    @r.put("/api/bypass")
    async def _(req): return j(await lab.set_bypass((await body(req)).get("enabled")))

    @r.post("/api/outage")
    async def _(req):
        b = await body(req)
        return j(await lab.outage(b.get("leg"), b.get("seconds")))

    @r.get("/api/scenarios")
    async def _(req): return j(lab.scenarios())

    @r.put("/api/scenarios/{id}")
    async def _(req):
        b = await body(req)
        if b.get("id") != req.match_info["id"]:
            raise Bad("Scenario id does not match the URL")
        return j(await lab.save_scenario(b))

    @r.post("/api/scenarios/stop")
    async def _(req): return j(await lab.stop_scenario())

    @r.post("/api/scenarios/{id}/run")
    async def _(req): return j(await lab.run_scenario(req.match_info["id"]))

    @r.get("/api/logs")
    async def _(req): return j(list(lab.logs))

    @r.get("/api/stream")
    async def _(req): return j(lab.stream)

    @r.get("/api/export")
    async def _(req):
        return j({"exportedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "state": lab.state(),
                  "stream": lab.stream, "stats": list(lab.history), "logs": list(lab.logs)})

    r.get("/api/ws")(ws_handler)
    return r


async def start(app):
    global lab
    lab = Lab()
    await lab.refresh_running()
    await lab.apply_all()
    lab.log("info", "lab", "Control API started")
    app["tasks"] = [asyncio.ensure_future(lab.read_journal()), asyncio.ensure_future(lab.sampler())]


async def stop(app):
    for t in app["tasks"]:
        t.cancel()
    await asyncio.gather(*app["tasks"], return_exceptions=True)
    p = lab.journal
    if p and p.returncode is None:
        p.kill()
        await p.wait()


def main():
    app = web.Application(middlewares=[errors], client_max_size=1 << 20)
    app.add_routes(routes())
    app.on_startup.append(start)
    app.on_cleanup.append(stop)
    web.run_app(app, host="127.0.0.1", port=8000, access_log=None, print=None)


if __name__ == "__main__":
    main()
