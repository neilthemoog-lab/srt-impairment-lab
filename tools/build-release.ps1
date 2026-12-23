# Builds dist\srtlab-<version>.tar.gz: the web UI plus everything server\install.sh needs.
param([string]$Version = (Get-Content "$PSScriptRoot\..\VERSION" -Raw).Trim())
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot\..").Path

Push-Location "$root\web"
try {
  npm run build
  if ($LASTEXITCODE) { throw "web build failed" }
} finally { Pop-Location }

$name = "srtlab-$Version"
$dist = "$root\dist"
$stage = "$dist\$name"
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
New-Item -ItemType Directory $stage | Out-Null
Copy-Item -Recurse "$root\server\*" $stage
Copy-Item "$root\web\src\api\scenarios.json" "$stage\api\"
Copy-Item -Recurse "$root\web\dist" "$stage\web"
[IO.File]::WriteAllText("$stage\VERSION", "$Version`n")

# scripts must reach Linux with LF line endings whatever the checkout uses
Get-ChildItem -Recurse -File $stage -Include *.sh, *.py, *.service, *.json |
  Where-Object { $_.FullName -notlike "$stage\web\*" } |
  ForEach-Object { [IO.File]::WriteAllText($_.FullName, ([IO.File]::ReadAllText($_.FullName) -replace "`r`n", "`n")) }
Get-ChildItem -File "$stage\bin" |
  ForEach-Object { [IO.File]::WriteAllText($_.FullName, ([IO.File]::ReadAllText($_.FullName) -replace "`r`n", "`n")) }

tar -czf "$dist\$name.tar.gz" -C $dist $name
if ($LASTEXITCODE) { throw "tar failed" }
$sha = (Get-FileHash -Algorithm SHA256 "$dist\$name.tar.gz").Hash.ToLower()
[IO.File]::WriteAllText("$dist\$name.tar.gz.sha256", "$sha  $name.tar.gz`n")
Write-Output "$dist\$name.tar.gz"
Write-Output "sha256 $sha"
