# Droplet test sheet

Goal: confirm every impairment behaves as expected on a real Droplet, then confirm 40 Mbps.
Allow about an hour. Note anything that does not match "Expect", and copy the lines from
window A that show it.

This sheet uses the SSH commands so each step is exact. The same settings and statistics are
on the web page (see [the user guide](../docs/user-guide.md)), but don't mix the two during a
test: the page doesn't see changes made with `impair` and overwrites them.

## Setup

1. Create the Droplet as before (Ubuntu 24.04, 2 GB Basic, startup script pasted, your SSH key).
   Any region is fine; note which one and roughly where your encoder is.
2. Open **two** PowerShell windows on your PC and connect both (replace the IP):

   ```powershell
   ssh root@203.0.113.10
   ```

   The login message shows the passphrase and ports. Window A is for watching, window B is
   for commands.
3. Connect the encoder in one of two ways. **Inline** is the one from your diagram; run the
   tests that way. Then do the baseline (test 0) and test 7 again in the other mode.

   **Inline (the lab calls the encoder).** The encoder stays an SRT listener, as it is today.
   The Droplet must be able to reach it, so the encoder's router needs to forward its SRT UDP
   port to it and allow the Droplet's IP. Then, in window B (use your encoder's public
   address and port):

   ```bash
   srtlab-inline 198.51.100.20 7001
   ```

   It asks for the encoder's passphrase. Nothing shows as you type; press Enter if there is
   none. The decoder leg then uses the **same** passphrase, so on the decoder you only change
   the address it calls to the Droplet IP, port 9001. To go back to the encoder calling the
   lab, run `srtlab-inline off`.

   **Encoder calls the lab.** The encoder is a caller to the Droplet on port 9000 (latency
   500 ms, with the passphrase from the login message, AES-128).

   Either way, start the encoder at its normal rate, then the decoder (caller, port 9001).
   Keep the decoder picture where you can see it.
4. In window A:

   ```bash
   srtlab-stats
   ```

   You get one `IN` line and one `OUT` line every 5 seconds. Leave it running throughout.
   Stop it with Ctrl+C.

How to read it:

| Field | Meaning |
|---|---|
| `rtt` | Round trip between the Droplet and that end |
| `lost` | Packets SRT noticed were missing |
| `retrans` | Retransmissions sent (OUT) or received (IN) to fill the gaps |
| `unrecovered` / `sender-dropped` | Packets that never arrived in time. These cause visible errors |

Before each test, run `impair clear` in window B. Wait about 15 seconds after each command
before reading the result, because each stats line covers the previous 5 seconds.

## 0. Baseline

```bash
impair clear
impair show
```

Write down the `IN` and `OUT` rate and rtt from window A.
**Expect:** lost, retrans and unrecovered at 0, or close to it.

## 1. Delay

```bash
impair in delay 100ms
```

**Expect:** IN rtt rises by about 100 ms. No loss, clean picture. OUT is unchanged.

```bash
impair in delay 300ms
```

**Expect:** IN rtt rises by about 300 ms. The picture stays clean because nothing is lost.

```bash
impair in off
```

**Expect:** IN rtt returns to the baseline.

## 2. Random loss

```bash
impair in loss 2%
```

**Expect:** IN lost is about 2% of packets, retrans is similar, unrecovered is 0, and the picture is clean.
At 10 Mbps that is roughly 900 packets per second, so about 90 lost per 5-second line.

```bash
impair in loss 10%
```

**Expect:** More lost and retrans, unrecovered still at 0 or very low, and the picture is still clean.

## 3. Loss and delay together (the latency rule)

SRT normally needs a latency of at least 3 to 4 times the RTT to recover loss. This test
breaks that rule on purpose.

```bash
impair in delay 150ms loss 5%
```

**Expect:** RTT is about baseline + 150 ms, which puts latency 500 ms at under 3 times the RTT.
Some unrecovered packets and occasional picture errors are likely. Note how bad they are.

## 4. Jitter

```bash
impair in delay 50ms 20ms
```

**Expect:** RTT rises by about 50 ms and moves around. netem jitter also **reorders** packets, and SRT
reports reordered packets as lost and then recovered, so lost and retrans go up even though
nothing was dropped. The picture should stay clean. Write down the lost count; this is the reordering
behaviour we already knew about.

## 5. Burst loss

```bash
impair in loss gemodel 1% 25%
```

This means a 1% chance per packet of entering a "bad" state, and each bad state lasts about 4
packets with every packet lost. Average loss is about 4%, in bursts.
**Expect:** lost is about 4%, retrans is similar, unrecovered is 0 or low, and the picture is clean.

## 6. Rate limit

From the baseline, take the IN rate (for example 10.7 Mbps).

```bash
impair in rate 13mbit
```

**Expect:** About 20% above the stream rate. Little or no change.

```bash
impair in rate 8mbit
```

**Expect:** The link is now too small. rtt climbs steadily (the queue fills), then
unrecovered appears and the picture breaks. **Run this for 30 seconds at most**, then:

```bash
impair in off
```

**Expect:** rtt falls back within a few seconds and the picture recovers. Note whether the
encoder reconnected. You can check with `journalctl -u srtlab-in -n 20` in window B.

## 7. Outage

Short outage (2 seconds):

```bash
impair in loss 100%; sleep 2; impair in off
```

**Expect:** A brief freeze or glitch, then it recovers **without** reconnecting.

Long outage (8 seconds, longer than SRT's default 5 second timeout):

```bash
impair in loss 100%; sleep 8; impair in off
```

**Expect:** The connection drops, and the encoder reconnects within a few seconds of the
outage ending. In inline mode the lab reconnects instead, retrying every 2 seconds. Write down how long the encoder took. Also note whether the decoder dropped
too, or held its connection while no video arrived.

Run `journalctl -u srtlab-in -u srtlab-out -n 40` after each outage and keep the output.

## 8. Return path (`--back`)

```bash
impair in --back delay 100ms
```

**Expect:** IN rtt rises by about 100 ms. This confirms the return direction filter works.

```bash
impair in --back loss 10%
```

**Expect:** ACKs and NAKs are lost. There may be a small rise in lost/retrans as some NAKs go
missing, but the picture should stay clean.

## 9. Output leg

```bash
impair out delay 100ms
```

**Expect:** OUT rtt rises by about 100 ms. IN is unchanged.

```bash
impair out loss 2%
```

**Expect:** OUT lost and retrans rise, sender-dropped is 0, and the decoder picture is clean.

```bash
impair out --back delay 100ms
```

**Expect:** OUT rtt rises by about 100 ms.

## 10. 40 Mbps

Cost: at 40 Mbps the Droplet sends about 18 GB an hour to the decoder. That costs about
$0.16 an hour beyond the allowance. Keep this test to about 15 minutes.

1. `impair clear`, then set the encoder to 40 Mbps.
2. **Expect:** window A shows about 40 Mbps on IN and OUT, with little loss.
3. In window B:

   ```bash
   top -d 5
   ```

   Note the `%Cpu(s)` idle figure (`id`) and the `%CPU` of the two `tsp` lines. Press `q`
   to quit.
4. Repeat a few tests at 40 Mbps:

   ```bash
   impair in loss 2%
   impair in delay 100ms
   impair out delay 100ms 10ms
   impair show
   ```

   In `impair show`, check that `dropped` stays at 0. A rising `dropped` means the netem
   queue is too small. Note the `top` figures again under loss, because retransmission
   uses more CPU.

## Finish

```bash
impair clear
```

Stop the encoder and decoder, then **destroy** the Droplet in the dashboard. Powered-off
Droplets still bill.

## Results to send back

- Region, encoder and decoder models, and the decoder's SRT modes (caller, listener or both).
- Which mode you tested in (inline or encoder calling the lab).
- For each test: matched or not. If not, the lines from window A that show it.
- From test 7: reconnect times and the `journalctl` output.
- From test 10: CPU idle and `tsp` %CPU, with and without loss.
