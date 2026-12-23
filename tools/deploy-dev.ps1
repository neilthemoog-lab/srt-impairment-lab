# Builds a release and installs it on the dev Droplet (ssh host alias "srtlab").
param([string]$SshHost = "srtlab")
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot\..").Path
$version = (Get-Content "$root\VERSION" -Raw).Trim()
& "$PSScriptRoot\build-release.ps1" -Version $version | Out-Host
$name = "srtlab-$version"

scp -q "$root\dist\$name.tar.gz" "${SshHost}:/tmp/$name.tar.gz"
if ($LASTEXITCODE) { throw "scp failed" }
ssh $SshHost "set -eo pipefail; rm -rf /tmp/$name; tar -xzf /tmp/$name.tar.gz -C /tmp; bash /tmp/$name/install.sh > /tmp/srtlab-install.log 2>&1 || { tail -n 20 /tmp/srtlab-install.log; exit 1; }; tail -n 1 /tmp/srtlab-install.log"
if ($LASTEXITCODE) { throw "install failed" }
