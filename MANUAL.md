# Morpheus Tech Lab manual

What every mode, setting and file in the lab does, and where its limits are. The
[README](README.md) gives the overview; this is the detail. When a mode or a setting changes,
this manual changes with it.

## Contents

1. [Life rules](#life-rules)
2. [Simulation modes](#simulation-modes)
3. [Contests](#contests)
4. [The HUD](#the-hud)
5. [Guide](#guide)
6. [Atlas](#atlas)
7. [Settings of Game of Life 3D (unbounded)](#settings-of-game-of-life-3d-unbounded)
8. [Designing a seed](#designing-a-seed)
9. [Limits](#limits)
10. [Command-line scripts](#command-line-scripts)

## Life rules

Every Life mode takes any rule in B/S form: **B** lists the live-neighbour counts that bring a dead
cell to life, **S** the counts that keep a live cell alive. The [README](README.md#2-rules) shows
the four outcomes in pictures. For any rule, with *n* the cell's live neighbours, and Conway's
rule and the lab's 3D default as examples:

| Now | When *n* is | Next | Why | Conway's B3/S23 (*n* 0–8) | The lab's B9,10/S5–15 (*n* 0–26) |
|---|---|---|---|---|---|
| `0` (dead) | in B | `1` | **Birth** | 3 | 9–10 |
| `0` (dead) | not in B | `0` | No birth | 0–2, 4–8 | 0–8, 11–26 |
| `1` (alive) | in S | `1` | **Survival** | 2–3 | 5–15 |
| `1` (alive) | below every count in S | `0` | Death by isolation | 0–1 | 0–4 |
| `1` (alive) | above every count in S | `0` | Death by overcrowding | 4–8 | 16–26 |
| `1` (alive) | between counts in S, but not in S | `0` | Death in a gap | none | none |

A rule's S need not be one run of counts: in B7,13,14/S0,2-6,9,13,19,23,24, one of the lab's
presets, a live cell with 7 neighbours dies in a gap. The Rules popover shows every count a live
cell dies with. Walls have rules of their own: see Game of Life 3D (bounded) below, and **Walls**
in [Settings of Game of Life 3D (unbounded)](#settings-of-game-of-life-3d-unbounded).

## Simulation modes

### Game of Life 3D (unbounded)

Conway's rules in three dimensions, in a world without walls: the pattern grows as far as it likes, for as long as it runs. Pause, step, restart and set its speed; from its boxes in the HUD, choose the rules, a seed shape, a preset seed or a seed file, or design a seed cell by cell, set a memory limit, and optionally an arena, with a choice of what happens at its edge: the run ends; **Ships leave**, so ships of period up to 32 fly out as in Classic Methuselah; **It wraps around**, so opposite walls meet and a pattern that crosses one comes back in through the other; or **Walls**, closed walls whose corner, edge and face cells follow their own rules. The 2D view shows one slice, across the pattern's extent; the grid shows the 16³-cell chunks it occupies. A run stops once its pattern dies or settles into a still life or a repeating cycle, which then keeps playing. It computes on the CPU, in a background thread, keeping only the current generation, so its memory follows the live cells; it has no GPU path yet, [below](#limits).

### Game of Life 3D (bounded)

Conway's rules extended to a cube, where each cell has 26 neighbours (see [Life rules](#life-rules)), in a fixed grid that wraps around, or has walls whose edge, face and corner cells get their own rules. The whole run is computed before it plays, so you can scrub it and play it backwards. It computes on your GPU with WebGPU where your browser has it, and on the CPU otherwise, with the same cells either way.

### Game of Life 2D

Conway's Life on a flat board you pan and zoom: drag to pan, scroll or pinch to zoom, and **Fit** (or F, or a double-click) to see the whole board. The board wraps around or has walls, up to 8,192 cells a side, under any B/S rule (B3/S23, Conway's, by default), from a random soup at the density you set or a pattern: the R-pentomino, the acorn, Gosper's glider gun or a glider. **Paint…**, in the Board box, pauses the run and lets you paint the board: draw and erase cells, draw lines and rectangles, select a box to fill at random, clear or copy, stamp a glider, a lightweight spaceship, the R-pentomino or Gosper's gun, turned and mirrored, with undo and redo; import and export RLE, the format Life programs share patterns in, or paste one. **Use** makes the painted board the seed, generation 0 of a new run. Play, pause, step and set the speed from the control bar, and play or step backwards with its direction; the Run box's scrub bar goes to any generation the run has reached, and Restart goes back to generation 0. With the GPU toggle on and WebGPU in your browser, it computes on your GPU and draws straight from what the GPU computed, about 40,000 generations a second on a 1,024² board; otherwise it computes on the CPU in a background thread. Either way it steps 32 cells at a time, and keeps generation 0, some generations along the way and the latest ones, rebuilding the rest forward when you go back. The Run box says where it computes. It draws in one pass, with WebGPU or WebGL2, so a frame costs the same however many cells are alive.

### Rule 30

Wolfram's elementary automaton, on the flat view you pan and zoom, as Game of Life 2D's board. Each generation is a row down the board, and once the board is full it scrolls up a row a generation, without end: the board keeps the latest rows, as many as you set. Click a cell in the top row while it is generation 0 to switch it in the seed, and the picture redraws at the generation you were at; the seed starts as one cell in the middle, and can be random. With **3D** on, in the Board box's popover, it runs the lab's 2D variant: each cell's rows of three each give a Rule 30 result, and the rows above and below flip the middle one's. That shows flat, the current layer, stepping without end, or **Stacked in 3D**, every layer stacked as before, a run of its own computed before it plays. Play, pause, step, play backwards, the scrub bar and Restart work as in Game of Life 2D. On the flat view it computes on the CPU in a background thread, 32 cells at a time: Rule 30 (1D) at over a million generations a second flat out; the GPU toggle picks what draws it.

### Sine Wave

A continuous wave field, a smooth visual reference.

### Abelian Sandpile

Grains of sand dropped at the centre, one a generation unless you set more, on top of any initial sand: a cell holding 4 grains topples, giving one to each neighbour, and grains that reach the edge fall off. The avalanches spread the pile into fractal patterns: 10,000 grains of initial sand show the classic one at generation 0. Each grain is drawn as a point, stacked in a column on its cell. With **3D** on, in the Grid popover, grains fill the cube: a cell holding 6 topples, giving one to each of its 6 face neighbours, and the pile grows as a solid, 100 grains a generation to start with. Each cell with grains is one point, coloured by how many it holds, 1 to 5, and white when it is about to topple; slicing shows the inside.

### Wireworld 3D

Wireworld, the cellular automaton for digital circuits, in a box of cells. Each cell is empty, wire, an electron's head or its tail: a head becomes a tail, a tail becomes wire, and a wire becomes a head when 1 or 2 of its 26 neighbours are heads, so electrons run along wires. In one layer that is 2D Wireworld exactly, and in 3D a wire crosses another by rising two layers over it, without touching. It opens on **Crossing**, two clocks whose wires cross; the **Circuit** box says what the circuit is, and its gear picks another: the gallery of a computer's parts, each driven by clocks that play every case of its inputs: **Clock**, **Diode**, **OR**, **XOR**, **AND-NOT**, **AND**, **Half adder**, **Full adder** and **Memory cell**, then the **Rule 30 machine**: sixty-one of Rule 30's cells, each an OR and an XOR, whose states go round loops of wire, a lap a generation, and run through meanders on the floor that, seen from above as the view opens, draw Rule 30's triangle, 30 generations of it; and the **Game of Life computer**, Game of Life on an 8 × 8 board that wraps, worked out by 64 cells of 39 parts each, every cell's state a stream of pulses round a loop, a lap of 1,782 generations a generation of Life, shown on a screen of lamps in front of the machine as the view opens, from a glider, a blinker or a B-heptomino. Every part was found for the lab by a search of small shapes, and keeps its truth table with a pulse every 6 generations; the half and full adders cross wires by lifting one two layers over the other. **Edit…**, in the Circuit box, pauses the run and opens the circuit editor on the generation shown: paint wire, electron heads and tails, or empty cells, with a cell, a line, a plane, a box or the whole box selected; work a plane at a time, the plane through the cursor, stepping up and down with [ and ], with the rest of the box shown, faded or hidden; click a cell to move the cursor there, or with **Click paints** on, to paint it; resize the box; undo and redo; and **Open…** and **Save** circuit files (`.w3d`, plain text). **Use** runs the circuit, as Your circuit, from generation 0. Electrons are drawn bright, their tails orange and wire copper; empty cells aren't drawn, and the 2D view shows one plane of the box, a layer at a time along y. Play, pause, step, play backwards, the Run box's scrub bar and Restart work as in Game of Life 2D. It computes on the CPU in a background thread, stepping only the wires beside an electron, and keeps generation 0, some generations along the way and the latest ones, rebuilding the rest forward when you go back.

## Contests

Season 0: three contests on the unbounded engine, **Speed**, **Methuselah** and **Classic Methuselah**, opened from the Contests banner by the company logo, which says when entries close: 31 March 2027, 11:59 PM Central Time. Entrants must be 13 or older. Its panel sits in the middle of the screen. They run on the CPU only, so every entrant runs the same engine. **Speed** times how many generations your browser computes in 6 seconds, from the same seed (Cube10) under the same rules (B9-10/S5-15) for everyone, up to a ceiling of 1,000; runs that reach the ceiling rank by the time they took, to the millisecond, and the results card and the Hall of Fame lead with it. Nothing is drawn while it runs but the clock, the statistics and the chart, on which you race the Hall of Fame's #1: its card is pinned above the chart, its curve is drawn as a dashed line (or its final mark, for an entry without a timeline), and the run says how far ahead or behind you are. The results card gives the score, where you'd place in the Hall of Fame if you entered it today ("You'd place 7th of 42", with the entries just above and below you and a strip of every entry's score with yours marked; for Speed, #1's curve stays on the chart beside yours), the statistics, your browser and the result's hash, and **Export result** saves it as a result file. **Verify a result** checks any result file by replaying it, in a background thread. **Watch**, on the results card and on a checked file's verdict, plays the run back in 3D, replayed from its seed: the control bar plays, pauses, steps and sets the speed, a scrub bar goes to any generation up to the scored one, the view settings (grid, orientation, cell size, 3D or 2D) apply as in Game of Life 3D (unbounded), and when the replay reaches it, its hash is compared with the result's, so the run shows as self-verified. **Submit by email** takes three numbered steps, since an email link can't attach a file: **Save result file**, then **Open the email**, to lab@morpheustech.net with the text filled in (it opens only once the file is saved), then attach the file (and, if you like, a picture) by hand: without the file, an entry can't be verified. Folded away under the steps, the card also shows the address, subject and text with Copy, for webmail; above them, it says what is done with your email address and links to Morpheus Tech's [privacy policy](https://morpheustech.net/privacy), which the company panel links to as well. Each contest's page shows its **Hall of Fame**: the verified entries, best first, its top 10 and, past 10, **Show all N entries** for every one, with each entrant's chosen name, picture, score, browser and date, and Watch; a Methuselah or Classic Methuselah entry also has **Open seed**, which opens its seed and rules in Game of Life 3D (unbounded), in the seed editor, to change and enter as your own. Speed's timing is self-reported: a replay proves the generation, not how long it took. **Methuselah** looks for the longest-lived pattern that settles in place inside a 64³ arena: your entry is a simulation, a seed in the 10³ seed box and its rules, loaded with **Load simulation…** from a simulation file (the unbounded mode's Save simulation), and shown drawn as cubes, with its cell count, rules and file. **Design a seed…** opens the seed editor in Game of Life 3D (unbounded) and sets its arena to the contest's 64³, so a run there ends as the contest's would; the Contests banner brings you back to Methuselah's page. A run goes on until the pattern dies, repeats in place, reaches the arena's edge, or reaches 10,000 generations, and can take a few minutes; it scores the generation the pattern settled at, if its final state or cycle closes within the budget, so the top score is 9,999, and reaching the edge or the budget scores nothing. This is stricter than classic Life's methuselahs: anything that flies off ends the run unscored. The score depends only on the seed and rules, so it is the same on any machine; ties go to fewer seed cells, then the earlier submission, and the Hall of Fame shows each entry's rules. **Classic Methuselah** is Methuselah with one rule changed: a ship may leave the arena. When part of the pattern reaches a wall and is a ship heading out, of period up to 32, the longest recognised, it is deleted and listed as a departure, and the run goes on, so a pattern that settles after sending off ships scores; anything else at the edge still ends the run, and a pattern that keeps sending off ships ends as *emits*, unscored. Its page lists its five endings, the results card and the email list the ships that left ("2 ships left, at generations 140 and 412"), and Watch marks where each left on its scrub bar. Design a seed… works for both Methuselah contests.

## The HUD

The lab opens in Game of Life 3D (unbounded), paused on a 10³ cube, the Cube10 simulation. The
HUD panel at the top left names the mode in its title, with a gear that opens the **Mode**
popover to switch mode; so does the gear in the control bar. Each mode keeps its own settings,
so switching back to one runs it as it was. Under the title are the mode's boxes, and every
setting is changed from them: a box you can change has a gear in its title that opens a popover
beside it (under it on a phone), whose **Apply** runs the mode again; **Cancel**, Esc or a click
elsewhere changes nothing. In Game of Life 3D (bounded), Rule 30's stacked 3D view, Sine Wave and
Abelian Sandpile, **Grid** sets the size and the generations, the sandpile's 2D or 3D, initial
sand and grains per generation, and whether the bounded grid wraps around or has walls with their own
corner, edge and face rules; the bounded mode's **Seed** and **Rules** set its shape and its birth and survival counts. The
stacked view, Sine Wave and the sandpile have only the Grid box, and the stacked view's goes back
to the flat view. Game of Life 2D has a **Board** box, whose gear sets the board's size, edge, rule and seed and whose **Paint…** paints it, and a **Run** box, with the generation, the live cells, the speed, the scrub bar, the zoom, what draws the board, where it computes, and Fit. Rule 30 has the same two boxes, without Paint: its Board popover sets 3D, the view, the board and the seed. Wireworld 3D has a **Circuit** box, whose gear picks the circuit, and a **Run** box, with the generation, the electrons, the speed and the scrub bar. The unbounded mode's boxes are
[below](#settings-of-game-of-life-3d-unbounded). A click on a box's title folds it down to the
title, to make room for the others on a short screen; a click on the panel's title folds the
whole panel.

Seeds: cube, tetrahedron, octahedron, Perlin noise and Worley noise. Game of Life 3D (bounded)'s default is a 50×50×50
grid over 100 generations. The whole run is computed before it plays, so you can scrub and play
it backwards instantly.

Game of Life 3D (unbounded) works differently: it computes one generation at a time, in a background thread, for as
long as it runs, and keeps only the current one, so it can't play backwards. The view draws up
to 300,000 live cells; past that it draws the 16³-cell chunks that hold them, as boxes. Its
memory limit starts at 1,024 MB: the browser caps each tab's memory, and a page can't learn that
cap, so the limit stops a run cleanly before the browser or the system does. On a 16 GB machine,
one Chrome tab could take about 6 GB; 512 MB is the cautious choice for phones and small machines.

## Guide

**Guide**, left of the Contests banner, opens a short guide to cellular automata, in ten steps:
what they are, Rule 30, Conway's Game of Life and what lives in it, Game of Life 3D and this
lab's own rules, and what cellular automata have shown in biology, physics, engineering and
mathematics. Each step comes with an animation running the rule it describes, and names its
sources; **Sources and credits** lists every work the guide cites. Back, Next, the dots and the
arrow keys move through it; Close, Esc or Guide again closes it, and a playing simulation, paused
while it was open, plays on.

## Atlas

**Atlas**, between Guide and the Contests banner, opens *An atlas of Life in 3D*, the lab's
working paper on Game of Life 3D: its rules, what lives in them, and what is still unknown. It
begins with the map: the von Neumann and Moore neighbourhoods at range 1 and 2, and how many rules
each class holds (every rule, the isotropic, the outer-totalistic and the totalistic ones), each
count proved. Then it shows how constraints narrow the space, and why the lab exists to explore
it. It opens on its contents;
Back, Next, the arrow keys and the contents move through its sections, and **Sources** lists every
work it cites. Step 6 of the guide links to its counting. It is revised as the lab learns more,
and the Lexicon of what has been found in these rules joins it later.

## Settings of Game of Life 3D (unbounded)

In Game of Life 3D (unbounded), the **Simulation** box comes first. A simulation is a seed and
its rules, and its two parts, **Seed** and **Rules**, are boxes inside it. Its title line names
the simulation in use: a preset whenever the seed and rules are a preset's (so the lab opens on
Cube10), a loaded file's name, or **Custom**. Its gear sets the seed and the rules together, on
one page: a preset from the list, or **Load simulation…**, which takes a simulation file or a
saved generation. The Seed box's gear changes only the cells, under the rules in use, and the
Rules box's only the rules; either makes the simulation Custom, unless the two are a preset's
again. Then come
**Limits**, for the arena (on or off, its side, 8 to 1,024 cells, and what happens **At the edge**:
**The run ends**, the default, **Ships leave**, **It wraps around** or **Walls**) and the memory
limit (64 to 16,384 MB). The **Run** box only reports, and is drawn
darker, with a green title, to tell it apart: the generation, generations per second, live cells
and their peak, the pattern's extent, its chunks, whether it has settled, the engine's memory, and,
with Ships leave, how many ships have left and where the last one went. With that
choice, a ship of period up to 32 heading out through a wall leaves, a note says so, and the run
goes on, exactly as in Classic Methuselah, which a contest's **Design a seed…** switches it on for; a
pattern that keeps sending off ships ends as *emits*. A generation saved after a ship has left
can't be replayed by its file, which has no contest to say that ships leave, so Save this
generation refuses it, and Save seed and Save simulation still work. With **It wraps around**, the arena is drawn
dashed, its opposite walls meet, so a ship comes round and the run settles on its lap, and the
run never ends at the edge. No contest wraps: Save this generation is refused while the arena
wraps (Save seed and Save simulation still work), and a contest's Design a seed… stops the
wrapping. With **Walls**, the arena is closed and drawn
brighter: past its walls is empty, so a cell on a wall counts only its neighbours inside, 7 at a
corner, 11 on an edge and 17 on a face, and follows that kind of wall's Birth and Survival, set
right under Walls (they start at the old grid mode's corner B2,3/S2-4, edge B4/S2-6 and face
B6/S3-9; a wall may have no birth count, so its cells are never born). Every other cell follows
the Rules box, and nothing is born outside the arena. No contest has walls, so they are handled
as wrapping is: Save this generation is refused, and a contest's Design a seed… takes them off.
**Apply** restarts the run from generation 0 (a saved generation from its own generation), so
every run can be repeated from its seed and rules; **Cancel**, Esc or a click elsewhere changes
nothing. One popover is open at a time, and each works from the keyboard alone. The Rules
popover also shows the counts a live cell dies with: isolation (below Survival),
overcrowding (above it), and any counts in between that Survival leaves out.

The **Seed** popover takes the cells from a **Shape** (cube, tetrahedron, octahedron, Perlin or
Worley noise, or a preset's cells), a **File** (a seed file's cells, or a simulation file's
without its rules) or a **Design** (the seed editor, [below](#designing-a-seed)); the rules in
the Rules box stay. The presets are simulations, each a seed with its own rules: **Cube10**, the
10³ cube the lab opens on under the default rules, a dense mass that keeps swelling outward; or
**Spreading noise**, 224 cells under B7,13,14/S0,2-6,9,13,19,23,24 that look like chaotic noise
yet keep spreading. The Speed contest runs Cube10. Under **Ships**, nine small seeds each become
a ship, a pattern that flies off returning to its own shape: straight ones of period 1 to 12 and
two diagonal ones, each named by its period and speed in c, one cell a generation, the fastest
anything can go. Each description says the generation it becomes a ship and where it flies; the
shapes list their cells too.

A preset's rules are locked, so it is always the same run, and a saved generation's rules and
arena are locked too. The Rules box says what locks them. **Use your own rules**, in the Rules or
Limits popover, keeps the same cells, as a Custom simulation from generation 0, and makes those rules
(and the arena) yours to change.

## Designing a seed

The **seed editor** places cells one by one in the **seed box**: 10×10×10 cells, from −5 to 4
on each axis, around the centre, the box the Discovery contests' seeds go in. In the Seed popover,
**Design**, **Design…** opens it on the seed in use, if every cell of it lies in the box (Cube10
and Spreading noise do); otherwise on an empty box, saying why. To start from a preset's cells,
choose them as the Shape first.

The editor takes over the 3D view, with its tools in a panel beside it (at the foot, on a phone).
The whole box shows at once: live cells as solid cubes, empty places as faint dots. The cursor is
a white wireframe cube, with guide lines along x (red), y (green) and z (blue). The selection is a
yellow box, its live cells tinted and its empty places bright, and the panel names it: "Plane
across z, at z 4: 100 cells, 37 alive." The editor opens on a plane, across x through the cursor,
since a single cell is easily hidden among live ones; 1 selects the cursor's cell alone. The
unbounded mode's run, if it is running, keeps going behind it.

| Key | Does |
|---|---|
| Arrows | Move the cursor across the screen, along whichever axis looks that way from where you stand |
| Page Up / Page Down | Move it away from you, or toward you |
| Click | Move the cursor to a cell; drag to turn the view (Front, Top, Side and Angled buttons too) |
| 1, 2, 3, 4, 5 | Select the cursor's cell, a line through it, a plane through it, a box, or all of it |
| X, Y, Z | The axis a line runs along, or a plane lies across |
| 4, Shift+click | A box runs from a corner to the cursor: 4 sets the corner at the cursor, Shift+click at a cell |
| Space, Enter | Switch the selection: clear it if every cell in it is alive, fill it if not |
| R | Fill the selection at random, at the panel's density (0.3 to start) |
| F | Fade the rest: dim every cell outside the cursor's plane, or outside a box |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo and redo, up to 100 changes |
| ? | List the keys |
| Esc | Close the list, or the editor, without using the design |

The panel has a button for each, and arrows, Away and Near buttons for a touch screen. **Use**
makes the design the seed, under the rules the editor opened with, and restarts the run: the
Seed box reads "Design". **Export** saves the design alone, without rules, as a seed file,
`game-of-life-3d-seed.json`. The editor's **Load…** opens a seed file or a simulation file whose
cells fit the box; a simulation file's rules become the ones Use brings. A saved generation
can't open as a design, since it brings its own rules and arena. A file from Export, Save seed
or Save simulation opens back unchanged.

Three save icons save the run: **Save simulation**, at the end of the Simulation box's name
line; **Save seed**, at the end of the Seed box's; and **Save this generation**, on the Run box's
title line. Each opens a popover that says what the file holds and where it goes before anything
is written. In Chrome and Edge, Save asks where to put the file; in other browsers it downloads,
to the downloads folder.

- **Save this generation** saves the generation on screen, running or paused, as
  `game-of-life-3d-generation-N.json`: a result file, the same file a contest entry is. It holds the
  run's seed, rules and arena, the generation, how the run stands (stopped there, or why it
  ended), the SHA-256 hash of that generation's cells and of the seed, the run's statistics,
  chunk size and browser, and the position of every live cell. The popover shows both hashes.
  `node scripts/verify.mjs` confirms the file by replaying the seed. Loaded with Load simulation…,
  it carries on from that generation, under its own rules and arena; only the memory
  limit comes from the Limits box. Opening the popover takes the generation, so the run can keep going. A
  saved generation holds at most 1,000,000 live cells, so a bigger one isn't saved, and the
  popover says why.
- **Save simulation** saves the seed the run started from, with its rules, as
  `game-of-life-3d-simulation.json`, a simulation file. Loaded with Load simulation…, it runs from
  generation 0, and a Methuselah contest takes it as an entry. For a run carried on from a saved
  generation, it is the first run's seed.
- **Save seed** saves that seed's cells alone, as `game-of-life-3d-seed.json`, a seed file.
  Loaded in the Seed box, under File, it runs under the rules in the Rules box.

Seed and simulation files are JSON: the format and its version, the rules in a simulation file
only, and the live cells as `[x, y, z]` whole numbers. A file saved by an earlier version always
has rules, so it loads as a simulation file. You can also write or edit one by hand:

```json
{
  "format": "morpheus-tech-lab/explore-seed",
  "version": 1,
  "rules": { "birth": [9, 10], "survival": [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
  "cells": [[0, 0, 0], [1, 0, 0], [0, 1, 0]]
}
```

## Limits
**GPU or CPU.** Game of Life 3D (bounded), Rule 30's stacked 3D view and Game of Life 2D compute on your GPU with WebGPU when your
browser has it, and on your CPU when it doesn't; both give exactly the same generations, cell
for cell. Abelian Sandpile settles a large initial sand on your GPU, about ten times as fast as
the CPU (1,000,000 grains in 3D in about a third of a second), to exactly the same pile; each
generation's drop settles on the CPU, which is faster for a small avalanche. Sine Wave always runs
on the CPU, and so does Game of Life 3D (unbounded), in a
background thread. Rule 30 on the flat view runs on the CPU too, in a background thread, where a
row of Rule 30 takes well under a microsecond; there the toggle picks what draws the board. A GPU steps a world of fixed size, and the unbounded world grows with its
pattern, so that mode has no GPU path yet; the routes to one, and what they cost, are talked
through in [Discussion #122](https://github.com/Morpheus-Tech-LLC/morpheus-tech-lab/discussions/122).
Season 0's contests run on the CPU only, on the unbounded engine, so every entrant runs the same
engine. The chip button in the
control bar says where the next run computes (GPU or CPU) and turns GPU compute off or on; your
browser remembers the choice. If the GPU can't be used, the button is disabled and says why.

**Which browsers have WebGPU.** Chrome and Edge 113 and later on Windows, macOS and ChromeOS
(121 and later on Android), Safari 26 and later, and Firefox 141 and later on Windows (later
versions add macOS). On Linux most browsers still keep it behind a flag. WebGPU only runs on a
secure page: HTTPS, or `localhost` when you run the lab yourself.

**Measured.** 100×100×100 grids over 100 generations, in Chromium on a laptop with an AMD
Ryzen 5 5500U and its integrated Radeon GPU:

| Run | CPU | GPU |
|---|---|---|
| Game of Life 3D (bounded), default seed (a 10³ cube) | 6.4 s | 0.6 s |
| Game of Life 3D (bounded), 30% of all cells alive | 5–6 min | 5–6 s |
| Rule 30 2D | 0.6 s | 0.1 s |

**Size and generations are advice, not caps.** Game of Life 3D (bounded), Rule 30's stacked 3D
view, Sine Wave and Abelian Sandpile take any size and any number of generations. Rule 30 on the
flat view keeps only the board shown, so it has no estimate: it runs without end. The range beside the size and
generations fields in the Grid popover is what a typical laptop runs comfortably at the other settings; click it for the
run's memory estimate, the ranges for a typical laptop (1.5 GB) and a strong desktop (4 GB), and
what happens past them: a slower precompute, a stuttering view, and at last the browser refusing
the memory, which stops the run with a message, or closing the tab, which no page can catch. Above
an estimate of 2 GB, Apply asks before it starts. The estimate counts every grid exactly; the live
cells it can only guess before the run (Game of Life 3D (bounded)'s guess follows the default
rules). Abelian Sandpile drops at most 100,000 grains in a run flat, and 1,000,000 in 3D, its
initial sand and every generation's grains together: on a flat pile the topplings grow with the
square of the grains, so 100,000 settle in a few seconds and ten times as many would take minutes,
while in 3D 1,000,000 settle in a few seconds. A flat pile keeps one byte a cell of its one layer
per frame, not a whole cube.

**Where it stops now.** With the GPU, computing the generations is no longer the limit. The
whole run is kept in memory so you can scrub and reverse it: one byte per cell per generation,
plus about 40 bytes of JavaScript memory per live cell per generation for drawing. A browser tab
gets about 4 GB of JavaScript memory, so a run with around 100 million live cells in total
(summed over all generations) is the most a tab holds. A dense 100³ run (36 million live cells
in total) takes about 1.5 GB and fits; the same density at 150³ runs the tab out of memory.
Drawing slows first: a frame with half a million live cells takes about 0.1 s to draw, so a
dense 100³ run plays back at about 9 frames a second. On the CPU, a 100³ grid over more than
100 generations is still more than a typical laptop handles comfortably.

## Command-line scripts

Run them from a clone of the lab, after `npm install`.

`node scripts/verify.mjs <result.json>` checks a result file from the
unbounded engine, or a generation saved from Game of Life 3D (unbounded), by replaying it (try it on `test/unbounded/fixtures/example-result.json`).
A contest's result is checked against its contest as well, and its score printed. A run that
settled (died out, or repeated, as a Methuselah result does) is replayed with the same settle
detector as the run, to confirm it first settled at the file's generation; its score prints as
"settled at generation 1,234 (period 2)" or "died at generation 1,234". A Classic Methuselah
result's ships leave the arena in the replay as they did in the run, and its departures print as
"2 ships left, at generations 140 and 412": the file's list must be the replay's. Speed's results
can also be checked by lookup: `node scripts/reference-hashes.mjs --contest speed-1 --to 1000 --out speed-1.table`
makes the table once, and `node scripts/verify.mjs <result.json> --table speed-1.table` looks a
result up in it. It takes several files at once, so `node scripts/verify.mjs public/hall-of-fame/results/*.json`
re-verifies the Hall of Fame; `npm test` checks each entry in `src/unbounded/hall-of-fame.json`
against its result file.

`node scripts/wireworld.mjs` is Wireworld 3D's circuit builder: `build <circuit> out.w3d` writes
a built-in circuit as a file the circuit editor opens (`list` names them), `rule30 --cells 21 --seed 10`
builds the Rule 30 machine with other cells or seeds, `life pattern.rle out.w3d` builds the Game of
Life computer seeded with a pattern of up to 8 × 8 cells, and `search <part>` finds the parts again as
the lab's were found: `diode`, `or`, `xor`, `andnot` or `and`, in the window each was found in.
