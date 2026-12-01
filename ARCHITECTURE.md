# morpheus-tech-lab — Architecture

## System topology

A static single-page site. There is no server logic and no database: every simulation runs
in the visitor's browser tab, on its GPU with WebGPU where it can and on its CPU otherwise, and
closing the tab discards everything. The only thing stored is one setting in the browser's
local storage: whether GPU compute is on.

```
 maintainer: npm run deploy ─► vite build ──► dist/ ──► gh-pages branch
                                                          │  GitHub Pages
                                                          ▼
                                   lab.morpheustech.net  (public/CNAME; DNS CNAME
                                                          lab → morpheus-tech-llc.github.io)
                                                          │  static files only
 ┌──────────────────────────── Browser tab ───────────────▼─────────────────────┐
 │ index.html ── main.js ── initSimulation() ──► matrixFunctions                │
 │                              │                 generateSimulation()          │
 │                              │                 ├ 1. GPU: gpu/engine, WGSL    │
 │                              │                 └ 2. CPU: the rest, if any    │
 │                              │                        │                      │
 │   controls.js ──writes──► state (state.js) ◄── history: Grid3D[0..N]         │
 │   gpu/computeControl.js ── state.gpuCompute     gpu/device: the GPUDevice    │
 │                              │                                               │
 │   time.animate() ──► simulationModel.updatePoints() ──► Three.js Points      │
 │                                     space.js: scene, camera, OrbitControls   │
 │   └ in the unbounded mode: explore.exploreFrame() ──► explore/view.js        │
 │   └ in a flat mode: flat.flatFrame() ──► flat/view.js, on its own canvas:    │
 │     WebGPU (shaders/flatView.wgsl) or WebGL2, the board's words as they are; │
 │     the run: flat/run.worker (loop, history, life), its frames back; on the  │
 │     GPU, the loop on the page, flat/gpuEngine.js (shaders/life2d.wgsl);      │
 │     Paint: flat/painter.js over the view (paint.js, rle.js); Use: new run    │
 │                                                                              │
 │ main.js opens Game of Life 3D (unbounded): hud.startFromSetup() ─►           │
 │   startExplore() ── unbounded/                                               │
 │   driver ◄──► run.worker; explore/hud.js: the boxes' settings (state.explore)│
 │   └ seed editor open: editor.editorFrame() ──► explore/editorView.js, drawn  │
 │     into the same renderer, only on change                                   │
 │   (a Web Worker: World + step, one generation at a time; snapshots back)     │
 │ Contests mode: contests/contests.js ─► panel.js ─► speed.js (SpeedRun) ──►   │
 │   run.worker, timed, which makes the result file; verify.worker for Verify   │
 │   └ Watch: watch.js ─► run.worker, a replay (keyframes, seek, its hash);     │
 │     contestsFrame() ─► watchFrame() ──► explore/view.js                      │
 │   submit.js: the mailto: link; hallOfFame.js ◄── hall-of-fame.json, whose    │
 │     result files (public/hall-of-fame/results/) Watch fetches and replays    │
 │ Guide: guide/guide.js ─► steps.js, scenes.js on its own 2D canvas; animate() │
 │   draws nothing behind it; the 3D steps run unbounded/ World + step          │
 │ Atlas: atlas/atlas.js ─► paper.js ─► counts.js; markup.js to the DOM; step 6 │
 │   of the guide links in; animate() draws nothing behind it                   │
 └──────────────────────────────────────────────────────────────────────────────┘
```

The company site, https://morpheustech.net, links here, and the lab's company panel (opened
from any Morpheus Tech logo) links back to it. Nothing here calls any Morpheus service.

## Domain model

**`Grid3D`**: a dense cube of `size³` cells (`Uint8Array`) plus `active`, the list of
non-empty cells the renderer draws.

**History**: `state.simulationData`, one `Grid3D` per generation, from 0 to `generations`.
It is computed in full before playback.

**Simulation mode**: each mode turns a seed into a history.

| Mode | Space | Evolve step |
|---|---|---|
| Game of Life 3D (bounded) | `size³`, 26 neighbours | `convolve3D()`: birth 9–10, survival 5–15 by default; separate corner, edge and face rules when wrapping is off |
| Rule 30's stacked 3D view (`rule30Stack`) | the 2D variant, a layer a generation | `evolveRule30_2D()`; `evolveRule30()` (1D) is no longer reached: Rule 30 (1D) is drawn flat (#215) |
| Sine wave | `size³` | `generateSineWaveGrid()`: an analytic field per generation, no state carried |
| Abelian sandpile | `size²`, 4 neighbours, or with 3D on (#229) `size³`, 6 face neighbours; an open edge | `runSandpile()` (`src/sandpile/`, #219): the initial sand settles at generation 0; each generation drops its grains at the centre, and cells holding as many grains as they have neighbours (4 flat, 6 in 3D) topple, each giving a grain to each neighbour; grains past the edge fall off. A frame is saved after a drop only when it sets off an avalanche, then the settled pile, one byte a cell |

Game of Life 3D (bounded) and Rule 30's stacked view also run on the GPU (`src/gpu/engine.js` and the
WGSL in `src/shaders/`), with one compute dispatch per generation; so does Game of Life 2D
(`src/flat/gpuEngine.js`, `life2d.wgsl`, #213). The sandpile settles a large initial sand on the
GPU (`src/gpu/sandpile.js`, `sandpile.wgsl`, #230), in parallel passes until no cell is left to
topple, and its generations' drops on the CPU. The GPU gives exactly the
CPU's grids; the CPU functions above are the reference.

**Flat board** (`src/flat/board.js`, shown by Game of Life 2D, #210): a `width × height` board
of cells, bit-packed 32 to a `Uint32` word, row after row, with y down as in an image. Cell
(x, y) is bit `x & 31` of word `y * stride + (x >> 5)`; a row's unused high bits stay 0. The flat
view draws these words as they are, so a board is uploaded, not converted, and the engine steps
the same layout.

**Flat run** (`src/flat/`, #212): Game of Life 2D's run, on the CPU in a Web Worker (`run.worker.js`,
`loop.js`). `LifeStepper` (`life.js`) makes the next generation 32 cells at a time: each row's
west and east neighbours are the row's words shifted, and a tree of bitwise adders sums the
eight neighbour rows into four bit-planes of each cell's count, which the rule reads. The board
wraps around or has walls. `ReferenceLife` (`reference.js`), one byte a cell, is what the tests
check it against. `FlatRun` (`history.js`) goes backward: it keeps generation 0, a keyframe every
K generations under a byte budget (thinning as K doubles, as `unbounded/keyframes.js` does), and
the latest generations it passed through; a generation in neither is rebuilt forward from the
keyframe before it. The page sends play, pause, step, seek and rate, and draws the latest frame
the Worker posts, at most about 60 a second. On the GPU (#213), `FlatRun`'s engine is
`gpuEngine.js`, `shaders/life2d.wgsl` steps the board, and the loop runs on the page (below).

**Rule 30 on the flat view** (`src/flat/`, #215): Rule 30 is a flat mode, with its settings in
`state.rule30` (`rule30Setup.js`): 1D, or with 3D on the lab's 2D variant, each with its own board
and seed. `rule30.js` steps whole words: `rule30Row()` makes a row as left XOR (centre OR right),
and `Rule30Stepper2D` steps the 2D variant (each row's Rule 30 result, XOR the rows' above and
below), checked against `ReferenceRule30` (`reference.js`). The 2D variant runs as Game of Life
2D does, a `FlatRun` over a `CpuEngine` with that stepper. Rule 30 (1D) runs as a `LineRun`
(`line.js`): the board the view draws is a window of the latest `height` rows, which fills from
the top and then scrolls up a row a generation, without end. It keeps only row keyframes, every K
rows under a byte budget; a step back brings the row before the window's top back in, made
forward from a keyframe, and a jump builds the window again from its top row. The loop picks the
run by the start message's `automaton` (`makeFlatRun()`). While the window's top row is
generation 0, the view's seed-row tool (`painting: false`) takes clicks there: each switches a
seed cell, and the run starts again and goes to the generation it was at. Rule 30 computes on the
CPU only; the GPU toggle picks the view's backend. Its stacked 3D view is the precomputed mode
`rule30Stack`, the 2D variant as `generateSimulation()` ran it before, opened from the Board
popover; its Grid popover goes back to the flat view.

**Painting** (`src/flat/`, #214): Paint, in the Board box, pauses the run and opens the paint
panel (`painter.js`) on the board shown. `PaintModel` (`paint.js`) holds a copy of the board and
its history: draw and erase, lines, rectangles, filling a selection at random or clearing it, and
stamps turned and flipped. Each change keeps only the words it touched, before and after, so
undo costs bytes in proportion to what changed, not a board a step. While the panel is open the
view hands one pointer's drag to the panel's tool (`FlatView.setTool()`), and a 2D canvas over
the board shows what a drag would do. Use makes the painted board the seed (`patternSeed()`, in
`state.flat`), and starts a new run from it in a fresh Worker, in the same view. Patterns come in
and go out as RLE (`rle.js`), the text format Life programs share, and through the clipboard.

**Wireworld 3D** (`src/wireworld/`, #220): circuits in a box of `width × height × depth` cells,
y up, with walls. Wireworld's four states are empty, wire, electron head and electron tail; a
head becomes a tail, a tail wire, and a wire a head when 1 or 2 of its 26 neighbours are heads.
In one layer those 26 are 2D Wireworld's 8, so a 2D circuit runs unchanged in any layer, and a
wire crosses another by rising two layers over it. An empty cell never changes, so a `Circuit`
(`circuit.js`) keeps only the conductors, sorted by their place in the box, with each one's
conducting neighbours, and `WireStepper` counts the heads' neighbours only: a step costs what the
electrons do. A generation is the conductors' states, a byte each; the run is a `FlatRun` over a
`WireEngine` (`engine.js`) in the flat modes' Worker loop, so it goes backward from keyframes
as Game of Life 2D does. The view (`view.js`) places a point per conductor once and recolours
them each frame. `reference.js` steps every cell of the box, and a separate 2D Wireworld, for the
tests. Circuits are drawn in code with a `Sketch` (`sketch.js`); the built-in ones are in
`examples.js`.

**Parts, the builder and the gallery** (`src/wireworld/`, #237): the lab's circuits carry a
pulse at most every 6 generations, each pulse a slot. The parts (`parts.js`), a diode, OR, XOR
and AND-NOT, were found for the lab by searching every way of filling a few cells between wires,
keeping those that hold their truth table slot for slot at that period over random inputs and
never send a pulse back up an input; AND is two AND-NOTs, a half adder an XOR and an AND, a full
adder two half adders and an OR, a memory cell a loop through an OR (set) and an AND-NOT (reset).
A part's latency equals its width, and a wire drawn forward carries a pulse one cell along x a
generation, so a signal's lag, its generation less its x, holds along it; the builder
(`builder.js`) times a circuit by lags: it adds lag with steps along z between diagonals, lifts a
wire two layers to pass over another, forks a wire, and refuses a wire that touches anything else.
Where wires are many, it finds a forward wire by search (`findWire()`): column by column, each
step one cell along x and at most a row and a layer aside, every cell clear of all but its own
neighbours, so it keeps its lag and goes round, over or under what is already drawn.
A clock is a ring that plays a pattern of slots from its tap; its electrons are placed by
simulating the ring. The gallery (`gallery.js`) drives each part with clocks, and the tests check
what reaches its output against its truth table.

**The Rule 30 machine** (`src/wireworld/rule30machine.js`, #238): Rule 30's cells, 16 rows apart,
each an OR (centre, right) and an XOR (left). A cell's state is a stream, a pulse in every slot or
none, going round a loop: from the XOR's output back west five layers up, down, through an OR
that lets a seed in, and on to the cell's own OR and its neighbours' inputs, the branch to one
side lifted over the other's. Every branch runs forward, so a cell's three inputs arrive with one
lag; every loop takes the same time, a whole number of slots, so one lap is one generation for
every slot at once. A cell that starts at 1 has a magazine, a straight wire with a pulse a slot,
which empties into its loop in the first lap. A wire forks two ways at a cell, never three: the
cell after a three-way fork sees three heads, and stays quiet. Each cell's state, just past the seed's
OR, also climbs four layers, runs east over the machine and comes down into a meander on the
floor, about as long, a generation, as it is wide, a cell: its lit blocks draw Rule 30's triangle,
from the seed on. The machine hands the view a camera (`frameCamera()`'s framing): straight down
on the meanders, the seed's generation at the top. `scripts/wireworld.mjs`
builds circuits on the command line and reruns the parts' search (`search.js`).

**A Game of Life cell** (`src/wireworld/lifeCell.js`, #244, a piece of the Game of Life computer,
#239): B3/S23 from 9 inputs, a cell's 8 neighbours and itself. Three full adders and a half adder
count the neighbours; a full adder adds the sums, giving the count's bit c1; a full adder and a
half adder add the carries, giving c2, and an OR their carries, c4. The next state is
(c2 AND NOT c4) AND (c1 OR self), a count of 8 reading as 0. A carry leaves its adder 4
generations behind its sum, so c2 is held back 6 to meet AND-NOT, and c1 OR self 8 to meet AND:
the next state leaves 12 generations after its inputs' lag. The parts are stacked in bands of
layers, 4 apart, not spread over rows, so that a board of cells can sit close in rows and layers:
a cell is 27 rows by 11 layers, its 9 entries on one column of its west face.

**The Game of Life computer** (`src/wireworld/lifeComputer.js`, #245): 64 cells on an 8 × 8 board
that wraps, columns along z and rows along y, 34 rows and 14 layers apart. As in the Rule 30
machine, a cell's state is a stream round a loop, a pulse every slot while it lives: out of its
logic at the east end, back west in a channel two layers above it, round, and east again as its
trunk, which forks to the 9 cells that read it. Every link runs forward, so a cell's 9 inputs
arrive level whatever their lengths, and every loop is the same, a whole number of slots (1,782
generations): a lap is a generation of Life. The links go through stages, each in its own stretch
of x, so that wires that move only ever move side by side: a comb gives each kind of link its own
row; in stage z each drops to a layer for which way it moves along z, and moves a column of blocks,
or the board's width the other way to wrap; in stage y it moves a row of blocks along its own row;
then it turns to its entry. Two diagonals side by side two rows apart touch, so the last turns are
staggered. The seed is every slot's: the circuit is built empty, run for a lap with a pulse a slot
put into each live cell's loop, and the board as it then stands is generation 0. Each cell's state
also runs east into a lamp, two zigzags, one behind the other, on a screen in the x-y plane, 14
cells a lamp each way, which the view frames from in front (`frameCamera()`'s `front`). Its box is
30 million cells, too big for an array as big as the box, so its circuit finds neighbours with a
Map; building it takes about 2 seconds, and the gallery builds each seed once a page.

**The circuit editor** (`src/wireworld/`, #236): Edit…, in the Circuit box, pauses the run and
opens the editor over the 3D view on the generation shown. `WireDesign` (`editorModel.js`) holds
the box, one byte a cell, and works as the seed editor's model does, for any box and four states:
a selection (a cell, a line, a plane, a box or all) is painted with the brush. An undo step keeps
only the cells a change touched, before and after; a resize or an opened file keeps the whole box
once. The view (`editorView.js`) draws conductors as cubes and the working plane, the one through
the cursor across the axis, as a lattice of dots; the rest of the box is shown, faded or hidden,
which shows one plane at a time. A click picks a cube, or the working plane's cell under the
pointer. Circuits are saved and opened as text (`format.js`), a run length per row and layer, read
as untrusted data. Use makes the circuit Your circuit, in `state.wireworld`, and runs it from
generation 0.

**Unbounded world** (`src/unbounded/`, shown by the Game of Life 3D (unbounded) mode): Game of Life 3D without edges.
Space is divided into chunks of 16³ cells (8³ or 32³ also work), held in a `Map` from chunk
coordinate to slot. A chunk is allocated when live cells reach it and released once it is empty.
Each slot lives in a large slab (64 MB by default) and holds two copies of its chunk, the
current generation and the next. `step()` advances every chunk by one generation together, then
checks the limits; it keeps no history. Rules are any birth and survival counts except B0.
An optional arena ends the run when a cell would be born outside it, or, with `wrap` (#114), is
a torus: its opposite faces are neighbours, so a chunk its faces run through reads its border
from across the wrap and computes only its cells inside, and nothing is born outside it.
With `walls` (#119), it is closed instead: past a wall is empty, nothing is born outside, and a
cell on one, two or three of its faces follows the face, edge or corner rule, counting only its
real neighbours (17, 11, 7). Only the chunks its faces run through do anything different: they
run the step's loop over their cells off the faces, then a second loop, by region, over the wall
cells, so a world without walls runs the loop unchanged.
`ReferenceWorld` is a deliberately simple engine for the tests to check it against, wrapping, with
walls or neither; a wrapping arena of side N also gives exactly `convolve3D()`'s N³ grid with
wrapping on. With wrapping off, `convolve3D()`'s grid is closed by walls the same way (#125), so
an N³ grid with corner, edge and face rules gives exactly the reference's cells with those walls
round the grid; the tests check it there, not against the chunked engine.
A run (`run.js`) steps a world in a Web Worker (`run.worker.js`), either until a deadline (a
timed run: only generations completed before it count) or until stopped (an open-ended run,
which can also pause, step one generation and cap its rate). On the page, `EngineDriver`
(`driver.js`) starts each run in a fresh Worker, sends its commands, and receives statistics
(at most four times a second) and, on request, snapshots of the live cells, or past a budget
of cells, of the chunks that hold them.

**Game of Life 3D (unbounded)** (`src/explore/`): the mode that shows the unbounded world. Its seed is one of the
shapes, lifted into world coordinates around the origin (`seed.js`), a preset with its own rules
(`presets.js`), or a seed file, JSON with the rules and the cells. A preset or a seed file
replaces the shape and the rules. Presets may have a group, which the Preset and shape lists show
as an optgroup: the nine Ships (#105), found by #100's search, each record when they become a
ship, with what period and shift.

The unbounded mode's settings (#69) are one value, `state.explore`: the seed's source and its cells, the
visitor's rules, the arena, what happens at its edge (`edge`: `'end'`, `'ships'`, #103, `'wrap'`,
#115, or `'walls'`, #119, with the walls' rules in `walls`) and the memory limit (`setup.js`, with no DOM). With an arena and `'ships'`, `worldOf()` gives the Worker's world
Classic Methuselah's departure rule (`SHIP_PERIOD`, 32, read from the contest), so a run lets
ships leave, settles or ends as `emits` where the contest's would; the run's statistics count the
ships that left and the last one (`departed`, `lastDeparture`), which the Run box and a note show.
A saved generation carries on without the rule, as it was saved: Save this generation refuses
once a ship has left (`save.js`'s `shipsLeftReason()`), since a result file without a contest
can't say that ships leave, and before then the run has stepped exactly as one without it. With
an arena and `'wrap'`, the world has `wrap` (#114), a torus; the view draws its arena dashed, and
Save this generation refuses throughout (`WRAP_SAVE_REASON`), since no result file or contest
wraps. With `'walls'`, the world has `walls` (#119), the corner, edge and face rules; the view
draws the arena brighter, and Save this generation refuses throughout (`WALLS_SAVE_REASON`).
A saved generation's edge is always `'end'`. From it come what each
HUD box shows, what is locked (a preset's rules; a saved generation's rules and arena) and the
config `startExplore()` takes. A change never edits it in place: each popover's Apply gives a new
value, or the reason it is refused, checked by building that config, and restarts the run.
`hud.js` wires the gears in the Simulation, Seed, Rules and Limits boxes' titles to their
popovers, the save icons, and the folding of every HUD box, and `popover.js` keeps one popover
open at a time, the save popover too. A seed is only cells, and a simulation is a seed and its
rules (#130): the Simulation box holds the Seed and Rules boxes as its two parts, and names the
simulation in use (`simulationOf()`: a preset whenever the seed and rules are a preset's, a
loaded file's, a saved generation, or Custom). Its popover sets both, from a preset or Load
simulation… (`simulationFile()`); the Seed popover sets only the cells, from a shape, a file
(`fileSeed()`, which takes a seed or a simulation file's cells) or a design, and the rules in use
stay. The unbounded mode's Run box only reports.

**The HUD in every mode** (#130). There is no settings dialog. The HUD is one panel: its title
names the mode, and its gear, or the control bar's, opens the Mode popover (`hudSettings.js`);
under it come the mode's boxes. In the precomputed modes, `hudSettings.js` wires the Grid, Seed
and Rules boxes' gears to popovers whose Apply sets `state` and runs `initSimulation()` again,
asking first above a high memory estimate (#123); each mode keeps its own settings, so switching
back to one runs it as it was.

**The seed editor** (#70) designs a seed in the seed box, `SEED_BOX` in `contests.js`, which `seed.js` re-exports (cells −5 to 4
on each axis), where the Discovery contests' seeds go. The Seed popover's Design… opens it on the
seed in use (`designOf()`); so does a Methuselah contest's Design a seed…, after setting the
contest's arena. `editorModel.js`, with no
DOM and no Three.js, holds the box as 1,000 bytes, the cursor, the selection (every kind is an
axis-aligned box of cells), switching, random fill and 100 steps of undo and redo, and works out
which axis each movement key takes from the camera's right, up and viewing directions: each
screen direction takes a different axis, the assignment that matches them best. `editorView.js`
has its own scene, camera and orbit controls, but draws into the lab's renderer, so there is
never a second WebGL context: one instanced mesh for the live cubes (another for the faded ones),
points for the lattice, boxes and lines for the selection and the cursor. It draws only when
something changes. While the editor is open, `time.animate()` calls `editorFrame()` instead of
`exploreFrame()` and the main render, and the unbounded mode's camera controls are off; the run's Worker
keeps going. `editor.js` holds the panel, the keys and picking. Use goes through `useDesign()`,
which makes the seed `{kind: 'design', cells}` with the rules the editor opened with (or those
of a simulation file it loaded, `designFile()`), and restarts the run as a popover's Apply does.
Export writes the design alone, as a seed file.

`explore.js` runs it through `EngineDriver`, with no history:
`state.simulationData` stays null. `view.js` draws the latest snapshot in a point buffer that
grows with the pattern, or the occupied chunks as boxes past 300,000 cells, and moves the camera
to keep the pattern in view (`framing.js`). In the 2D view it asks the Worker for one plane of
cells; the slice slider spans the pattern's extent on that axis. The unbounded mode's runs *settle*
(`settle.js`, #93): the run ends when every cell has died, or the cells repeat in place those of
one of the last 10,000 generations. The engine keeps a 64-bit fingerprint of the cells
(`World`'s `fingerprint` option), and a match only proposes a repeat: the candidate generation is
rebuilt from the nearest of the settle detector's own keyframes (`keyframes.js`) and compared
with the current cells, cell for cell, before the run ends. A false match costs that comparison,
and the run carries on. The Worker then replays the cycle once to send its frames, which the view
loops while the count stays put.

**Saving** (`save.js`): Save this generation (on the Run box's title line), Save simulation and
Save seed (at the end of the Simulation and Seed boxes' name lines) open one popover, which moves
beside the box of the icon that opened it. **Save this generation** asks the Worker for every
live cell of the current generation, with the statistics of the same moment (a snapshot whose budget is 1,000,000 cells, so a bigger generation comes back as chunks
and isn't saved), or takes the cycle frame on screen, and makes a result file from it
(`resultFromCells()`): the run's definition with its first seed, the generation, the ending, both
hashes, the details and the cells. **Save simulation** writes the run's first seed and its rules
as a simulation file, and **Save seed** its cells alone as a seed file: one format (`seed.js`),
with `rules` or without. A file saved before #130 always has rules, so it reads as a simulation
file. Save writes through the browser's save dialog (`showSaveFilePicker()`) where there is one,
or as a download. Load simulation… reads a simulation file or a saved generation
(`readSeedOrSave()`); a saved generation is checked against its hashes, and its run starts with those cells at that generation (the Worker's `from`), under the
file's rules and arena, keeping the first seed in its config, so a later save is still a result
of that seed.

**Results** (`canonical.js`, `verify.js`): a run's state at one generation, as canonical bytes: a
header (sorted JSON: the format's version, the generation, and the run's whole definition, which is
its contest id, rules, seed, arena and the limits stated in the pattern's terms) and a body (the
live cells sorted by z, y, x, as zigzag varints of the difference from the cell before). Its
SHA-256 hash goes in a result file, beside run details (timings, statistics, browser) that are
outside the hash. A result may also carry `cells`, the live cells at its generation, and
`seedHash`, the hash of generation 0 under the same run; `checkResultHashes()` confirms both
without a replay, so an edited file fails. The unbounded mode's Save this generation writes them, so Load simulation…
can carry on from the generation. `verifyResult()` replays the run from its seed to the stated generation and
compares hashes, and checks an ending the pattern decides by taking one more step; with a
reference table (every generation's hash, made once by `scripts/reference-hashes.mjs`) it looks
the hash up instead. A settled result (`died`, `repeat`) can't be checked that way, since a still
life formed at 100 also equals itself at 500: it is replayed from the seed with the same settle
detector as the run, and verifies only if the run first settles at its generation, with its
ending (and its score's period), and the cells there match its hash. A table can't show settling,
so with one such a file is not checked. `scripts/verify.mjs` runs it in Node.

**Contests** (`contests.js`, #40): each contest is data, with a versioned id (`speed-1`), its
kind, what it fixes (rules, seed or seed box, arena, limits), its chunk size and, for Speed, its
seconds. **Methuselah** (`methuselah-1`, #41) fixes the 64³ arena (`DISCOVERY_ARENA`, cells −32 to
31), the 10³ seed box and a budget of 10,000 generations, with chunk size 16, and takes the
entry's rules (any but B0) and seed (1 to 1,000 cells in the seed box, never shifted; `runFor()`
refuses an empty seed or a cell outside the box). A run is a settling run in the arena: it scores
`{generations: h, period}`, h being the first generation of the state or cycle it ends in, once
that cycle closes within the budget (a death is a cycle of period 1), so the top score is 9,999.
Reaching the arena's edge or the budget scores nothing. Entries rank by generations, then fewer
seed cells (`compareMethuselah()`), then the earlier submission. Under B1 a pattern always
reaches the edge, by generation 37, so `methuselahWarnings()` warns of it.

**Classic Methuselah** (`classic-methuselah-1`, #100) is Methuselah with one rule changed: a ship
may leave the arena. It fixes what Methuselah fixes, plus `departures: {period: 32}`, which isn't
in the run's definition: `departuresFor(run)` reads it from the contest, through `run.contest`, and
a World built with it lets ships leave (`departures.js`). When the step from generation t would
bring a cell to life outside the arena, the cells split into islands (cells within 2 of each
other on every axis, directly or through others, which can't affect each other's next
generation). Each island next to such a birth is run alone, with no arena, for up to 32
generations: it is a ship if its cells come back shifted by some d ≠ 0, at the least such period
s. If every one is a ship moving out through each face its births cross, each is deleted and
recorded, `{generation: t, period: s, shift: d, cells}`, and generation t + 1 is computed without
them; otherwise the run ends at the edge, as Methuselah's does. Generation t itself keeps the ship
(the deletion belongs to the step), so keyframes, rebuilds and replays meet the same departures.
A ship in flight is part of the pattern, so a run settles only once its last ship has left, and
a cycle with a departure in it (a gun) ends as `emits`, with no score. The rule needs no catalogue
of known ships, so it works under any rules. A result lists its `departures`, outside the hash
like the score, even when none left; `verifyResult()` replays them with the run and compares the
list, departure for departure. It ranks as Methuselah does, on a board of its own.

`runFor(contest, entry)` makes a run's definition from the contest's fixed parts and the
entry's rules and seed, so a contest's result states its whole run like any other. A contest's
result adds a `score`, outside the hash: Speed's is `{generations, ms}`, where `ms` is the time to
reach the 1,000-generation ceiling, and null for a run the 6 seconds ended. A Speed result also
carries its `details.timeline` (#148): the generations completed over the run, as `[ms,
generation]` points in whole milliseconds on the Worker's clock, from `[0, 0]`, neither falling,
at most `MAX_TIMELINE_POINTS`: the points the run's chart draws (`SpeedRun.timeline()`). Like the
time it is self-reported and outside the hash; `readResult()` checks its shape, and
`checkContest()` that it ends at the file's generation, within the 6 seconds, and that no other
kind of result has one. A file without one still reads and verifies. `verifyResult()`
first runs `checkContest()`: the run must be `runFor()` of its contest, with its own rules and
seed, and the score must follow from the generation and ending; then the replay, or the table,
confirms the generation. A contest the lab doesn't know isn't checked. The table for Speed is
made from the contest itself, with `scripts/reference-hashes.mjs --contest speed-1 --to 1000`.
The browser's name and version in a result's details come from `src/browser.js`, and are never
checked.

**The Contests mode** (`src/contests/`, #77). Season 0 (`SEASON` in `contests.js`, #130) is
three contests: Speed, Methuselah, and Classic Methuselah (#102, which took Contained chaos's
place), each a contest in the code too (`contests.js`'s `CONTESTS`, an id such as `speed-1`, and
a result file's `run.contest`, which is hashed). All three close at the same instant, 11:59 PM
Central Time on 31 March 2027 (`closes`). It is a sixth mode, opened from a compact banner
left of the company logo, which also gives the date entries close ("Closes TBD" while `closes` is
null). It has nothing to set, so one click opens it (`enterContests()` in `controls.js`), and the
Mode popover has no Contests option. In Contests the banner stays, pressed; a click on it,
or Esc, goes back to the mode it was opened from (`leaveContests()`). Like Game of Life 3D (unbounded), it never reaches
`initSimulation()`. `contests.js` starts it in an empty scene and
shows the panel (`panel.js`) in the middle of the screen; `animate()` then draws nothing, and only
moves the countdown (`contestsFrame()`). The panel lists the contests as square cards, each kind
in its own colour and logo (`looks.js`), opens Speed's page, runs it
(`speed.js`'s `SpeedRun`: a timed run in a Worker, with the contest's chunk size and its ceiling as
the generation limit) and shows a clock whose arc empties over the 6 seconds, the statistics, and
a chart of the generations completed over time (each at the moment it was completed, the Worker's
`generationMs`, so a generation discarded at the deadline never stretches the line past 6
seconds), with axes rescaled as the run climbs
(`format.js`'s `chartLayout()`, tested in Node). The results card leads with the score, sized for
a screenshot, then the same chart, with its data as a table. When the run ends, `SpeedRun` scores it from the run's
own end reason and statistics, and asks the Worker for the result file (`run.js`'s `result`
message, `resultOf()` there), so the page never holds the cells. **Verify a result** reads a
file and checks it in its own Worker (`verify.worker.js`, running `verifyResult()`). The panel sets
only `textContent`, so nothing from a file is read as HTML. Leaving the mode closes the panel and
terminates its Workers.

**Methuselah's page** (#94). `panel.js` gives Methuselah its own page: the entry, what the contest
fixes, its four endings, the Hall of Fame and how it runs. The entry is a seed and its rules,
kept per contest while the panel is open. **Load simulation…** reads a simulation file
(`seed.js`'s `parseSeedFile()`, as untrusted data; a seed file, with no rules, is refused) and
passes it through `runFor()`, which refuses a B0 rule,
an empty seed or a cell outside the seed box with the reason, shown before Run; a B1 rule gets
`methuselahWarnings()`'s warning. **Design a seed…** calls back into `controls.js`
(`designInExplore()`, handed to `startContests()`), which sets the unbounded mode's arena to the contest's,
with ships leaving at its edge for Classic Methuselah and not for Methuselah, and never wrapping (`setup.js`'s
`contestArena()`; a saved generation keeps its own), starts Game of Life 3D (unbounded) and opens the
seed editor (`hud.js`'s `openSeedEditor()`) with a note on the contest; the panel remembers the contest, so the
banner comes back to its page. A Methuselah Hall of Fame entry's **Open seed** (#146) does the
same on the entry's seed and rules, read from its result file as Watch reads it: `designInExplore()`
is given the entry, and `setup.js`'s `entrySetup()` makes it the unbounded mode's simulation, named
for the entry, in the contest's arena. It returns why an entry can't open instead of leaving
Contests, and the panel says so. Speed's entries have no Open seed: its seed and rules are
everyone's. The seed is drawn as cubes in the seed box, seen from above a
corner, with hidden cubes left out (`format.js`'s `seedPicture()`, tested in Node). A run is
`discovery.js`'s `DiscoveryRun`: an open-ended settling run in a Worker, in the contest's arena,
with its chunk size and its budget as the generation limit, and `history`, so the Worker keeps
every generation's live cells (`run.js`'s `history` message, 4 bytes a generation). Nothing
depends on time. The run panel shows a ring that fills over the budget, the statistics and a chart
of live cells by generation (`chartLayout()` without `seconds`: both axes fit the data), from the
statistics while it runs and from the whole history once it ends. `DiscoveryRun` scores the run
from its end reason, generation and cycle (`methuselahScore()`), and has the Worker make the
result file, as `SpeedRun` does. The card's and the email's words come from `format.js`
(`methuselahScoreText()`, `methuselahHero()`, `methuselahEndingText()`) and `submit.js`, which
adds the rules and the seed's cells. Classic Methuselah (#102) shares Methuselah's page, run and
card: its kind is `methuselah`. `DiscoveryRun` builds its Worker's world with `departuresFor(run)`,
so ships leave at the edge as they will in a replay; the run's statistics then count them
(`departed`), and its ended state lists them, without their cells, as the run's `departures`.
The page adds what differs: a sentence and a fact on the ships, a fifth ending (`emits`), the
ships that left on the results card (`departuresText()`) and in the email, and in Watch, which
replays with the same rule, a tick on the scrub bar where each left and a line that follows them
(`watchDeparturesText()`). Verify a result's Worker passes a file's departures back, without
their cells. Contained chaos (#42), a later season's, would add its kind.

**Watch** (`watch.js`, #78) plays a result back in 3D: from the results card, or from a file Verify
a result has read (`readResult()` again, on the page). It hides the panel and starts a *replay* in a
Worker (`run.js`'s `replay` kind): an open-ended run from the result's seed that ends at the
result's generation, with the control bar's pause, step and rate. A replay keeps no history, only
**keyframes** (`keyframes.js`, shared with the settle detector), the cells every K generations (8
at first), under a budget (128 MB of cells): when they pass it, every other one is dropped and K
doubles. A `seek` restores the nearest keyframe at
or before its target, or the seed, and steps on flat out, in the loop's slices, so the scrub
bar's next seek takes over from one still on its way (`seeked` answers both). When the replay
first ends at the result's generation, the Worker hashes its cells under the result's run and
compares them with its hash (`replayed`); a replay a limit of the run's ends early doesn't
match, and one the machine ends (memory) isn't checked. `format.js`'s `selfVerifiedText()` says
which, on Watch's bar and on the card. While Watch is open, `contestsFrame()` calls
`watchFrame()`, which draws with the unbounded mode's `ExploreView` and camera following, and takes the
control bar's view settings as Game of Life 3D (unbounded) does: the grid and the slice from the replay's extent
(`explore.js`'s `fitSlice()`, shared), the orientation and cell size every frame, and the view
toggles call `watchViewChanged()` for a new snapshot. Play and step in
`controls.js`, and the speed slider in `time.js`, go to Watch in Contests, and Esc closes Watch
before it leaves the mode.

**Submitting, and the Hall of Fame** (#79). A static site can't send email, so **Submit by
email** on the results card is a `mailto:` link to lab@morpheustech.net (`submit.js`: the
subject, the template's text and the link, tested in Node). A `mailto:` link can't attach the
result file, and the entry is the file, so the card makes it three numbered steps (#140): **Save
result file** (`explore.js`'s `writeJsonFile()`, Chrome's save dialog or a download), **Open the
email**, which has no `href` until the file is saved, by that button or by Export result, and
**attach the file** by hand, named. Saving and opening are separate clicks because, done in one,
the hand-off to the mail app could lose the download. The email opens in a new tab
(`target="_blank"`): where the browser sends `mailto:` to webmail, a plain link replaced the lab,
and its results card, with the webmail page. The email's text opens by saying to attach
the file, then has only what the entrant fills in; what the result file holds (score, rules, seed,
ships, hash) isn't repeated, and the conditions follow under a rule of dashes, in plain text, since
a `mailto:` body can't carry formatting. Under the steps, folded away, the card shows the address, subject and text with Copy,
for webmail. The text is the lab's promise to an
entrant (the picture's conditions, the public repo, who gets the email address (Morpheus Tech, to reply only, shared only with written consent or as the law requires), Speed's
self-reported timing); CONTRIBUTING.md's "Contest entries" is the maintainers' side of it. The
**Hall of Fame** is data: `src/unbounded/hall-of-fame.json`, `{"entries": [...]}`, each entry
with its contest, chosen name, picture (a path under `public/hall-of-fame/`, or null), score,
browser, the date it arrived, and its result file under `public/hall-of-fame/results/`, and a
Methuselah entry its rules, shown beside its score, and its seed's cell count (`seedCells`), which
breaks a tie in its score; paths
are as the site serves them, without `public/`. `hallOfFame.js` reads it (`readHallOfFame()`,
shape only), ranks a contest's entries (`rankEntries()`: the contest's order, `compareSpeed()`
for Speed, `compareMethuselah()` for Methuselah, then the earlier date, then the file's order,
which is arrival order), and checks an entry against its file (`checkEntry()`: it reads as a
result, passes `checkContest()`, and has the entry's contest, score, browser, rules and seed cells), which `npm test` runs on every entry without replaying;
`scripts/verify.mjs` replays them. Each contest's page shows its top 10, and past 10, **Show all N
entries** opens the panel's `board` view, every entry with no cap, its rows built once as it opens
(#147); Watch and Open seed come back to it, Open seed through `panel.resume`. The lab's logo stands
in for a missing picture, each score led by what ranks it (`format.js`'s `boardScore()`): at
Speed's ceiling every entry has 1,000 generations, so the time leads, to the millisecond the score
holds (`secondsText()`), as on the results card (`speedHero()`), since two places would show
times that rank apart as equal, and Methuselah's generations lead, with its period, rules and seed
cells after them; and Watch fetches an entry's result file from the site and reads it
through `readResult()` like any other.

**Benchmarks**: `scripts/bench.mjs` (#39) measures the engine in Node (chunk sizes, seeds, rules,
a bit-packed step, the dense `convolve3D()` in `denseStep.js`, serialization), times the Speed
candidates through the real run loop, and projects the Discovery worst case, a result file made by
`scripts/bench/worst-case.mjs` that `scripts/verify.mjs` replays. The dev page
`src/unbounded/memory.html` measures what one tab can take in slabs in each browser. Their numbers
pinned the contests' values: the chunk size, Speed's seed, rules and ceiling, the Discovery arena
and budget, and the unbounded mode's default memory limit.

**Seed**: a shape function from `shapeGenerators.js` (perlin, cube, tetrahedron, octahedron,
worley, rule30). Its parameters are in `state.shapeParams`.

## Data flows

**Write path (rebuild).** A control changes `state`, then `initSimulation()`:
1. `state.reset()`
2. `generateSimulation()` computes the full history. For Game of Life 3D (bounded) and Rule 30's stacked view, with
   GPU compute on and a device ready, `evolveOnGpu()` steps the grid on the GPU and reads the
   generations back in batches; the CPU computes any generations the GPU didn't (all of them
   when it's off or unavailable). If a newer rebuild started meanwhile, this one's result is
   dropped.
3. `buildSimulationModel()` sizes a `Points` geometry for the grid
4. The first `updatePoints()` runs, and the loading overlay hides.

**Read path (every frame).** `animate()` runs at about 60 fps. It advances `state.currentGen`
by playback speed and direction, then `updatePoints()` writes the positions and colours of that
generation's `active` cells into the geometry buffers. Orbiting, slicing and auto-rotate change
only the camera or the visible set.

## Architectural decisions

**The guide draws on its own 2D canvas (#159).** Its animations are small, and a 2D canvas with
a dozen lines of projection (`guide/iso.js`) draws cubes well enough, so the guide never touches
the lab's renderer, scene or camera: opening it only stops `animate()` from drawing behind it,
and closing it leaves the lab exactly as it was. It also runs where WebGL can't, so its check
page runs headless. Each animation runs the rule its words describe, and the 3D ones run the
lab's own unbounded engine, so what the guide shows is what the lab does. Its claims are data,
with their sources, in `guide/steps.js`, and a test checks that every one is cited.

**The flat view draws on its own canvas, a texture in one pass (#211).** The 3D modes draw a
point per live cell, rebuilt as the cells change, so a frame costs more as a pattern grows. A
flat board has no depth to show, so the flat view draws it as one triangle over the canvas,
whose fragment shader finds the cell under each pixel and reads its bit: a frame costs the same
whatever the board holds, and the board is uploaded only when it changes, at one bit a cell.
Zoomed out past a cell a pixel, a pixel averages up to 4 × 4 samples, so sparse cells fade
rather than flicker away. It draws with WebGPU (`shaders/flatView.wgsl`) when GPU compute is on
and a device is ready, and with WebGL2 otherwise; the two shaders draw the same picture. A
canvas keeps the kind of context it first gave, and three.js holds the lab's WebGL context, so
the flat view makes its own canvas, one per backend, in `#flat-stage` over the 3D view, as the
guide does. The WebGPU backend is there so that Game of Life 2D's GPU path (#213) can draw from
the buffer its compute shader writes, with nothing coming back to the CPU to be shown.

**On the GPU, Game of Life 2D's run moves to the page (#213).** The view draws from the buffer
the compute shader wrote last, so both must be on one GPUDevice, and a device can't be shared
with a Worker. So the same `FlatLoop` runs on the page, over a `FlatRun` whose engine
(`gpuEngine.js`) keeps the cells on the GPU. It records GPU work and sends it once a turn, which
costs the page little, and waits for the GPU to finish before it queues more, with batches sized
to take about 8 ms of the GPU's time; so frames stay smooth, and the queue never runs far
ahead. Going backward is `FlatRun`'s, unchanged: the recent generations stay on the GPU in a
ring buffer, and keyframes come back to the CPU, arriving a little later than they are taken,
so a rebuild uses the latest that has arrived. The live count is a small reduction shader read
back a few times a second. The GPU's step is `life.js`'s, word for word, and `compareFlatAll()`
checks it. Any GPU failure carries the run on on a Worker, from generation 0 to where it was.

**Game of Life 2D steps whole words, and goes back by rebuilding (#212).** Life on a bounded
board is a dense problem: a soup fills it, so there is nothing to skip, and the work is the same
for every cell. Packing 32 cells to a word and summing their neighbours with bitwise adders does
32 at once, in plain JavaScript, about 0.2 ns a cell for B3/S23 on one core. Life can't be run
backward, and keeping every generation is the `size³ × generations` cost the precomputed modes
pay; so the run keeps a keyframe every K generations and the latest ones, and rebuilds forward.
A rebuild keeps the generations it passes, so playing backward costs about one forward step a
generation. The engine is deterministic, so a rebuilt generation is the same, bit for bit.

**A painted seed starts a new run (#214).** Life can't be run backward, so a board painted at
generation N has no past: Use makes it generation 0 of a new run, rather than splicing it into
the old one, and the run's history stays the simple thing #212 made it. The pattern is kept in the
settings, cropped to its live cells, so Restart and the Board popover come back to it. Export
writes the whole board, its empty margins included, so Import puts every cell back where it was;
RLE files come from strangers, so `readRle()` checks every count and size before it makes a board.

**The Atlas's numbers are computed, not typed (#186).** Every count the paper prints comes from
`atlas/counts.js` as the paper loads, so its words and its numbers can't drift apart, and the
tests check counts.js three ways: by brute force where the space is small, against Packard and
Wolfram's published table, and against an independent computation for space. Its formulas are a
small inline markup built with the DOM, not a math library, so the lab takes no new dependency
and sets no innerHTML.

**Precompute the whole history.** It costs memory (`size³ × generations`, all at once) and a
wait up front. In return, scrubbing and reverse playback are instant and the render loop never
waits on compute.

**The CPU is the reference; the GPU is an accelerator (#28).** The lab shows what is possible
in plain JavaScript, readable by anyone, and every demo is written fresh for the CPU first. A
50³ grid over 100 generations is the default because it is comfortable on a laptop; 100³
proved too slow on the CPU. Game of Life 3D (bounded) and Rule 30 now also run as WebGPU compute
shaders, using only the browser's WebGPU API, and must give exactly the CPU's generations
(`src/gpu/compare.js` checks this). The CPU path stays: it is the fallback when WebGPU, an
adapter or a device is missing or fails, and the definition of what each mode does. With the
GPU, memory and rendering, not the step, set the size limit (MANUAL.md, Limits).

**Caps become advice (#123).** The precomputed modes once capped size at 200 and generations at
100, chosen for the weakest machines. The caps held back visitors with strong ones, and still
didn't protect the weakest: the sandpile had no generation cap at all. Now nothing is capped.
`memoryAdvice.js` estimates what a run will hold (every grid exactly; the live cells by a model
fitted to measured runs), the Grid popover's range hints show it with the ranges a laptop and a desktop
run, and above 2 GB Apply asks first. A refused allocation is a `RangeError`, which
`initSimulation()` turns into a message and an empty view; a tab the browser kills for memory
can't be caught, so the confirmation comes before the run, not after.

**An unbounded engine beside the dense one (#35).** The dense grids wrap or clamp at their
edges and allocate all their memory up front, so a pattern can never outgrow them. The
unbounded engine's memory follows the live cells instead. It is new code next to the existing
modes, which keep precomputing as before. Every generation is one lockstep over the whole world,
so the chunk layout and processing order can never change a result. Refusing B0 makes skipping
empty space exact. Cells live in slabs outside the JavaScript heap, which browsers cap at a few
GB whatever the machine has, and a slab is the only point where the engine asks for memory, so
running out is a catchable error. A limit ends a run with the last complete generation whole,
never clipped, so a run can always be replayed to the same place.

**A contest's run draws nothing (#77).** Speed's score is how many generations the visitor's
machine completes in 6 seconds, so the page gives it the whole machine: no 3D view while it runs,
only a countdown and statistics four times a second. Its result file is made in the Worker, from
the world it already holds, rather than by sending a generation of hundreds of thousands of cells
to the page. Racing the Hall of Fame's #1 (#149) keeps to that: Run fetches #1's result file and
draws its card and its pace line (`format.js`'s `paceOf()` and `paceLayout()`; its timeline, or
its final mark for a file without one) before the clock starts. The chart's scale fits #1 from the
start (`chartLayout()`'s `floor`), so the pace line's nodes are kept and laid out again only if the
scale or the chart's size changes. Each statistics message then moves only the run's own line
and the "ahead/behind" text (`raceText()`), with no animation. Once the run has ended, the results
card (#150) keeps #1's line on its chart and says where the run would stand:
`hallOfFame.js`'s `placeFor()` places it as `rankEntries()` would, entered today, so it goes after
any entry level with it, with the entries either side; and a strip (`format.js`'s `stripLayout()`)
puts every entry's generations on one line, the run's marked. Methuselah's results cards show the
placing and the strip too, ranked with the run's seed cells. `race-bench.html` measures it: runs
with and without the race, in turn, must score the same within the noise.

**The unbounded engine runs in a Worker (#36).** A run can work flat out for as long as it
lasts, so it runs off the page's thread, and the page only sends commands and draws what it
receives. Statistics are throttled and snapshots sent only on request, so a run nobody is
watching spends its time on generations. A timed run's deadline is checked before each
generation commits, never mid-step, so its count is the generations completed in time, and the
last one stands whole. Each run gets a fresh Worker, so ending one returns all its memory.

**Results are checked by replay, with no server (#38).** The lab is a static site, so a result
can't be trusted for what it says, only for what replaying it gives. The hash covers the run's
definition and the cells, never the chunk layout or the machine, so any engine on any machine
agrees. The definition is always in full, so a file can be checked on its own, and only the
format's version is hashed, not the engine's: the cells follow from the rules and the seed alone,
so an engine fix makes a wrong result fail instead of protecting it. A fixed-seed run (Speed) is
checked by looking its hash up in a precomputed table, so checking never needs hardware as fast
as the entrant's. Result files come from strangers, so they are read as data, against an exact
format, and the verifier has its own generation and memory limits.

**Vanilla JS and one state object.** Kept small enough to read in one sitting, as befits public
demo code. The lab hasn't needed more structure yet.

**Static hosting on GitHub Pages under a company subdomain.** Free, with no server to run;
`lab.morpheustech.net` keeps the lab under the company's domain while it stays a separate repo
from the company site.

**The brand is pinned, not linked, and only in part.** The lab takes `tokens.css` and the favicon
from a released `brand/v*` tag, with a hash lock; only maintainers can re-sync it. The brand's
documents and full-size logo stay private, since anything here is public. `NOTICE` keeps the
brand out of the license grant. The restyle that would use the tokens is not done yet.

**Open source under Apache-2.0, built with the community.** The code was public from the start,
under MIT through v1.4.0; from v1.5.0 it is licensed under Apache-2.0, with a `NOTICE` file.
Outside contributions come in under the same license, each commit signed off under the
Developer Certificate of Origin ([CONTRIBUTING.md](CONTRIBUTING.md)). Contributions must be
original work, with no code or internals from other projects or products, which keeps the
company's proprietary products out (see `AGENTS.md`).

**Pull requests into `development`, releases from `main`.** `main` is protected and changes only
by a release pull request from `development`; the annotated tag is the version. The rules are in
[RELEASING.md](RELEASING.md).
