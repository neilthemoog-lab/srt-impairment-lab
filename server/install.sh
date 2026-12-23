#!/bin/bash
# Installs or upgrades the SRT lab from an unpacked release. Safe to run again:
# settings, passphrases, the web password and saved impairments are kept.
# Ubuntu 24.04 x64 only.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
cd "$(dirname "$0")"

TSDUCK_VER=3.46-5001
TSDUCK_DEB=tsduck_${TSDUCK_VER}.ubuntu24_amd64.deb
TSDUCK_SHA=42a973ca3c356e58a342c5b611054026a5676ee1ed1c2465209789eeac406c94

. /etc/os-release
[ "$VERSION_ID" = "24.04" ] || { echo "SRTLAB: needs Ubuntu 24.04, found $VERSION_ID"; exit 1; }
APT="apt-get -o DPkg::Lock::Timeout=300"

$APT update
$APT install -y curl ca-certificates iproute2 python3 python3-aiohttp openssl kmod caddy
if [ "$(dpkg-query -W -f='${Version}' tsduck 2>/dev/null || true)" != "$TSDUCK_VER" ]; then
  curl -fsSL --retry 5 -o "/tmp/$TSDUCK_DEB" "https://github.com/tsduck/tsduck/releases/download/v${TSDUCK_VER}/${TSDUCK_DEB}"
  echo "${TSDUCK_SHA}  /tmp/${TSDUCK_DEB}" | sha256sum -c -
  $APT install -y "/tmp/$TSDUCK_DEB"
fi

# netem and ifb are in the "extra" kernel modules on some Ubuntu images
if ! modprobe sch_netem || ! modprobe ifb numifbs=0; then
  $APT install -y "linux-modules-extra-$(uname -r)"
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

# ---- SRT settings (kept on upgrade; older single-passphrase files are converted) ----
umask 077
mkdir -p /etc/srtlab
if [ ! -f /etc/srtlab.env ] || ! grep -q '^IN_LATENCY=' /etc/srtlab.env; then
  PASSPHRASE=$(openssl rand -hex 16) LATENCY_IN=500 LATENCY_OUT=500 IN_MODE=listener IN_PORT=9000 OUT_PORT=9001
  ENC_HOST="" ENC_PORT="" ENC_PASSPHRASE=""
  [ -f /etc/srtlab.env ] && . /etc/srtlab.env
  if [ "$IN_MODE" = caller ]; then in_host=$ENC_HOST in_port=$ENC_PORT in_key=$ENC_PASSPHRASE
  else in_host="" in_port=$IN_PORT in_key=$PASSPHRASE; fi
  {
    printf '%s=%q\n' IN_MODE "$IN_MODE" IN_HOST "$in_host" IN_PORT "$in_port" IN_LATENCY "$LATENCY_IN" \
      IN_PASSPHRASE "$in_key" IN_PBKEYLEN 16
    printf '%s=%q\n' OUT_MODE listener OUT_HOST "" OUT_PORT "$OUT_PORT" OUT_LATENCY "$LATENCY_OUT" \
      OUT_PASSPHRASE "$PASSPHRASE" OUT_PBKEYLEN 16
  } > /etc/srtlab.env.new
  mv /etc/srtlab.env.new /etc/srtlab.env
fi
[ -f /etc/srtlab/web-password ] || openssl rand -base64 18 | tr -d '/+=\n' > /etc/srtlab/web-password
umask 022

# ---- files ----
find bin -maxdepth 1 -type f -exec install -m 755 {} /usr/local/sbin/ \;
install -m 644 systemd/*.service /etc/systemd/system/
mkdir -p /opt/srtlab/api /opt/srtlab/web
install -m 644 api/srtlab-api.py api/scenarios.json /opt/srtlab/api/
rm -rf /opt/srtlab/web.new && cp -r web /opt/srtlab/web.new && chmod -R a+rX /opt/srtlab/web.new
rm -rf /opt/srtlab/web.old && mv /opt/srtlab/web /opt/srtlab/web.old && mv /opt/srtlab/web.new /opt/srtlab/web && rm -rf /opt/srtlab/web.old
cp VERSION /opt/srtlab/VERSION
printf '#!/bin/sh\n/usr/local/sbin/srtlab-info\n' > /etc/update-motd.d/99-srtlab
chmod 755 /etc/update-motd.d/99-srtlab

# ---- HTTPS and login: <ip-with-dashes>.sslip.io resolves to this Droplet, so Let's Encrypt can issue a certificate ----
IP=$(curl -s --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address)
[ -n "$IP" ] || { echo "SRTLAB: cannot read the public IP from the Droplet metadata"; exit 1; }
HOST="${IP//./-}.sslip.io"
HASH=$(caddy hash-password --plaintext "$(cat /etc/srtlab/web-password)")
cat > /etc/caddy/Caddyfile <<EOF
# Written by the SRT lab installer.
$HOST {
	encode gzip
	basicauth {
		admin $HASH
	}
	header {
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		Referrer-Policy no-referrer
	}
	handle /api/* {
		reverse_proxy 127.0.0.1:8000
	}
	handle {
		root * /opt/srtlab/web
		try_files {path} /index.html
		file_server
	}
}
EOF

systemctl daemon-reload
systemctl enable srtlab-net srtlab-in srtlab-out srtlab-api caddy
systemctl restart srtlab-net
systemctl restart srtlab-in srtlab-out srtlab-api
systemctl reload-or-restart caddy
echo "SRTLAB: ready ($(cat VERSION))  https://$HOST"
