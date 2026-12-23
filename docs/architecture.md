# Architecture

## Overview

```
                         Droplet (Ubuntu 24.04)
 encoder ─SRT─▶ ┌──────────────────────────────────────────────────────┐ ─SRT─▶ decoder
                │ srtlab-in  (tsp: srt input → continuity → analyze)   │
                │      │ UDP 127.0.0.1:5000                            │
                │ srtlab-out (tsp: ip input → srt output)              │
                │                                                      │
                │ netem queues on eth0 (egress) and ifb0 (ingress)     │
                │                                                      │
                │ srtlab-api (aiohttp, 127.0.0.1:8000) ◀── Caddy :443 ─┼── browser
                └──────────────────────────────────────────────────────┘
```

- **Two SRT legs.** Each leg is a [TSDuck](https://tsduck.io) `tsp` process run by a systemd
  service. The input leg receives SRT from the encoder and passes the TS to the output leg over
  local UDP. The output leg sends it to the decoder over SRT. Either leg can be a caller or a
  listener.
- **Impairments are applied in the kernel** with netem, not in the media path, so SRT sees real
  network behaviour: its own retransmissions are delayed and lost too.
- **The control API** changes settings, runs scenarios and streams statistics to the page.
- **Caddy** provides HTTPS, the login, and serves the web page.

## Impairment queues

`srtlab-net` builds the queues at boot and whenever a leg's mode, host or port changes.

- Outgoing packets use a `prio` qdisc on the public interface. Incoming packets are redirected to
  `ifb0`, which has the same `prio` layout.
- Band 4 (netem handle `40:`) is the input leg and band 5 (`50:`) the output leg. Everything else
  uses the first bands, untouched.
- **u32 filters** sort SRT packets into the bands. A listener leg is matched on its local UDP
  port. A caller leg is matched on the remote IP and port (the local port is random).

| Path | Queue |
|---|---|
| `in.media` (encoder → lab) | `ifb0` band 4 |
| `in.return` (lab → encoder ACK/NAK) | public interface band 4 |
| `out.media` (lab → decoder) | public interface band 5 |
| `out.return` (decoder → lab ACK/NAK) | `ifb0` band 5 |

`impair` replaces the netem settings on one path. The API calls it and converts the page's
settings into netem arguments:
- **Burst loss** uses the Gilbert-Elliott model (`loss gemodel p r`), with `r = 100 / burst
  length` and `p = L·r / (100 − L)` for an average loss of `L`%.
- **Jitter without reordering** adds `rate 10gbit`, which makes netem keep packets in order.
- **An outage** is `loss 100%` on both directions of a leg.

## Statistics and stream analysis

- **SRT statistics.** Both `tsp` processes log SRT statistics once a second as JSON lines
  (`--statistics-interval 1000 --json-line=SRTSTATS`). The API follows them with
  `journalctl -f -o json`. The input leg's figures come from `receive`, the output leg's from
  `send`.
- **Peer addresses.** `tsp -v` logs `connected from/to <ip>:<port>` and `... disconnected`. The
  API uses these for the peer address and connection time, including listener legs. It looks up
  reverse DNS once per address.
- **Stream analysis.** The input leg runs TSDuck's `analyze` plugin, which writes a JSON report
  to `/run/srtlab-in/analyze.json` every 5 seconds. The API condenses it into services, PIDs and
  tables.
- **Queue counters** come from `tc -s -j qdisc` once a second.

## Files on the server

| Path | Contents |
|---|---|
| `/etc/srtlab.env` | SRT settings for both legs (`IN_MODE`, `IN_HOST`, `IN_PORT`, `IN_LATENCY`, `IN_PASSPHRASE`, `IN_PBKEYLEN`, and the same with `OUT_`). Mode 600 |
| `/etc/srtlab/web-password` | The web login password |
| `/var/lib/srtlab/state.json` | Impairments, bypass and custom scenarios |
| `/run/srtlab-in/analyze.json` | The latest stream analysis |
| `/opt/srtlab/api/` | `srtlab-api.py` and the built-in `scenarios.json` |
| `/opt/srtlab/web/` | The built web page |
| `/usr/local/sbin/` | `srtlab-run`, `srtlab-net`, `impair`, `srtlab-stats`, `srtlab-info`, `srtlab-inline` |
| `/etc/systemd/system/srtlab-*.service` | `srtlab-net` (oneshot), `srtlab-in`, `srtlab-out`, `srtlab-api` |
| `/etc/caddy/Caddyfile` | HTTPS for `<ip-with-dashes>.sslip.io`, basic auth, `/api/*` proxied to the API |
| `/var/log/cloud-init-output.log` | Output of the startup script and installer |

## Ports

| Port | Use |
|---|---|
| TCP 22 | SSH (keys only) |
| TCP 80 | Let's Encrypt validation and redirect to HTTPS |
| TCP 443 | The web page and API |
| UDP 9000, 9001 | Default SRT listener ports for the input and output legs |
| 127.0.0.1 UDP 5000, TCP 8000 | Internal: TS between the legs, and the API |

## API

The API is under `/api`, behind the same login as the page. Bodies and responses are JSON. The
types are defined in [`web/src/api/types.ts`](../web/src/api/types.ts). Errors return 400 with a
plain-text reason.

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/state` | | `LabState` |
| `PUT /api/config` | `LabConfig` | `LabState` |
| `POST /api/start`, `POST /api/stop` | | `LabState` |
| `PUT /api/bypass` | `{"enabled": true}` | `LabState` |
| `POST /api/outage` | `{"leg": "in", "seconds": 5}` | `LabState` |
| `GET /api/scenarios` | | `Scenario[]` |
| `PUT /api/scenarios/{id}` | `Scenario` | `Scenario[]` |
| `POST /api/scenarios/{id}/run` | | `LabState` |
| `POST /api/scenarios/stop` | | `LabState` |
| `GET /api/stream` | | `StreamInfo` or `null` |
| `GET /api/logs` | | `LogEntry[]` |
| `GET /api/export` | | `ExportBundle` |
| `GET /api/ws` | WebSocket | `ServerMessage` frames |

WebSocket frames are `{"type": "state" | "stats" | "stream" | "log", "data": ...}`. On connect the
server sends the current state and stream. After that it sends `stats` every second, `stream`
every 5 seconds, `state` on every change, and `log` for each log line.

Example from the command line, on the Droplet:

```bash
curl -s 127.0.0.1:8000/api/stream | python3 -m json.tool
```

or from anywhere:

```bash
curl -u admin:PASSWORD https://203-0-113-10.sslip.io/api/state
```

The API validates every value before use. For example, hosts must match `^[A-Za-z0-9.-]+$`, and
listeners may not use ports 22, 80, 443, 5000 or 8000. Commands are run without a shell.
