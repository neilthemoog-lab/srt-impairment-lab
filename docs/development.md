# Development

The tools are PowerShell scripts for Windows; the server parts are plain bash and Python.

## Requirements

- Node.js 20 or later (for the web page)
- WSL with bash and Python 3 (for `tests/check-server.sh`)
- OpenSSH, and [GitHub CLI](https://cli.github.com) for releases
- A dev Droplet set up as in [deploy.md](deploy.md), with an SSH host alias `srtlab` in
  `~/.ssh/config`:

  ```
  Host srtlab
    HostName 203.0.113.10
    User root
    IdentityFile ~/.ssh/YOUR_KEY
  ```

## Web page

```powershell
cd web
npm install
npm run dev          # simulated backend, no server needed
npm run dev:http     # real API, proxied to 127.0.0.1:8000
```

`npm run dev` uses `MockApi` (`web/src/api/mock.ts`), an in-browser simulator whose statistics
react to the impairment settings. Production builds always use the real API (`HttpApi`).

To use `dev:http` against the Droplet, forward the API port first:

```powershell
ssh -L 8000:127.0.0.1:8000 srtlab
```

The UI and backend share one contract, [`web/src/api/types.ts`](../web/src/api/types.ts).
Change it, `mock.ts` and `server/api/srtlab-api.py` together. The built-in scenarios live in
`web/src/api/scenarios.json`, which is also installed for the API.

## Tests

```powershell
wsl bash tests/check-server.sh      # syntax checks, netem translation, validation, stream parser
cd web; npx tsc -b                  # type check
```

[`tests/droplet-test-sheet.md`](../tests/droplet-test-sheet.md) is a manual test plan for a
real link.

## Deploying to the dev Droplet

```powershell
powershell -ExecutionPolicy Bypass -File tools\deploy-dev.ps1
```

This builds a release for the version in `VERSION`, copies it to the Droplet and runs the
installer. It ends with `SRTLAB: ready (...)`. The installer restarts both SRT legs, so the
stream glitches briefly.

## Making a release

1. Bump `VERSION`.
2. Build:

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build-release.ps1
   ```

   This writes `dist/srtlab-VERSION.tar.gz` and its `.sha256`, and prints the checksum.
3. Put the new version and checksum in `srtlab-startup.sh`.
4. Commit and push, then publish the release from that commit:

   ```powershell
   gh release create vVERSION dist/srtlab-VERSION.tar.gz dist/srtlab-VERSION.tar.gz.sha256 --target main --title vVERSION --notes "..."
   ```

5. Check that the download matches the checksum:

   ```powershell
   curl.exe -sL https://github.com/neilthemoog-lab/srt-impairment-lab/releases/download/vVERSION/srtlab-VERSION.tar.gz -o r.tgz
   (Get-FileHash r.tgz -Algorithm SHA256).Hash.ToLower()
   ```

6. Test on a fresh Droplet using only the startup script.

## Conventions

- Shell scripts must have LF line endings; `.gitattributes` enforces this.
- The startup script must never contain secrets, because Droplet metadata exposes it on the
  server.
- Everything the installer does must be safe to run again on an existing lab.

## Known limitations

- The first WebSocket connection after loading the page sometimes fails; the page retries and
  connects within a few seconds.
- Changes made with the `impair` command are not shown on the page, and are overwritten by the
  next change made there.
- 40 Mbps has not been measured. At 10.7 Mbps the two legs use about 15% and 9% of one CPU.
- Only tested with a single-service stream; MPTS display is covered by unit tests only.
