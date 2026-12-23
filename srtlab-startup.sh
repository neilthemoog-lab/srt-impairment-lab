#!/bin/bash
# SRT impairment lab. Paste into DigitalOcean: Create Droplet > Advanced options > Add Initialization scripts.
# Ubuntu 24.04 x64. Contains no secrets: installs a pinned, checksummed release from GitHub.
# When it finishes, log in with SSH and the login message shows the web address and passwords.
set -euo pipefail
VER=0.3.0
SHA=74ac5b9a9388f4dbaec537b7af12cbe464bbd63ea5dd8089dd22e4483ad574ad
cd /tmp
curl -fsSL --retry 5 -o "srtlab-$VER.tar.gz" \
  "https://github.com/neilthemoog-lab/srt-impairment-lab/releases/download/v$VER/srtlab-$VER.tar.gz"
echo "$SHA  srtlab-$VER.tar.gz" | sha256sum -c -
tar -xzf "srtlab-$VER.tar.gz"
bash "srtlab-$VER/install.sh"
