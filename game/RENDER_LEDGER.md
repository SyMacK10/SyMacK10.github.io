# Render ledger

What the picture costs, one entry per change to it, newest first.

1. Open the game with `?debug` and press **Measure speed**. Keep the page in front; a laptop should be plugged in.
2. Press **Copy for the ledger** and paste the entry here, above the last one. Say what changed.
3. Compare only entries from the same computer and browser.

The measurement counts if the two rounds are within 5% of each other. A change that costs more than it is worth is reverted, not tuned around.

**Reading the table.** *Frame* is the time from the start of the game's work until the graphics card was done. 60 fps leaves 16.7 ms. *Game* (rules and physics) and *Drawing* (telling the card what to draw) are the processor's part, *Card* is the card's own work, which only some browsers tell. If *Card* is most of a frame, fewer or cheaper pixels and triangles help; if not, fewer draw calls or less work in the game do. Screens do not hold the measurement back to their own rate. In play the processor starts on the next frame while the card still draws, so a frame takes a little less there.

Draw calls and triangles are the same on every computer, give or take 1%.

## Entries

### 2027-01-02 · Shadows skip what lies outside their map

The pictures of all four views are the same to the pixel as before. Draw calls and triangles only; times on a real graphics card are still to be measured. People behind a gate now also arrive one per frame, which these views do not show.

| View | Quality | Draw calls | Triangles | In shadows |
| --- | ---: | ---: | ---: | ---: |
| Street, wide | High | 125 | 305k | 78k |
| Street, wide | Medium | 87 | 238k | 78k |
| Street, wide | Low | 57 | 160k | 0k |
| Hero, close | High | 44 | 127k | 78k |
| Hero, close | Medium | 37 | 105k | 78k |
| Hero, close | Low | 7 | 27k | 0k |
| Rail yard, wide | High | 104 | 290k | 81k |
| Rail yard, wide | Medium | 74 | 219k | 81k |
| Rail yard, wide | Low | 52 | 137k | 0k |
| Load test | High | 192 | 689k | 212k |
| Load test | Medium | 133 | 508k | 212k |
| Load test | Low | 80 | 290k | 0k |

### 2027-01-02 · Baseline: PBR, soft shadows, ambient occlusion

Draw calls and triangles only. **Times on a real graphics card are still to be measured.**

| View | Quality | Draw calls | Triangles | In shadows |
| --- | ---: | ---: | ---: | ---: |
| Street, wide | High | 131 | 395k | 168k |
| Street, wide | Medium | 93 | 328k | 168k |
| Street, wide | Low | 57 | 160k | 0k |
| Hero, close | High | 50 | 218k | 168k |
| Hero, close | Medium | 43 | 195k | 168k |
| Hero, close | Low | 7 | 27k | 0k |
| Rail yard, wide | High | 112 | 350k | 141k |
| Rail yard, wide | Medium | 82 | 278k | 141k |
| Rail yard, wide | Low | 52 | 137k | 0k |
| Load test | High | 197 | 779k | 302k |
| Load test | Medium | 138 | 598k | 302k |
| Load test | Low | 80 | 290k | 0k |
