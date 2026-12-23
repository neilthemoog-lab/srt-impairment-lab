#!/bin/bash
# SRT lab, proof of concept. Paste into DigitalOcean "Startup scripts".
# Ubuntu 24.04 x64 only. Contains no secrets.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

TSDUCK_VER=3.46-5001
TSDUCK_DEB=tsduck_${TSDUCK_VER}.ubuntu24_amd64.deb
TSDUCK_SHA=42a973ca3c356e58a342c5b611054026a5676ee1ed1c2465209789eeac406c94

. /etc/os-release
[ "$VERSION_ID" = "24.04" ] || { echo "SRTLAB: needs Ubuntu 24.04, found $VERSION_ID"; exit 1; }

apt-get -o DPkg::Lock::Timeout=300 update
apt-get -o DPkg::Lock::Timeout=300 install -y curl ca-certificates iproute2 python3 openssl kmod
cd /tmp
curl -fsSL --retry 5 -o "$TSDUCK_DEB" "https://github.com/tsduck/tsduck/releases/download/v${TSDUCK_VER}/${TSDUCK_DEB}"
echo "${TSDUCK_SHA}  ${TSDUCK_DEB}" | sha256sum -c -
apt-get -o DPkg::Lock::Timeout=300 install -y "./$TSDUCK_DEB"

# netem and ifb are in the "extra" kernel modules on some Ubuntu images
if ! modprobe sch_netem || ! modprobe ifb numifbs=0; then
  apt-get -o DPkg::Lock::Timeout=300 install -y "linux-modules-extra-$(uname -r)"
  modprobe sch_netem
  modprobe ifb numifbs=0
fi

echo "PasswordAuthentication no" > /etc/ssh/sshd_config.d/00-srtlab.conf
systemctl reload ssh || true

cat > /etc/sysctl.d/90-srtlab.conf <<'EOF'
net.core.rmem_max=26214400
net.core.wmem_max=26214400
EOF
sysctl --system >/dev/null

# Settings. Edit, then: systemctl restart srtlab-net srtlab-in srtlab-out
# IN_MODE=listener: the encoder calls in to IN_PORT.
# IN_MODE=caller:   the lab calls the encoder (a listener) at ENC_HOST:ENC_PORT. Set with srtlab-inline.
# PASSPHRASE is used by the lab's listeners; empty means no encryption.
umask 077
cat > /etc/srtlab.env <<EOF
PASSPHRASE=$(openssl rand -hex 16)
PBKEYLEN=16
LATENCY_IN=500
LATENCY_OUT=500
IN_MODE=listener
IN_PORT=9000
OUT_PORT=9001
ENC_HOST=
ENC_PORT=
ENC_PASSPHRASE=
EOF
umask 022

cat > /usr/local/sbin/srtlab-run <<'EOF'
#!/bin/bash
# srtlab-run in|out: starts one leg from /etc/srtlab.env
set -euo pipefail
. /etc/srtlab.env
stats=(--statistics-interval 5000 --json-line=SRTSTATS)
case "$1" in
  in)
    # the encoder is the sender, so its key length applies
    if [ "$IN_MODE" = caller ]; then
      srt=(--caller "$ENC_HOST:$ENC_PORT"); key=$ENC_PASSPHRASE
    else
      srt=(--listener "$IN_PORT" --multiple); key=$PASSPHRASE
    fi
    crypt=(); [ -z "$key" ] || crypt=(--passphrase "$key")
    exec /usr/bin/tsp --realtime -I srt "${srt[@]}" --latency "$LATENCY_IN" "${crypt[@]}" "${stats[@]}" \
      -P continuity -O ip 127.0.0.1:5000 ;;
  out)
    crypt=(); [ -z "$PASSPHRASE" ] || crypt=(--passphrase "$PASSPHRASE" --pbkeylen "$PBKEYLEN")
    exec /usr/bin/tsp --realtime -I ip 5000 --local-address 127.0.0.1 \
      -O srt --listener "$OUT_PORT" --multiple --latency "$LATENCY_OUT" "${crypt[@]}" "${stats[@]}" ;;
esac
echo "usage: srtlab-run in|out" >&2; exit 1
EOF

cat > /etc/systemd/system/srtlab-in.service <<'EOF'
[Unit]
Description=SRT lab input leg
After=network-online.target srtlab-net.service
Wants=network-online.target
[Service]
ExecStart=/usr/local/sbin/srtlab-run in
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/srtlab-out.service <<'EOF'
[Unit]
Description=SRT lab output leg
After=network-online.target srtlab-net.service
Wants=network-online.target
[Service]
ExecStart=/usr/local/sbin/srtlab-run out
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
EOF

cat > /usr/local/sbin/srtlab-inline <<'EOF'
#!/bin/bash
# srtlab-inline <encoder-address> <port>   the lab calls the encoder; the decoder calls the lab
# srtlab-inline off                        back to the encoder calling the lab
set -euo pipefail
setvar() { sed -i "/^$1=/d" /etc/srtlab.env; printf '%s=%q\n' "$1" "$2" >> /etc/srtlab.env; }
if [ "${1:-}" = off ]; then
  setvar IN_MODE listener
elif [ $# -eq 2 ]; then
  getent ahostsv4 "$1" >/dev/null || { echo "Cannot resolve $1"; exit 1; }
  read -rsp "Encoder SRT passphrase (press Enter if none): " key; echo
  if [ -n "$key" ] && { [ ${#key} -lt 10 ] || [ ${#key} -gt 79 ]; }; then
    echo "An SRT passphrase is 10 to 79 characters"; exit 1
  fi
  setvar IN_MODE caller
  setvar ENC_HOST "$1"
  setvar ENC_PORT "$2"
  setvar ENC_PASSPHRASE "$key"
  # same passphrase for the decoder, so only its address needs changing
  setvar PASSPHRASE "$key"
else
  echo "usage: srtlab-inline <encoder-address> <port> | srtlab-inline off"; exit 1
fi
systemctl restart srtlab-net srtlab-in srtlab-out
/usr/local/sbin/srtlab-info
EOF

# ---------------- impairments ----------------
cat > /usr/local/sbin/srtlab-net <<'EOF'
#!/bin/bash
# Builds the queues. Only the two SRT legs are touched; SSH is never impaired.
set -e
. /etc/srtlab.env
DEV=$(ip -4 route show default | awk '{print $5; exit}')
modprobe sch_netem
modprobe ifb numifbs=0
ip link show ifb0 >/dev/null 2>&1 || ip link add ifb0 type ifb
ip link set ifb0 up
tc qdisc del dev "$DEV" root 2>/dev/null || true
tc qdisc del dev "$DEV" ingress 2>/dev/null || true
tc qdisc del dev ifb0 root 2>/dev/null || true
# bands 4 and 5 are reachable only through the port filters
for d in "$DEV" ifb0; do
  tc qdisc add dev "$d" root handle 1: prio bands 5 priomap 1 2 2 2 1 2 0 0 1 1 1 1 1 1 1 1
  tc qdisc add dev "$d" parent 1:4 handle 40: netem limit 20000
  tc qdisc add dev "$d" parent 1:5 handle 50: netem limit 20000
done
tc qdisc add dev "$DEV" handle ffff: ingress
udp() { d=$1 p=$2; shift 2; tc filter add dev "$d" parent "$p" protocol ip u32 match ip protocol 17 0xff "$@"; }
# leg in, band 4: matched on the encoder's address when the lab is the caller
if [ "$IN_MODE" = caller ]; then
  ENC_IP=$(getent ahostsv4 "$ENC_HOST" | awk '{print $1; exit}')
  [ -n "$ENC_IP" ] || { echo "srtlab-net: cannot resolve $ENC_HOST"; exit 1; }
  to=(match ip dst "$ENC_IP/32" match ip dport "$ENC_PORT" 0xffff)
  from=(match ip src "$ENC_IP/32" match ip sport "$ENC_PORT" 0xffff)
else
  to=(match ip sport "$IN_PORT" 0xffff)
  from=(match ip dport "$IN_PORT" 0xffff)
fi
udp "$DEV" 1: "${to[@]}" flowid 1:4
udp ifb0 1: "${from[@]}" flowid 1:4
udp "$DEV" ffff: "${from[@]}" action mirred egress redirect dev ifb0
# leg out, band 5
udp "$DEV" 1: match ip sport "$OUT_PORT" 0xffff flowid 1:5
udp ifb0 1: match ip dport "$OUT_PORT" 0xffff flowid 1:5
udp "$DEV" ffff: match ip dport "$OUT_PORT" 0xffff action mirred egress redirect dev ifb0
EOF

cat > /usr/local/sbin/impair <<'EOF'
#!/bin/bash
usage() {
  cat <<U
impair in|out [--back] <netem settings>   replace settings on one leg
impair in|out [--back] off                remove them
impair clear                              remove everything
impair show                               settings and packet counts

Default is the video direction. --back is the ACK/NAK return path.
  impair in  loss 2%
  impair out delay 80ms 20ms            (jitter also reorders packets)
  impair out loss gemodel 1% 25%        (burst loss)
  impair in  rate 30mbit
  impair in  loss 100%                  (outage; 'impair in off' restores)
U
  exit 1
}
DEV=$(ip -4 route show default | awk '{print $5; exit}')
case "$1" in
  clear) exec /usr/local/sbin/srtlab-net ;;
  show)
    echo "== towards server (in: video, out: return)"; tc -s qdisc show dev ifb0 | grep -A2 -E "netem (40|50):"
    echo "== from server (out: video, in: return)";   tc -s qdisc show dev "$DEV" | grep -A2 -E "netem (40|50):"
    echo "40: = leg in (encoder), 50: = leg out (decoder)"; exit 0 ;;
  in)  band=4; video=ifb0;   back=$DEV ;;
  out) band=5; video=$DEV;   back=ifb0 ;;
  *) usage ;;
esac
shift
dev=$video
if [ "$1" = "--back" ]; then dev=$back; shift; fi
[ $# -gt 0 ] || usage
[ "$1" = "off" ] && set --
# swap in a plain queue first so no earlier netem setting survives
tc qdisc replace dev "$dev" parent 1:$band pfifo limit 20000
exec tc qdisc replace dev "$dev" parent 1:$band handle ${band}0: netem limit 20000 "$@"
EOF

cat > /usr/local/sbin/srtlab-stats <<'EOF'
#!/usr/bin/env python3
# Live one-line-per-leg view of the SRT statistics.
import json, subprocess
p = subprocess.Popen(["journalctl", "-f", "-n", "0", "-o", "json", "-u", "srtlab-in", "-u", "srtlab-out"],
                     stdout=subprocess.PIPE, text=True)
try:
    for line in p.stdout:
        e = json.loads(line)
        msg, unit = e.get("MESSAGE"), e.get("_SYSTEMD_UNIT", "")
        if not isinstance(msg, str):
            continue
        if "SRTSTATS" not in msg:
            if "continuity" in msg or "rror" in msg:
                print(unit.split(".")[0], msg, flush=True)
            continue
        s = json.loads(msg.split("SRTSTATS", 1)[1])
        rtt = s["global"]["instant"]["rtt-ms"]
        if unit.startswith("srtlab-in"):
            r = s["receive"]["interval"]
            print(f"IN  {r['rate-mbps']:6.1f} Mbps  rtt {rtt:6.1f} ms  lost {r['lost-packets']:5}  "
                  f"retrans {r['retransmitted-packets']:5}  unrecovered {r['dropped-packets']:5}", flush=True)
        else:
            t = s["send"]["interval"]
            print(f"OUT {t['send-rate-mbps']:6.1f} Mbps  rtt {rtt:6.1f} ms  lost {t['lost-packets']:5}  "
                  f"retrans {t['retransmit-packets']:5}  sender-dropped {t['dropped-packets']:5}", flush=True)
except KeyboardInterrupt:
    pass
EOF

cat > /usr/local/sbin/srtlab-info <<'EOF'
#!/bin/bash
. /etc/srtlab.env
IP=$(curl -s --max-time 3 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address)
echo
echo "SRT lab is installed."
if [ "$IN_MODE" = caller ]; then
  echo "  Inline: the lab calls the encoder (listener) at $ENC_HOST:$ENC_PORT   latency ${LATENCY_IN} ms"
  echo "          It must accept UDP $ENC_PORT from $IP."
else
  echo "  Encoder (caller) -> $IP port $IN_PORT   latency ${LATENCY_IN} ms"
fi
echo "  Decoder (caller) -> $IP port $OUT_PORT   latency ${LATENCY_OUT} ms"
echo "  Decoder passphrase: ${PASSPHRASE:-none (no encryption)}"
echo "The decoder port opens once video arrives from the encoder."
echo "Commands: impair | srtlab-stats | srtlab-inline | srtlab-info"
EOF
chmod 755 /usr/local/sbin/{srtlab-net,srtlab-run,srtlab-inline,impair,srtlab-stats,srtlab-info}

cat > /etc/systemd/system/srtlab-net.service <<'EOF'
[Unit]
Description=SRT lab impairment queues
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/srtlab-net
[Install]
WantedBy=multi-user.target
EOF

printf '#!/bin/sh\n/usr/local/sbin/srtlab-info\n' > /etc/update-motd.d/99-srtlab
chmod 755 /etc/update-motd.d/99-srtlab

systemctl daemon-reload
systemctl enable --now srtlab-net srtlab-in srtlab-out
echo "SRTLAB: ready"
