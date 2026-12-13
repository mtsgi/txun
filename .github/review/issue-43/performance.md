# Gallery performance / Gallery 性能計測

## Environment and fixtures

Linux container with Intel Xeon Platinum 8370C, two vCPUs, 8 GiB memory limit,
Chromium 156.0.8078.79 headless at 1360 × 890, DPR 1. Production Nuxt client
on localhost. Playwright drove a dedicated profile with no real files or accounts.
No user origin was erased. CPU slowdown was applied via the DevTools protocol.

The fixture contains 40 Trip folders with 250 distinct files each. The default
internal drive holds 9,000 files and a second OPFS drive holds 1,000. A canvas
generated 72 synthetic landscape patterns reused across JPEGs. 8,960 are
480 × 320 and 40 are 6000 × 4000. FFmpeg generated one-second VP9 WebM
test patterns reused for 960 clips at 320 × 180 and 40 at 3840 × 2160.
The test covers real file metadata calls and decoders but does not simulate
the transfer cost of a collection of long videos or a slow external disk.

## Reproduction

1. Run the production build and launch its Node server. In a fresh profile,
   create a second drive and populate Pictures on both drives as above.
   Use filenames Coast-00000 through Coast-09999. Every tenth file is a
   video. Place a 4K clip and a high resolution image first in each folder.
   Register the second Pictures folder in Gallery.
2. For the cold run start without an index or previews. Time from opening
   the window to the first animation frame after the first tile exists.
   Note the time when the footer count reaches 10,000. Type during the scan.
   Reload the shell for a warm run. This measures window launch within a
   running desktop and does not wait for every preview or include OS boot.
3. Focus one browser tab. Measure from an input event for Coast-0999 to the
   animation frame after the footer reports ten results. Include debounce.
   Reset the query. Set scrollTop by 28 px and 620 px per animation frame
   over 120 intervals. Divide 120 by elapsed seconds. Sample DOM tile count.
4. Use HeapProfiler.collectGarbage and Runtime.getHeapUsage for JS heap
   samples. Close, wait for window transitions, repeat three times. Apply
   Emulation.setCPUThrottlingRate at 4 and scroll 150 px per frame.
5. Open Files on a 250-item folder alongside Gallery. Count URL allocations
   and revocations around minimize, restore and close. Measure shared usage
   under Settings → Apps → Storage, clear previews and reopen Gallery.
   Repeat at 390 × 844. Test offline after caching the shell and Gallery.

## Results

| Observation | Measured |
| --- | --- |
| Initial cold run, first tile / full index | 565 ms / 8.30 s |
| Cold scan interaction | Input accepted near 1,000 items |
| Warm launch / repeat launches | 394 ms / 251, 234, 253 ms |
| Search during warm recheck / settled | 79 ms / 77 ms |
| Scroll / fast scroll | 58.54 / 58.07 fps, p95 frame interval 16.8 ms each |
| 4× slowdown launch / search / scroll | 629 ms / 127 ms / 23.45 fps |
| Gallery tile count | 25 initially, 35 during scrolling |
| Files grid | 36 buttons for 250 files |
| JS heap MiB | 8.94 before, 14.42 warm, 16.04 after scrolling, 11.75 closed |
| Repeated close MiB | 11.77, 11.89, 11.97, then 12.11 after slowdown run |
| URL lifecycle | 21 created and 21 revoked on minimize, unchanged while minimized, 57/57 after both windows closed |
| Shared previews | 256 px observed, 1.2 MB displayed before clear, 0 B after clear, regenerated on demand |

The 60 fps target was missed. The 95th percentile is near the display
interval, with occasional longer frames during DOM replacement and decode.
Moving filter options outside the per-record loop, reusing day boundaries,
binary searching row positions and reducing unnecessary preview requests
improved the first ordinary scroll result of 54.96 fps. Under CPU slowdown
mounting tiles, image work and painting still compete for frame time.
Heap figures exclude native decoders, GPU and OS caches. A short run
cannot establish long-term leak freedom. The 256 MiB default is a cap on
encoded payloads. This fixture did not fill that budget. Queue and
concurrency bounds are asserted separately in the regression tests.

An earlier headless session with restored tabs showed approximately 2 fps
and 751–1,239 ms search times. Frame callbacks were spaced roughly 500 ms
apart. Closing restored test tabs and bringing the measured page to the
foreground returned the baseline interval to about 16.7 ms. The results
above are for a single focused tab. Background tabs and resource pressure
can change timings. Measurements and JPEGs were taken during implementation
and do not represent every browser or storage device.

## PR 49 review rerun

Compared the production build at `acad456` with the review fixes using the
same headless Chromium 156, two vCPUs, fixtures, viewport, CSS pixel steps
and GC procedure described above. Each build had its own new profile with
10,000 files. The cold session included a reload and scroll while checking
the index. The next foreground session measured warm launch, waited for the
recheck to settle before scrolling, then repeated launch and close three
times. The last session used a 390 × 844 CSS viewport on the same machine.
This is a paired observation, not a statistical estimate of a speedup.
The final reserved-ID and busy-writer checks only affect Settings deletion.

| Measurement | Review base | Revised |
| --- | ---: | ---: |
| Cold first tile / complete index | 511 ms / 5.93 s | 470 ms / 5.96 s |
| First reload inside cold session | 347 ms | 383 ms |
| Warm launch | 422 ms | 295 ms |
| Search during recheck / settled | 79 / 78 ms | 74 / 70 ms |
| Ordinary / fast scroll, settled | 59.02 / 59.50 fps | 59.50 / 59.02 fps |
| Ordinary / fast during initial reload | 56.25 / 56.69 fps | 52.56 / 56.25 fps |
| Settled JS heap / after scrolling | 14.44 / 17.08 MiB | 14.40 / 16.19 MiB |
| Closed / after three further closes | 15.88 / 16.01 MiB | 11.92 / 12.14 MiB |
| Warm through scroll, image / video starts | 60 / 1 | 58 / 2 |
| Full warm session, image / video starts | 86 / 4 | 76 / 4 |
| Full warm session, URLs created / revoked | 182 / 182 | 198 / 198 |
| CPU 4× launch / search / scroll | 617 ms / 124 ms / 23.53 fps | 512 ms / 133 ms / 30.77 fps |
| Narrow launch / search | 340 ms / 64 ms | 305 ms / 76 ms |
| Narrow ordinary / fast | 60.00 / 60.01 fps | 59.51 / 60.00 fps |
| Narrow heap after scrolling / closed | 15.84 / 15.31 MiB | 15.77 / 11.37 MiB |
| Narrow image / video starts | 14 / 1 | 9 / 1 |

Count image starts at the call to Worker.postMessage and video starts at
URL.createObjectURL for video files. The measured scenario does not open
the viewer or request a full metadata pass. These counts include cancellations,
exclude cache hits and can vary with scroll timing. Object URL totals include
cached previews. The revised warm grid rendered 25–35 tiles and the narrow
grid 10–14. No URL remained outstanding at the end of either warm run.

The 60 fps goal is still missed. The ordinary scroll p95 was 16.7 ms in
both settled runs. During the initial reload it reached 33.4 ms with the
recheck and first preview work competing for CPU time. Search in the
narrow and throttled runs took longer but stayed below 200 ms. Explicit
metadata queries report partial progress and are outside these indexed
search timings. A decode reservation estimates memory pressure. Browser
native and GPU memory cannot be inferred from the JS heap comparison.

### Other review checks

Run `python scripts/check-gallery.py http://localhost:3000` against the
production server with Playwright, Chromium, Pillow and ffmpeg installed.
The script creates an isolated browser context. It holds a close guard in
a peer, starts a third tab, checks launch and write rejection, cancels,
closes the owner mid-reset, and verifies recovery and a subsequent commit.
It also exercises unseen EXIF and resolution searches, an interrupted
scan, broken JPEG, 24 MP and 48 MP JPEG, 4K WebM, shared browsing surfaces
and relinking after an out-of-band move and cache clear.

Nuxt tests simulate denial, absence and reconnection of a registered
external drive. Unit tests cover cross-drive moves, merge on relink, OPFS
failure, stale handles, budget rejection and a cancelled main-thread
decode. Physical removable hardware and mobile GPU memory were not tested.
