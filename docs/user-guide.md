# User guide

## The page

The top of the page shows the signal chain: **SRT Input**, **Impairment** and **SRT Output**.
Each block shows its mode, live rate and connection state. Click a block to open its settings
under the **Configuration** tab.

- **Start / Stop** (top right) starts or stops both SRT legs.
- **Bypass impairment** suspends every impairment without losing the settings.
- **Apply configuration** sends your changes. Until you apply them they show as
  **Unsaved changes**, and **Discard** throws them away.
- **Export JSON** downloads the current state, stream information, the last hour of statistics
  and the logs.

## SRT input and output

| Setting | Notes |
|---|---|
| Mode | **Listener**: the device calls the lab. **Caller**: the lab calls the device, which must be a listener |
| Address and port | The device's address in caller mode; the lab's UDP port in listener mode (default 9000 in, 9001 out) |
| Latency | SRT uses the higher of the two ends' values. The negotiated value is shown under the field |
| Passphrase | Empty for no encryption, otherwise 10 to 79 characters. It must match the device |
| Key length | Set by the sender, so only the output leg has it; the input follows the encoder |

Applying a change to a leg restarts that leg, so its device reconnects.

**Rule of thumb:** SRT recovers lost packets only if the latency is at least 3 to 4 times the
round trip. The **Statistics** tab shows this ratio and turns it red below 3.

## Impairments

Pick the **leg** (encoder or decoder side) and the **direction**:
- **Media** is the video direction.
- **Return** is SRT's ACK/NAK path back to the sender.

Each of the four paths has its own settings.

| Setting | What it does |
|---|---|
| Network profile | Loads a preset (see below). Editing any value makes it "Custom" |
| Packet loss | Percentage of packets dropped. Distribution **Random**, or **Burst** with a mean burst length in packets |
| Delay | Fixed one-way delay added to this path |
| Jitter | Random variation around the delay. Packets stay in order unless **Jitter may reorder packets** is on |
| Duplication, Reordering, Corruption | Under **Advanced settings** |
| Bandwidth limit | Under **Advanced settings**. Caps the path in Mbps. Below the stream rate the queue fills, latency grows and the picture breaks |
| Outage | Under **Advanced settings**. **Trigger outage** drops everything on the leg, both directions, for the chosen seconds, then restores |

Jitter that reorders packets makes SRT report many "lost" packets that are then recovered
(64% at 50 ± 20 ms in testing). Leave reordering off unless you want to test that on purpose.

### Presets

| Preset | Delay | Jitter | Loss |
|---|---|---|---|
| Good internet | 20 ms | 3 ms | 0.1% |
| Busy broadband | 40 ms | 10 ms | 1% |
| 4G / 5G mobile | 60 ms | 25 ms | 2%, bursts of 6 |
| Long-haul transit | 150 ms | 5 ms | 0.5% |
| GEO satellite | 300 ms | 10 ms | 0.5% |
| Congested uplink | 30 ms | 15 ms | 5%, bursts of 10 |

## Scenarios

Scenarios change impairments step by step on a timer and record each step's average round trip,
loss, retransmissions and unrecovered packets. When a scenario ends or is stopped, the previous
settings come back.

| Scenario | What it does | Length |
|---|---|---|
| Loss ladder | Random loss on the encoder leg, rising from 0.5% to 10% | 2.5 min |
| Latency vs RTT | 2% loss with rising delay, to find where SRT stops recovering | about 2 min |
| Burst loss | About 4% average loss in bursts of 2, 4, 8 and 16 packets | about 2 min |
| Outage recovery | Total loss for 2 s, then 8 s (beyond SRT's 5 s timeout) | about 1 min |

To make your own, click **New / edit**, then **Load selected as template**, edit the JSON and
click **Save scenario** (built-in scenarios load with an id ending in `-copy`). Each
step has a `label`, a `target` (`in.media`, `in.return`, `out.media` or `out.return`), an
`impairment` (any of the fields above, for example `{"lossPct": 2, "delayMs": 100}`) and a
duration in `seconds`. Custom scenarios are kept across restarts and upgrades.

## Statistics

For each leg:

| Field | Meaning |
|---|---|
| Rate | Current bitrate |
| Round trip | Measured by SRT between the lab and that device |
| Negotiated latency | The latency both ends agreed on |
| Lost | Packets SRT noticed were missing (most are then recovered) |
| Retransmitted | Packets sent again to fill gaps |
| Unrecovered | Packets that never arrived in time. These cause visible errors |

The **Impairment queues** table shows packets passed, packets dropped by the impairment (this
includes deliberate loss) and packets currently queued, for each of the four paths.

## Stream

An analysis of the transport stream arriving from the encoder, refreshed every 5 seconds:

- **Connections:** the encoder's and decoder's actual addresses, their reverse DNS names, and
  when the current connection started.
- **Summary:**
  - SPTS (one service) or MPTS (several)
  - TS ID and network ID
  - total bitrate and number of PIDs
  - whether anything is scrambled
  - continuity (CC) and transport (TEI) errors in the last 5 seconds
- **Services:** name, provider, service type, PMT and PCR PIDs, and bitrate.
- **PIDs:** every PID with its type, codec details (for example resolution and profile),
  language, service, continuity errors and bitrate. The PID carrying the clock is marked PCR.
- **PSI/SI tables:** each table's PID, version and how often it repeats.

Continuity errors here mean SRT failed to recover packets before passing them on.

## Logs

Messages from both SRT legs, the impairment engine, scenarios and the API, newest last. They
include connect and disconnect events and continuity errors. **Download** saves them as a file;
**Clear view** only clears what the page shows.

## SSH commands

Log in as `root` for these:

| Command | Use |
|---|---|
| `srtlab-info` | Web address, password, and each leg's mode and passphrase |
| `srtlab-stats` | One line per leg every 5 seconds: rate, round trip, lost, retransmitted, unrecovered |
| `impair in loss 2%` | Set netem settings directly on a path (`in` or `out`, add `--back` for the return path) |
| `impair in off` / `impair clear` | Remove one path's settings, or all of them |
| `impair show` | Current settings and packet counts |
| `srtlab-inline HOST PORT` | Switch the input leg to calling the encoder (asks for the passphrase); `srtlab-inline off` reverts |
| `journalctl -u srtlab-in -u srtlab-out -f` | The SRT legs' logs |

The web page does not see changes made with `impair`, and overwrites them the next time you
apply impairments from the page.
