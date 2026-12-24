# SRT impairment lab

A cheap, disposable lab for testing how an SRT video link behaves on a bad network. It runs on a
single DigitalOcean Droplet, sits between your encoder and decoder, and adds delay, jitter, loss,
burst loss, reordering, bandwidth limits and outages to either side, at up to about 40 Mbps.

```
 encoder ──SRT──▶ [ lab: input leg ──▶ impairment ──▶ output leg ] ──SRT──▶ decoder
```

You control it from a web page over HTTPS with a password. The page shows live SRT statistics and
an analysis of the MPEG-TS stream, and can run timed test scenarios. Destroy the Droplet when you
are done and nothing is left to pay for.

![Web UI](docs/images/web-ui.png)

## Features

- **Inline or listener on either leg.** The lab can call your encoder (which stays an SRT
  listener) or wait for it to call in; the same choice applies to the decoder. Encryption with
  AES-128/192/256 passphrases is supported.
- **Impairments on all four paths:** encoder to lab, its return path (ACK/NAK), lab to decoder,
  and its return path. These are delay, jitter (with or without reordering), random or burst
  loss, duplication, reordering, corruption, bandwidth limit and timed outages.
- **Presets:** good internet, busy broadband, 4G/5G mobile, long-haul, GEO satellite and
  congested uplink.
- **Timed scenarios:** loss ladder, latency vs RTT, burst loss, outage recovery, and three
  "cliff" tests that find where SRT stops recovering (loss, round trip and burst length) are
  built in. You can write your own in JSON. Each step's results are recorded.
- **Live statistics** for both legs: rate, round trip, negotiated latency, lost, retransmitted
  and unrecovered packets, plus per-queue counters.
- **Stream information:** SPTS or MPTS, service names and providers, PIDs with codec, resolution,
  language and bitrate, continuity errors, and PSI/SI repetition rates. It also shows the
  connected encoder and decoder addresses with reverse DNS and connection time.
- **Logs and JSON export** of the state, stream, statistics and logs.
- **Command-line tools** over SSH for scripting (`impair`, `srtlab-stats`).

## Quick start

1. In DigitalOcean, create an **Ubuntu 24.04** Droplet (Basic, 2 GB; 2 CPUs for 40 Mbps) with
   your SSH key.
2. Under **Advanced Options**, tick **Add Initialization scripts** and paste the contents of
   [`srtlab-startup.sh`](srtlab-startup.sh).
3. After 3 to 5 minutes, SSH in as `root`. The login message shows the web address
   (`https://<ip-with-dashes>.sslip.io`), the user `admin` and the password.
4. Open the page, set up the SRT input and output, and click **Apply configuration**.

The full walkthrough, including the firewall and teardown, is in [docs/deploy.md](docs/deploy.md).

## Documentation

| Guide | Covers |
|---|---|
| [Deploying](docs/deploy.md) | Creating the Droplet, firewall, first login, upgrades, costs and teardown |
| [User guide](docs/user-guide.md) | The web page, impairments, scenarios, statistics, stream info and the SSH commands |
| [Architecture](docs/architecture.md) | How it works, files on the server, and the REST/WebSocket API |
| [Development](docs/development.md) | Running the UI locally, the dev Droplet workflow and making a release |
| [Droplet test sheet](tests/droplet-test-sheet.md) | A manual test plan for checking each impairment on a real link |

## Security

- The startup script contains no secrets. It downloads a release pinned by version and SHA-256.
- SSH password login is turned off on the server; use SSH keys.
- The web page is HTTPS only (Let's Encrypt via [sslip.io](https://sslip.io)) and needs a login.
  The password is generated on the server at install time.
- For extra protection, a DigitalOcean Cloud Firewall can restrict SSH and HTTPS to your own IP
  address (see [docs/deploy.md](docs/deploy.md#3-optional-add-a-firewall)).

## Status

Proof of concept, version 0.3.1. It has been tested with one encoder and decoder at about
10 Mbps on a 1-CPU Droplet. 40 Mbps has not been measured yet.

## Repository layout

```
srtlab-startup.sh   paste into DigitalOcean; installs the pinned release
server/             everything installed on the Droplet
  install.sh        the installer (safe to run again)
  bin/              srtlab-run, srtlab-net, impair, srtlab-stats, srtlab-info, srtlab-inline
  api/              srtlab-api.py, the control API behind the web page
  systemd/          service units
web/                the web page (React, TypeScript, Vite, Tailwind)
tools/              build-release.ps1 and deploy-dev.ps1 (Windows)
tests/              check-server.sh and the Droplet test sheet
docs/               the guides above
```
