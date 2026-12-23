# Deploying the lab

Everything is done in the DigitalOcean dashboard, with no API token. Allow about 10 minutes.

## What you need

- A DigitalOcean account with an SSH key added (**Settings**, then **Security**, then **SSH keys**).
- The public address and SRT port of your encoder, and its passphrase if it uses one.
- A decoder that can call an SRT listener, or be called.

## 1. Create the Droplet

**Create**, then **Droplets**:

| Setting | Choose |
|---|---|
| Region | Any. Closer to the encoder and decoder gives a lower round trip |
| Image | Ubuntu 24.04 (LTS) x64. The installer refuses other versions |
| Size | Basic, Regular, 2 GB / 1 CPU for up to about 15 Mbps; 2 CPUs for 40 Mbps |
| Authentication | SSH Key, with your key ticked |
| Advanced Options | Tick **Add Initialization scripts** and paste the whole of [`srtlab-startup.sh`](../srtlab-startup.sh) |
| Tags | `srt-lab`, if you use the firewall below |

Click **Create Droplet** and note its IP address.

The startup script downloads the release from GitHub, checks its SHA-256, and runs
`install.sh`. The installer:
- installs TSDuck, Caddy and Python
- loads the netem and ifb kernel modules
- turns off SSH password login
- generates the web password
- gets an HTTPS certificate
- starts the services

## 2. First login

Wait 3 to 5 minutes, then from PowerShell (or any terminal):

```powershell
ssh -i $HOME\.ssh\YOUR_KEY root@DROPLET_IP
```

The login message looks like this:

```
SRT lab is installed.
  Web UI: https://203-0-113-10.sslip.io   user admin   password Xk3...
  Encoder (caller) -> 203.0.113.10 port 9000   latency 500 ms
      passphrase: none (no encryption)
  Decoder (caller) -> 203.0.113.10 port 9001   latency 500 ms
      passphrase: none (no encryption)
Commands: impair | srtlab-stats | srtlab-inline | srtlab-info
```

Run `srtlab-info` to see it again. If it doesn't appear, check the install log:

```bash
tail -n 20 /var/log/cloud-init-output.log
```

The last line should be `SRTLAB: ready (0.3.0) https://...`.

## 3. Optional: add a firewall

Cloud Firewalls are free. **Networking**, then **Firewalls**, then **Create Firewall**, name
`srt-lab`. Replace the default inbound rules with:

| Type | Protocol | Ports | Sources | Why |
|---|---|---|---|---|
| SSH | TCP | 22 | Your IP | SSH |
| HTTP | TCP | 80 | All IPv4, All IPv6 | Let's Encrypt must reach this to issue the certificate |
| HTTPS | TCP | 443 | Your IP | The web page |
| Custom | UDP | All ports | Encoder and decoder IPs | SRT, in both directions |

Leave the outbound rules as they are. Under **Apply to Droplets**, enter the tag `srt-lab`, so
every lab Droplet with that tag is covered automatically.

If your own IP address changes, update the SSH and HTTPS rules, or you'll be locked out. Find
your current address at <https://api.ipify.org>.

## 4. Connect the encoder and decoder

Open the web address and log in. A fresh lab starts with both legs as **listeners**: the
encoder calls port 9000, and the decoder calls port 9001.

To insert the lab into an existing link, where the encoder stays a listener and the lab calls it:

1. Click **SRT Input**, choose **Caller**, and enter the encoder's address, port and passphrase.
2. Click **SRT Output** and enter the same passphrase (the decoder then sees the same settings
   as before).
3. Click **Apply configuration**.
4. Point the decoder at `DROPLET_IP` port `9001`.

Both blocks turn **Connected** when the streams flow. The encoder's router must let the Droplet
reach the encoder's SRT port.

## Upgrading

New versions are published as [GitHub releases](https://github.com/neilthemoog-lab/srt-impairment-lab/releases).
On a running lab (replace the version):

```bash
VER=0.3.0
cd /tmp && curl -fsSLO "https://github.com/neilthemoog-lab/srt-impairment-lab/releases/download/v$VER/srtlab-$VER.tar.gz"
tar -xzf "srtlab-$VER.tar.gz" && bash "srtlab-$VER/install.sh"
```

Settings, impairments, custom scenarios and the web password are kept. Both SRT legs restart,
so the stream glitches briefly.

## Changing the web password

```bash
echo -n 'a-new-long-password' > /etc/srtlab/web-password
```

Then re-run the installer as in "Upgrading" above.

## Costs and teardown

- A 2 GB Droplet costs about $12 a month, billed by the hour (about $0.02 an hour).
- Outbound traffic beyond the Droplet's allowance costs $0.01 per GB. The lab sends the stream
  on to the decoder, so at 40 Mbps that is about 18 GB an hour; at 10 Mbps about 4.5 GB an hour.
  The allowance covers most short tests.
- **Destroy** the Droplet when you are done: **Droplets**, the Droplet, then **Destroy**.
  A powered-off Droplet is still billed.
- The firewall and SSH key cost nothing and can stay for next time.

Nothing else is created: no volumes, snapshots, load balancers or reserved IPs.
