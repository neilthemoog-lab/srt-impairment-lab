#!/bin/bash
# SRT impairment lab. Paste into DigitalOcean: Create Droplet > Advanced options > Add Initialization scripts.
# Ubuntu 24.04 x64. Contains no secrets: installs a pinned, checksummed release from GitHub.
# When it finishes, log in with SSH and the login message shows the web address and passwords.
set -euo pipefail
VER=0.2.0
SHA=a2fab19ec28b488bab8b3f0ac8a55029a9430f1b16a8796a8673375f424066ee
cd /tmp
curl -fsSL --retry 5 -o "srtlab-$VER.tar.gz" \
  "https://github.com/neilthemoog-lab/srt-impairment-lab/releases/download/v$VER/srtlab-$VER.tar.gz"
echo "$SHA  srtlab-$VER.tar.gz" | sha256sum -c -
tar -xzf "srtlab-$VER.tar.gz"
bash "srtlab-$VER/install.sh"
