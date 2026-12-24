#!/bin/bash
# SRT impairment lab. Paste into DigitalOcean: Create Droplet > Advanced options > Add Initialization scripts.
# Ubuntu 24.04 x64. Contains no secrets: installs a pinned, checksummed release from GitHub.
# When it finishes, log in with SSH and the login message shows the web address and passwords.
set -euo pipefail
VER=0.3.1
SHA=a9f6593a8b1953bf81ad241e0e44073abfc44a418d24063e9534908799768e3f
cd /tmp
curl -fsSL --retry 5 -o "srtlab-$VER.tar.gz" \
  "https://github.com/neilthemoog-lab/srt-impairment-lab/releases/download/v$VER/srtlab-$VER.tar.gz"
echo "$SHA  srtlab-$VER.tar.gz" | sha256sum -c -
tar -xzf "srtlab-$VER.tar.gz"
bash "srtlab-$VER/install.sh"
