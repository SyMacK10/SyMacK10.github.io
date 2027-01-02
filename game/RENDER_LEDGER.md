# Render ledger

What the picture costs, one entry per change to it, newest first.

1. Open the game with `?debug` and press **Measure speed**. Keep the page in front; a laptop should be plugged in.
2. Press **Copy for the ledger** and paste the entry here, above the last one. Say what changed.
3. Compare only entries from the same computer and browser.

The measurement counts if the usual frame of the two rounds is within 5% or 0.4 ms of each other. A change that costs more than it is worth is reverted, not tuned around.

**Reading the table.** *Frame* is the time from the start of the game's work until the graphics card was done. 60 fps leaves 16.7 ms. *Game* (rules and physics) and *Drawing* (telling the card what to draw) are the processor's part, *Card* is the card's own work, which only some browsers tell. If *Card* is most of a frame, fewer or cheaper pixels and triangles help; if not, fewer draw calls or less work in the game do. Screens do not hold the measurement back to their own rate. In play the processor starts on the next frame while the card still draws, so a frame takes a little less there.

Draw calls and triangles are the same on every computer, give or take 1%.

## Entries

### 2027-01-02 · The underground, the rail yard and the bridges

Counted in a software renderer, on high: draw calls and triangles hold for every computer, times do not. The limit for a new place was the downtown crossing, 196 draw calls and 883k triangles.

| View | Draw calls | Triangles | In shadows |
| --- | ---: | ---: | ---: |
| Underground (new) | 150 | 579k | 218k |
| City rail yard (new) | 163 | 663k | 210k |
| Bridges (new) | 170 | 635k | 133k |
| Downtown, all of it | 171 | 656k | 145k |

The lamps of the underground are worked out once and painted into walls and floors, so they cost nothing per frame. All of the city still uses one sun and one shadow map.

Shaders built during 12 seconds of fighting in each of the three: 0. The three still have to be measured on a real graphics card.

### 2027-01-02 · Downtown becomes four crossings

Counted in a software renderer, on high: draw calls and triangles hold for every computer, times do not. The street network still has to be measured on a real graphics card.

| View | Draw calls | Triangles | In shadows |
| --- | ---: | ---: | ---: |
| Downtown crossing | 196 | 883k | 260k |
| Downtown, all of it (new) | 168 | 649k | 142k |

Four times the streets cost less to draw than one crossing, because people, cars and loose things behind buildings are left out. The effects that only show downtown are now measured in the new view, so *Reflections in wet streets* does not compare with the entries below.

Rules and physics, same computer: 1.6 ms per frame in the network and 1.0 ms at the crossing. Traffic is sorted by lane first, which took 2.8 ms down to 1.6 and 1.25 down to 1.0. What happens at the crossing stays the same to the last digit.

Shaders built during 14 seconds of fighting in the network: 0 on high and on medium.

### 2027-01-01 · After the rehearsal, on a real graphics card

ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max), Chrome 159, 1920 × 1080. Times in ms. **The stutter downtown is gone: the slowest 1% on high went from 24.3 to 7.0 ms.** Every quality level now holds 60 fps in the load test and downtown. Still not the mid-range laptop the game is meant for.

| View | Quality | Frame | Slowest 1% | Game | Drawing | Card | Draw calls | Triangles | In shadows | Rounds apart |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Street, wide | High | 3.0 | 4.9 | 0.3 | 0.6 | 1.3 | 125 | 305k | 78k | 3.6% |
| Street, wide | Medium | 1.7 | 3.6 | 0.2 | 0.5 | 0.4 | 87 | 238k | 78k | 6.5% |
| Street, wide | Low | 1.3 | 4.2 | 0.2 | 0.3 | 0.3 | 57 | 160k | 0k | 0.0% |
| Hero, close | High | 2.4 | 3.9 | 0.2 | 0.3 | 1.3 | 44 | 127k | 78k | 0.0% |
| Hero, close | Medium | 1.3 | 4.5 | 0.2 | 0.3 | 0.4 | 37 | 105k | 78k | 0.0% |
| Hero, close | Low | 0.9 | 3.2 | 0.2 | 0.1 | 0.2 | 7 | 27k | 0k | 13.3% |
| Rail yard, wide | High | 3.1 | 5.2 | 0.3 | 0.7 | 1.4 | 105 | 286k | 81k | 0.0% |
| Rail yard, wide | Medium | 1.8 | 4.4 | 0.3 | 0.6 | 0.4 | 75 | 219k | 81k | 6.1% |
| Rail yard, wide | Low | 1.3 | 4.0 | 0.2 | 0.4 | 0.3 | 53 | 138k | 0k | 16.7% |
| Load test | High | 4.4 | 5.9 | 0.7 | 1.1 | 1.6 | 193 | 700k | 212k | 2.3% |
| Load test | Medium | 2.9 | 4.3 | 0.7 | 0.8 | 0.6 | 133 | 506k | 212k | 1.7% |
| Load test | Low | 2.4 | 6.0 | 0.6 | 0.6 | 0.4 | 79 | 289k | 0k | 0.0% |
| Downtown crossing | High | 4.8 | 7.0 | 1.1 | 1.3 | 1.4 | 203 | 913k | 252k | 6.3% |
| Downtown crossing | Medium | 3.4 | 5.1 | 0.9 | 0.8 | 0.7 | 114 | 581k | 251k | 4.5% |
| Downtown crossing | Low | 2.8 | 5.1 | 0.9 | 0.6 | 0.5 | 65 | 315k | 0k | 7.1% |

| Effect on high | Frame | Card |
| --- | ---: | ---: |
| Shadows | 1.3 | 1.0 |
| Shadows that soften | 0.9 | 0.8 |
| Reflections in wet streets, downtown | 0.6 | 0.2 |
| Ambient occlusion | 0.4 | 0.1 |
| Relief in floors and walls | 0.0 | 0.0 |

### 2027-01-02 · Everything is drawn once before play

Answers the 24.3 ms in the entry below. A graphics driver builds what it needs for a kind of thing when it first draws one, which froze the picture when the first pedestrian came near, the first shot was fired or the first body turned see-through. Now each place is rehearsed: everything that may show up is drawn once, out of sight, before play begins and after a change of quality.

Combinations of shader, target and blending first used during 14 seconds of fighting, counted in a software renderer:

| Place, on high | Before | Now |
| --- | ---: | ---: |
| Downtown | 27 | 0 |
| First district | 10 | 0 |
| Other three districts | not counted | 0 |

Confirmed on a real graphics card in the entry above. Draw calls and triangles stay within 3% of the entries below. Street and hero views are the same to the pixel. In the other views enemies throw their dice differently, so they stand a little differently.

### 2027-01-01 · Downtown on a real graphics card

ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max), Chrome 159, 1920 × 1080. Times in ms. Again **not the mid-range laptop the game is meant for**. High averages 60 fps downtown but dips below; everything else holds it.

| View | Quality | Frame | Slowest 1% | Game | Drawing | Card | Draw calls | Triangles | In shadows | Rounds apart |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Street, wide | High | 3.0 | 5.1 | 0.3 | 0.7 | 1.3 | 125 | 305k | 78k | 5.4% |
| Street, wide | Medium | 1.5 | 2.4 | 0.2 | 0.4 | 0.4 | 87 | 238k | 78k | 6.9% |
| Street, wide | Low | 1.2 | 4.3 | 0.2 | 0.3 | 0.3 | 57 | 160k | 0k | 9.5% |
| Hero, close | High | 2.3 | 3.9 | 0.2 | 0.3 | 1.3 | 44 | 127k | 78k | 4.7% |
| Hero, close | Medium | 1.2 | 3.6 | 0.2 | 0.3 | 0.3 | 37 | 105k | 78k | 8.7% |
| Hero, close | Low | 0.9 | 3.4 | 0.2 | 0.2 | 0.2 | 7 | 27k | 0k | 13.3% |
| Rail yard, wide | High | 3.1 | 6.1 | 0.3 | 0.7 | 1.3 | 105 | 290k | 81k | 6.9% |
| Rail yard, wide | Medium | 1.6 | 2.6 | 0.2 | 0.5 | 0.4 | 75 | 219k | 81k | 6.5% |
| Rail yard, wide | Low | 1.2 | 3.6 | 0.2 | 0.4 | 0.3 | 53 | 138k | 0k | 8.7% |
| Load test | High | 4.4 | 8.8 | 0.7 | 1.1 | 1.5 | 193 | 703k | 212k | 2.3% |
| Load test | Medium | 3.0 | 6.1 | 0.7 | 0.9 | 0.6 | 132 | 503k | 211k | 0.0% |
| Load test | Low | 2.4 | 6.6 | 0.6 | 0.7 | 0.4 | 79 | 289k | 0k | 4.3% |
| Downtown crossing | High | 5.1 | **24.3** | 1.0 | 1.4 | 1.5 | 202 | 908k | 250k | 10.5% |
| Downtown crossing | Medium | 3.3 | 7.2 | 0.9 | 0.8 | 0.7 | 113 | 577k | 246k | 3.1% |
| Downtown crossing | Low | 2.7 | 4.7 | 0.9 | 0.6 | 0.4 | 62 | 300k | 0k | 3.8% |

| Effect on high | Frame | Card |
| --- | ---: | ---: |
| Shadows | 1.4 | 0.9 |
| Reflections in wet streets, downtown | 0.9 | 0.3 |
| Shadows that soften | 0.8 | 0.8 |
| Ambient occlusion | 0.4 | 0.1 |
| Relief in floors and walls | 0.0 | 0.0 |

### 2027-01-02 · One downtown crossing

New view, **Downtown**: towers, elevated rail, moving traffic, 84 pedestrians, signals, signs and a street that mirrors. Draw calls and triangles only; **times on a real graphics card are still to be measured.** The four older views are the same to the pixel as before.

| View | Quality | Draw calls | Triangles | In shadows |
| --- | ---: | ---: | ---: | ---: |
| Downtown | High | 195 | 882k | 260k |
| Downtown | Medium | 116 | 588k | 260k |
| Downtown | Low | 68 | 327k | 0k |

The hero, and agents more than 22 m away, are left out of the mirror: 25 draw calls and 150k triangles fewer on high.

### 2027-01-01 · First times on a real graphics card

Measured on the game as of "Shadows skip what lies outside their map", before downtown. ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max), Chrome 159, 1920 × 1080. Times in ms. **Not the mid-range laptop the game is meant for:** this says the game has room to grow on a fast computer, not that the target holds. Rounds were compared by their average then, which a few stalls can shift; now by their usual frame.

| View | Quality | Frame | Slowest 1% | Game | Drawing | Card | Draw calls | Triangles | In shadows | Rounds apart |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Street, wide | High | 3.1 | 13.7 | 0.3 | 0.7 | 1.3 | 125 | 305k | 78k | 14.8% |
| Street, wide | Medium | 1.6 | 4.2 | 0.2 | 0.5 | 0.4 | 87 | 238k | 78k | 14.6% |
| Street, wide | Low | 1.2 | 3.4 | 0.2 | 0.3 | 0.3 | 57 | 160k | 0k | 16.4% |
| Hero, close | High | 2.5 | 3.8 | 0.3 | 0.4 | 1.2 | 44 | 127k | 78k | 7.8% |
| Hero, close | Medium | 1.4 | 4.4 | 0.2 | 0.3 | 0.4 | 37 | 105k | 78k | 6.8% |
| Hero, close | Low | 1.1 | 4.2 | 0.2 | 0.2 | 0.3 | 7 | 27k | 0k | 9.3% |
| Rail yard, wide | High | 3.1 | 7.5 | 0.3 | 0.7 | 1.4 | 105 | 290k | 81k | 11.6% |
| Rail yard, wide | Medium | 1.8 | 4.4 | 0.3 | 0.6 | 0.5 | 75 | 219k | 81k | 20.6% |
| Rail yard, wide | Low | 1.3 | 3.6 | 0.2 | 0.4 | 0.3 | 53 | 138k | 0k | 0.8% |
| Load test | High | 4.6 | 12.4 | 0.8 | 1.2 | 1.6 | 194 | 706k | 212k | 6.5% |
| Load test | Medium | 3.2 | 6.6 | 0.8 | 1.0 | 0.6 | 133 | 506k | 212k | 22.8% |
| Load test | Low | 2.6 | 5.9 | 0.7 | 0.7 | 0.5 | 80 | 293k | 0k | 20.2% |

| Effect, load test on high | Frame | Card |
| --- | ---: | ---: |
| Shadows | 1.6 | 1.0 |
| Shadows that soften | 0.9 | 0.7 |
| Ambient occlusion | 0.8 | 0.2 |
| Relief | 0.3 | 0.1 |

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
