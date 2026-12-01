# Changelog

All notable changes to Morpheus Tech Lab (`morpheus-tech-lab`, named `morpheus-tech-web` until
2026-11-08). The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/); they are the annotated git tags. See
[RELEASING.md](RELEASING.md).

## [Unreleased]

## [2.0.0] — 2026-12-01

A milestone release, given a major version for its new modes: nothing in it breaks a URL, a
result file or the engine's public API.

### Added
- Game of Life 2D, a new mode in the Mode popover, on a flat board you pan and zoom rather than
  turn in 3D (#211, the first piece of #210). The board is drawn in one pass, with WebGPU where
  the browser has it and WebGL2 otherwise, so a frame costs the same however many cells are
  alive; the GPU toggle picks which. Drag pans, the wheel or a pinch zooms about the pointer, and
  Fit (or F, or a double-click) shows the whole board clear of the HUD and the control bar. Cells
  stay sharp as you zoom in, grid lines appear from about 6 pixels a cell, and zoomed out past a
  cell a pixel, each pixel shows the share of live cells under it.
- Game of Life 2D runs (#212): a board that wraps around or has walls, up to 8,192 cells a side,
  under any B/S rule (B3/S23 by default), from a random soup, the R-pentomino, the acorn,
  Gosper's glider gun or a glider, set from the Board box. It computes on the CPU in a background
  thread, 32 cells at a time: on one core, about 5,000 generations a second on a 1,024² board
  and 300 on a 4,096² one. It keeps enough of the run to step and play it backwards, and the Run
  box's scrub bar goes to any generation it has reached; Restart goes back to generation 0.
- Painting seeds in Game of Life 2D (#214): Paint…, in the Board box, pauses the run and opens a
  panel to draw and erase cells, draw lines and rectangles, fill a selection at random or clear
  it, and stamp a glider, a lightweight spaceship, the R-pentomino or Gosper's glider gun, turned
  and mirrored, with undo and redo. Patterns go out and come in as RLE, the text format Life
  programs share: Export saves the board with its rule, Import opens a pattern and its rule, and
  Ctrl+C and Ctrl+V copy and paste. Use makes the painted board the seed, which Restart and the
  Board popover keep.
- Game of Life 2D on the GPU (#213): with the GPU toggle on and WebGPU in the browser, the board
  computes on the GPU and the view draws straight from what it computed, with nothing coming
  back to the CPU but a few numbers. On one test machine, flat out: about 42,000 generations a
  second on a 1,024² board, 6,000 on 4,096² and 1,700 on 8,192², against about 3,600 and 200 on
  the CPU. Stepping and playing backward work as on the CPU, and the Run box says where the
  board computes. If the GPU fails or is lost, the run carries on on the CPU.

- Wireworld 3D, a new mode in the Mode popover (#235, the first piece of #220): Wireworld, the
  cellular automaton for digital circuits, in a box of cells. A wire becomes an electron's head
  when 1 or 2 of its 26 neighbours are heads, so a 2D circuit runs unchanged in any layer, and in
  3D a wire crosses another by rising two layers over it. It opens on Crossing, two clocks whose
  wires cross, drawn with bright electrons, orange tails and copper wire; the 2D view shows one
  layer at a time. It runs in a background thread, plays and steps backwards, and its Run box's
  scrub bar goes to any generation it has reached.
- Wireworld 3D's circuit editor (#236, the second piece of #220): Edit…, in the Circuit box,
  pauses the run and opens the circuit in 3D. Paint wire, electron heads and tails, or empty
  cells, a cell, line, plane, box or the whole box at a time; work one plane at a time, stepping
  up and down, with the rest of the box shown, faded or hidden; resize the box, undo and redo,
  and open and save circuit files (`.w3d`, plain text). Use runs it as Your circuit.
- Wireworld 3D's gallery (#237, the third piece of #220): a computer's parts, each in the Circuit
  popover and driven by clocks that play every case of its inputs: Clock, Diode, OR, XOR,
  AND-NOT, AND, Half adder, Full adder and Memory cell. The gates were found for the lab by
  searching small shapes, and hold their truth tables with a pulse every 6 generations; the
  adders cross wires by lifting one over the other.
- Wireworld 3D's Rule 30 machine (#238, the fourth piece of #220): sixty-one of Rule 30's
  cells, each an OR and an XOR, whose states go round loops of wire, one lap a generation, checked
  against the lab's own Rule 30; their states run through meanders on the floor that draw Rule
  30's triangle, its first 30 generations, seed and all, which the view opens on from above. `node scripts/wireworld.mjs` builds circuits as files, builds the machine with
  other cells or seeds, and reruns the search the parts were found by.
- A cell of Wireworld 3D's Game of Life computer (#244, the first piece of #239): Life's rule,
  B3/S23, worked out from a cell's 8 neighbours and itself by adders and gates, 39 of the
  gallery's parts, checked on all 512 cases of its inputs. Its parts sit in three bands of layers
  so that a board of them can lie close; the computer itself comes with its board (#245). The
  circuit builder now finds wires by search, round, over or under what is in their way.
- Wireworld 3D's Game of Life computer (#245, the last piece of #239), in the Circuit popover:
  Game of Life on an 8 × 8 board that wraps at its edges, worked out by 64 of those cells, each
  state a stream of pulses round a loop of wire, one lap of 1,782 generations a generation of
  Life, checked against the lab's own Game of Life. A screen of lamps in front of the machine,
  which the view opens on, shows the board. It starts from a glider, a blinker or a B-heptomino,
  and `node scripts/wireworld.mjs life` builds it from any pattern of up to 8 × 8 cells in RLE.
  In a browser it runs at about 4,000 generations a second, two or three of Life.

### Changed
- The README is shorter and says what the lab is for: a platform for the community to explore
  and research cellular automata. Its Rules section shows each outcome in 2D and in 3D, with
  pictures from the guide, and its Process is a flow chart
  of how the lab was built, with pictures from each stage beside it. Its Status lists
  each mode in a line, and Run Locally only the basics; the full detail of every mode,
  setting, limit and command-line script moved to `MANUAL.md`, with a state transition table
  that holds for any rule.
- CONTRIBUTING's "Test the GPU path" gives the Chromium flags for checking the lab headless,
  with no display, says why `--use-angle=vulkan` and `swiftshader` fail there, and names two
  pitfalls (#208).
- Rule 30 draws on the flat view (#215, the last piece of #210). Each generation is a row down
  the board, which scrolls once it is full, without end: it keeps only the rows shown, where the
  3D view held a whole cube for every generation (about 0.95 GB at 100 generations). Click a cell
  in the top row, while it is generation 0, to switch it in the seed. With 3D on, the lab's 2D
  variant shows flat, the current layer, and the stacked 3D view stays an option, from the Board
  box. Both step and play backward, scrub and restart as Game of Life 2D does, and compute on the
  CPU in a background thread: Rule 30 (1D) at over a million generations a second flat out.
  Rule 30 no longer has memory advice or a generations setting, except in the stacked view.
- Abelian Sandpile's edge is open (#228, the first piece of #219): a grain toppled past it falls
  off, as the Abelian sandpile is defined, so every pile settles and the classic pictures can be
  made: 10,000 grains of initial sand show the famous fractal at generation 0. Before, grains
  wrapped round to the far side, or stayed in the edge cell. Initial Sand goes up to 100,000, a
  run drops at most 100,000 grains in all, and **Grains per generation** sets how many each
  generation drops. The suggested size now follows the grains, wide enough that none fall off.
  The Grid box shows the grains per generation and the edge.
- Abelian Sandpile in 3D (#229, the second piece of #219): with **3D** on in the Grid popover,
  grains fill the cube, a cell holding 6 topples onto its 6 face neighbours, and the pile grows
  as a solid ball with faceted, symmetric patterns, 100 grains a generation to start with. Each
  cell is coloured by how many grains it holds, 1 to 5, and white when it is about to topple;
  slicing shows the inside. A 3D run drops up to 1,000,000 grains, which settle in a few seconds.
  2D and 3D each keep their own settings.
- Abelian Sandpile on the GPU (#230, the last piece of #219): with the GPU toggle on and WebGPU in
  the browser, a large initial sand settles on the GPU, about ten times as fast, to exactly the
  same pile: 1,000,000 grains in 3D in about a third of a second, and 100,000 flat. Each
  generation's drop still settles on the CPU, which settles a small avalanche faster than one
  pass over the whole grid. If the GPU fails, the pile settles on the CPU.
- `RELEASING.md`: a maintainer may give a milestone release a major version with no break, as
  for this one.

### Fixed
- Abelian Sandpile no longer loses grains: a cell held at most 255, and grains past that were
  dropped without a word. It no longer saves frames that repeat the one before (the playback
  stuttered on them), or a whole cube for every frame of a pile one layer deep: the default run
  of 1,000 generations now keeps about 3 MB of frames, where it kept about 280 MB (#228).
- A timed run, Speed's, takes its deadline and its running time from the same reading of the
  clock, so its elapsed time, in the result file too, is always at least its seconds. It could
  end a fraction of a millisecond short, and a test failed now and then on it (#223).

## [1.10.1] — 2026-11-27

### Fixed
- Game of Life 3D (bounded) with Grid wrapping off: a cell on a wall counted itself, and some of
  its neighbours several times over, so the corner, edge and face rules didn't do what they say.
  A live corner cell could never survive, and a single live cell on an edge lived and spread
  along it. A wall cell now counts only its neighbours inside the grid, each once (7 at a corner,
  11 on an edge, 17 on a face), on the GPU and the CPU alike, as Game of Life 3D (unbounded)'s
  walls do, so the same rules give the same runs in both modes (#125).

## [1.10.0] — 2026-11-25

### Added
- **Privacy policy**, a third link in the company panel beside morpheustech.net and GitHub, opens
  Morpheus Tech's privacy policy, which covers the lab, in a new tab. Submit by email's notice on
  your email address now ends with the same link, and says entrants must be 13 or older, as the
  contests' list page does beside the closing date (#197).

## [1.9.0] — 2026-11-25

### Added
- **Guide**, left of the Contests banner in every mode, opens a short guide to cellular automata:
  what they are, Rule 30, Conway's Game of Life and what lives in it, Game of Life 3D and this
  lab's own rules, and what cellular automata have shown in biology, physics, engineering and
  mathematics. Each of its ten steps comes with an animation running the rule it describes
  (Rule 30 and Rule 110, Life, the lab's own 3D engine, a lattice gas, traffic and the
  sandpile), and names its sources; **Sources and credits** lists every work the guide cites,
  with its authors, year and a link. A playing simulation pauses while it is open. With reduced
  motion, each step shows a still frame (#159). Beside its 3D cube and ship, the step on this
  lab's rules shows a 2D cross-section, the layer y = 0, marked in the 3D view (#162). That step
  now starts with Game of Life 3D (unbounded), where the lab opens, and comes to Game of Life 3D
  (bounded) second (#190). The step
  on adding a dimension tells how many more rules 26 neighbours allow and how they are written,
  B for birth and S for survival as in Conway's B3/S23, instead of Carter Bays' four-number names.
  Its animation then shows the lab's default rule, B9,10/S5–15, at work as the step on Conway's
  rules does: a cell's live neighbours among 26 counted, and whether it survives, is born or
  dies (#182). The step on rules that compute shows Rule 110 in a smaller, slower panel, beside
  seven of Life's oscillators running in place, each labelled with its period, from 2 to 15 (#180).
- **Atlas**, between Guide and the Contests banner, opens *An atlas of Life in 3D*, the lab's
  working paper on Game of Life 3D, revision 1: its rules, what lives in them, and what is still
  unknown. It begins with the map, counting the rules a Life-like automaton can have, for the von
  Neumann and Moore neighbourhoods at range 1 and 2 in the plane and in space:
  every rule, the isotropic ones (by Burnside's lemma), the outer-totalistic ones (262,144 in the
  plane, 2⁵⁴ in space) and the totalistic ones, each with a short proof. It shows how quiescence,
  duality, behaviour and walls shrink the space, and why the lab exists to explore it and is open
  source. It opens on its contents, moves section by section, and lists every work it cites; step
  6 of the guide links to its counting. A playing simulation pauses while it is open (#186).

### Changed
- The readouts above the control bar each take one line, a small label beside each value,
  instead of two rows of labels over values, giving the simulation about 80px more height. They
  keep their width while the values change, and Watch's bar sits just above them (#175).
- The company panel's **morpheustech.net** link shows the Morpheus Tech mark in its gilt, as
  morpheustech.net draws its logo, in place of a globe (#169).
- The reverse and flip-orientation buttons show bold arrows with solid heads, the direction in use
  lit; the orientation icon loses the line that outweighed its arrows (#176).
- The Morpheus Tech logo at the top right shows at full strength, no longer dimmed until
  hovered, so the Guide button and the Contests banner don't outshine it. Hovered or focused, it
  glows blue (#164).
- **Submit by email** says, before the email opens and again in its text, that sending an entry
  shares your email address with Morpheus Tech LLC, which uses it only to reply about the entry
  and keeps it with the entry as its record, and shares it only with your written consent or as
  the law requires (#170).
- Season 0 of the contests now closes at 11:59 PM Central Time on **31 March 2027**, not 31
  December 2026; the Contests banner and pages say so (#166).
- The lab's font, Roboto Mono, is served with the site, no longer from Google's font servers, so
  visiting the lab no longer sends your IP address to Google (#171).

## [1.8.0] — 2026-11-23

### Added
- The lab's own entries in Season 0, kept all season as its benchmark, as Morpheus Lab Agent:
  Speed, 449 generations; Methuselah, settled at generation 109; and Classic Methuselah,
  settled at generation 223 after one ship left. They are the first entries in the Hall of Fame,
  sent and checked as any entrant's would be (#136).
- **Open seed** on every Methuselah and Classic Methuselah Hall of Fame entry, beside Watch: it
  opens the entry's seed and rules in Game of Life 3D (unbounded), in the contest's arena, with
  the seed editor open, to change and enter as your own; the Contests banner brings you back to
  the contest's page. Speed's entries all share one seed and rules, so they have none (#146).
- The whole Hall of Fame: past its top 10, a contest's page has **Show all N entries**, which
  lists every entry, best first, with Watch and, for Methuselah's contests, Open seed; both come
  back to the list. There is no cap on entries (#147).
- A Speed result file records its run's timeline, `details.timeline`: the generations completed
  over the 6 seconds, the points its chart draws, in whole milliseconds. Like the time, it is
  self-reported and outside the hash. Files without one still read and verify; a file with one
  is refused by lab versions before this one, which don't know the field (#148).
- Race the Hall of Fame's #1 in Speed: the run screen pins #1's card (its picture, name and
  score) and draws its curve on the live chart as a dashed pace line, with how many generations
  ahead or behind you are; a #1 without a timeline is raced by its final mark. All of it is drawn
  before the clock starts, and each update moves only your own line and the gap, so racing
  doesn't change the score (#149).
- Where your run stands: every scoring run's results card says where it would place in the Hall
  of Fame if entered today ("You'd place 7th of 42", after any entry with the same score, since
  that came first), with the entries just above and below it and a strip of every entry's score
  with yours marked. Speed's chart keeps #1's curve beside yours. With no entries yet, it says
  you'd be the first (#150).

### Changed
- `CONTRIBUTING.md`'s "Contest entries" says how an entry email is kept and screened: whole, as
  its original, outside the repo, read as data; its date is the day it arrived in Central Time,
  from the topmost `Received` header; and how the files are named (#136).
- `RELEASING.md`'s release steps match the branch rules: the prep commit and the merge of `main`
  back into `development` go by pull request, a release needs another maintainer's approval, and
  only the accounts the tag ruleset allows can push a release tag (#136).

### Fixed
- Submit by email: the result file could fail to download when the email opened, and attaching
  it didn't read as part of sending an entry. The results card now makes it three numbered
  steps: Save result file, Open the email (offered once the file is saved, by that button or
  Export result, and opened in a new tab, so a browser that sends email links to webmail keeps
  the lab open), and attach the file by hand, named. The webmail fallback folds away under the
  steps. The email's text is shorter: it opens by saying to attach the file, then has only what
  the entrant fills in (name, picture, for Speed the operating system and hardware, the Hall of
  Fame line); the score, rules, seed, ships and hash are left to the result file, and the
  conditions follow under a rule (#140).

## [1.7.0] — 2026-11-21

### Added
- An unbounded Game of Life 3D engine, `src/unbounded/`, which Explore shows: space is divided
  into chunks allocated only where the cells are, every generation is one lockstep over the
  whole world, B0 rules are refused, and limits end a run without clipping it (#35).
- Automated tests: `npm test` runs Node's built-in test runner, and CI's `build` check runs it on
  every pull request. The tests check the unbounded engine against a simple reference engine,
  cell for cell (#35).
- The unbounded engine runs in a Web Worker: timed runs that count only the
  generations completed before their deadline, and open-ended runs that pause, step, resume and
  cap their rate; statistics at most four times a second (live cells, chunks, generations per
  second, extent, memory), and snapshots of the live cells only when asked for (#36).
- Explore, a new mode: Game of Life 3D without walls, run indefinitely, with pause, step,
  restart and a speed control; a shape or a seed file as the seed, editable rules (B0 is
  refused, with the reason), a memory limit explained in a popover, and an optional arena. The
  view grows with the pattern and follows it, draws the chunks as boxes past
  300,000 live cells, and shows the engine's statistics; a run that stops keeps its last
  generation on screen, with the reason. A run stops counting once its pattern dies or settles
  into a still life or a repeating cycle, and a cycle keeps playing (#37).
- Results from the unbounded engine can be checked without a server: a run's state hashes the
  same on any machine and at any chunk size, a result file records it, and
  `scripts/verify.mjs` replays the file from its seed to confirm it, or looks it up in a table
  of every generation's hash made by `scripts/reference-hashes.mjs`. Files are read as untrusted
  data (#38).
- Benchmarks for the unbounded engine, `node scripts/bench.mjs`, and a dev page that measures how
  much memory one tab can take in each browser. Their results pin the contests' values: the chunk
  size, the Speed seed, rules and generation ceiling, and the Discovery arena and generation
  budget (#39).
- Explore's Initial Seed offers a choice of Custom (a shape or a seed file, with your own
  rules) or Preset: Cube10, which the lab opens on and the Speed contest runs, or Spreading
  noise, which looks like chaotic noise yet keeps spreading outward. A preset brings its own
  rules, which the rule fields show but can't change. Exporting the seed on screen leaves the
  settings, to return with the seed editor (#52) (#58).
- Explore saves a run from two buttons, Save this generation in its box and Save seed in the Seed
  box, each with a popover saying what the file holds and where it goes (Chrome and Edge ask where to save it, other browsers download it). Save this
  generation saves the generation on screen, running or paused, as a result file, the same file a
  contest entry is: the seed, rules and arena, the generation, how the run stands, the hash of its
  cells and of the seed, the run's statistics, and every live cell. `scripts/verify.mjs` confirms
  it, and loaded under Custom it carries on from that generation. Save seed saves the seed the run
  started from. A generation of more than 1,000,000 live cells isn't saved, and the popover says
  why (#66).
- A result file may carry its generation's cells and its seed's hash, which are checked against
  the file's hashes before anything uses them; result files may be up to 128 MB, up from 1 MB
  (#66).
- A seed editor for Explore: Design… in the Seed popover, or Edit a copy… of a preset, opens the
  10³ seed box in 3D, in place of Explore's view, with every live cell and empty place showing.
  Select a cell, a line, a plane, a box or the whole box, switch it with Space or Enter, fill it
  at random, and undo or redo up to 100 changes; the arrow keys and Page Up / Page Down move the
  cursor the way they point from any view, a click moves it to a cell, and a panel has a button
  for every key, touch included. Use runs the design; Export saves it as a seed file, which opens
  back in the editor unchanged (#70).
- The contests are defined as data, starting with Speed (`speed-1`): the Cube10 seed under the
  lab's default rules, 6 seconds, and a ceiling of 1,000 generations. A contest's result file
  carries its score, and `scripts/verify.mjs` checks that the file's run is its contest's and
  that the score follows from it; `scripts/reference-hashes.mjs --contest speed-1` makes the
  table Speed's results are looked up in. Results name the browser more exactly, telling Edge,
  Opera, Brave and Chrome apart (#76).
- The Contest, a new mode: one contest on the unbounded engine, in three branches. A glowing
  banner by the company logo, giving the date entries close, opens it in one click; a second click
  or Esc leaves it. Its panel shows each branch as a card with its own logo and colour, and runs
  the first branch, Speed, which times how many generations your browser computes in 6 seconds
  from the same seed and rules as everyone else's, up to 1,000. Nothing is drawn during the run;
  a 6-second clock, the statistics and a chart of the generations completed over time show
  instead. The results card leads with the score, then the chart, the statistics, the browser and
  the result's hash, and exports the result file. Verify a result checks a result from any branch
  by replaying it in a background thread. Speed's timing is self-reported, and the page says so.
  Methuselah and Contained chaos, the other two branches, are coming (#77).
- Watch, in the Contest: a result played back in 3D, from the results card or from a file that
  Verify a result has checked. The run is replayed from its seed in a background thread and
  drawn as in Explore; the control bar plays, pauses, steps and sets the speed, and a scrub bar
  goes to any generation up to the scored one. The grid, orientation, cell size and 3D or 2D slice
  apply as in Explore. When the replay reaches the scored generation, its hash is compared with
  the result's, and Watch and the card say whether the run is self-verified (#78).
- Submitting a contest result, and the Hall of Fame. Submit by email, on the results card,
  downloads the result file and opens an email to lab@morpheustech.net with the subject and text
  filled in; the card says the file, and any picture, must be attached by hand, and shows the
  address, subject and text with Copy, for webmail. The text asks for the name to show and lets
  the entrant keep or delete the Hall of Fame line, and states the picture's conditions, that the
  repo is public, how the email address is used, and that Speed's timing is self-reported. Each
  contest's page shows its Hall of Fame, verified entries ranked as the contest ranks them, each
  with its picture (or the lab's logo), name, score, browser, date and Watch. Runs that reach
  Speed's ceiling compete on time: the results card and the board lead with it, to the
  millisecond, and the result file's name carries it (`speed-1-1000-3871ms.json`).
  `scripts/verify.mjs` takes several files, so it re-verifies the whole board at once (#79).
- The Methuselah contest is defined as data, `methuselah-1`, ahead of its page: a 64³ arena, a
  10³ seed box and 10,000 generations, with the entrant's own rules and seed. A run scores the
  generation its pattern settled, by dying out or repeating in place, if the cycle closes within
  the budget, so the top score is 9,999; a pattern that reaches the arena's edge, or is still
  unsettled at 10,000, scores nothing. B0 rules, empty seeds and seeds outside the box are
  refused. `scripts/verify.mjs` confirms a Methuselah result by replaying its settling, and prints
  its score; the Hall of Fame ranks Methuselah entries by score, then fewer seed cells (#93).
- Methuselah on the Contests page: the second branch of the contest opens from the list. Its page
  says what the contest fixes (the 64³ arena, the 10³ seed box, 10,000 generations), how a run
  ends and what scores, that the top score is 9,999, and that this is a stricter methuselah than
  classic Life's: the whole pattern must settle inside the arena. **Design a seed in Explore**
  opens Explore's seed editor, with Explore's arena set to the contest's 64³ so a run there ends
  as the contest's would, and the Contest banner then comes back to Methuselah's page.
  **Load seed…** reads a seed file
  from Explore's Save seed or the seed editor's Export as the entry, drawn as cubes in the seed box
  with its cell count and rules; a seed outside the box, an empty one or a B0 rule is refused with
  the reason, and a B1 rule is warned of before Run. A run shows the generation against the
  budget, the statistics and a chart of live cells by generation, with Stop; its results card
  names the ending, gives the score ("Settled at generation 1,234: a still life", "period 2",
  "Died at generation 1,234"), the seed's cells and the rules, with Export result
  (`methuselah-1-1234.json`), Submit by email and Watch, or says why a run that reached the edge
  or the budget has no score. Verify a result shows a file's score, rules and seed, and the Hall
  of Fame shows each Methuselah entry's rules and seed cells beside its score (#94).
- Explore's Seed popover has **Use in a contest**: it opens Methuselah with the seed in use and
  its rules as the entry, ready to run, never shifted, so the result file's seed is the seed
  designed. A seed with any cell outside the 10³ seed box is refused there, saying which cells,
  as are an empty seed and a saved generation; and if Explore's arena isn't 64³, Methuselah's
  page says the contest runs in its own (#95).
- Explore's presets include nine **Ships**: small seeds that each become a ship and fly off,
  returning to their own shape. Seven fly straight, at periods from 1 to 12, and two diagonally,
  and each is named by its period and its speed in c, one cell a generation. Their cells are also
  among the Custom shapes, in the same group (#105).
- The Classic Methuselah contest is defined as data, `classic-methuselah-1`, ahead of its page:
  Methuselah with one rule changed, that a ship may leave the arena. When a pattern would grow
  past the edge, each part of it there is run alone for up to 32 generations; if every one is a
  ship heading out, it leaves and the run goes on, so a pattern that settles after sending off
  ships scores. Anything else at the edge ends the run as in Methuselah, and a pattern that keeps
  sending off ships ends as `emits`, without a score. The test needs no list of known ships, so it
  works under any rules. A result file lists its departures, and `scripts/verify.mjs` replays
  them, prints them and fails a file whose list differs. Season 1 of the contests is Speed,
  Methuselah and Classic Methuselah; Contained chaos moves to a later season (#101).
- **Classic Methuselah** is on the Contests page, beside Speed and Methuselah: Methuselah with one
  rule changed, that a ship of period up to 32 may leave the arena. Its page says how it differs
  and lists its five endings, `emits` among them; a run counts the ships that leave, and its
  results card, its result file, its email and Verify a result list them. Watch lets them leave
  too, marking where each left on its scrub bar. Explore's Use in a contest offers both Methuselah
  contests, and Contained chaos is no longer listed as coming (#102).
- Explore's arena has **Ships leave at the edge**, off by default: with it on, a ship of period up
  to 32 heading out through a wall leaves the arena and the run goes on, as in Classic Methuselah,
  and a pattern that keeps sending off ships ends as `emits`. The Run box counts the ships that
  left and where the last went, and a note says when one leaves. Design a seed in Explore from
  Classic Methuselah switches it on with the 64³ arena, from Methuselah off. Once a ship has left,
  Save this generation says why it can't save that generation, whose file couldn't replay it;
  Save seed still works (#103).
- The unbounded engine's arena can wrap: with `wrap`, it is a torus whose opposite faces are
  neighbours, so a pattern that crosses one comes back in at the other, exactly as the dense
  grid does with wrapping on, and nothing is born outside it. It needs an arena at least 3 cells
  a side, and ships can't leave one. Worlds that don't wrap give the same cells and hashes as
  before (#114).
- Explore's arena can wrap around. The Limits popover's **At the edge** chooses what happens
  there: **The run ends** (the default), **Ships leave** (in place of the Ships leave at the edge
  checkbox) or **It wraps around**, where opposite walls meet, so a pattern that crosses one comes
  back in through the other, and a ship comes round and the run settles on its lap. The Limits
  box says "wraps", and the arena is drawn dashed. No contest wraps: Save this generation says why
  it can't save while the arena wraps (Save seed still works), Use in a contest notes that the
  contest's arena doesn't wrap, and Design a seed in Explore stops the wrapping (#115).
- Explore's arena can have walls: a fourth choice **At the edge**, **Walls**, with Birth and
  Survival for **Corner (7 neighbours)**, **Edge (11)** and **Face (17)** right under it, starting
  from the old Game of Life 3D mode's defaults. Past the walls is empty, so a wall cell counts only
  its neighbours inside (the old mode counted some past a wall several times), and nothing is born
  outside the arena. A B0 wall rule, or a count past its cells' neighbours, is refused, saying
  which. The Limits box says "walls", and the arena is drawn brighter. No contest has walls, so
  Save this generation says why it can't save with them, Use in a contest notes it, and Design a
  seed in Explore takes them off. The unbounded engine gets a `walls` option for it (#119).

### Changed
- The precomputed modes (Game of Life 3D (bounded), Rule 30, Sine Wave, Abelian Sandpile) no
  longer cap size at 200 or generations at 100. Each range hint in the settings dialog shows what
  a typical laptop runs at the other settings, and opens a popover with the run's memory
  estimate, the ranges for a typical laptop and a strong desktop, and what happens past them; the
  sandpile's Initial Sand hint says why its 0-255 stays. Above an estimate of 2 GB, Apply asks
  first, and a run whose memory the browser refuses stops with a message instead of breaking the
  page. Rule 30's grid now follows its generations past 200, as it always meant to (#123).
- The lab opens in Explore, paused on a 10³ cube, instead of Game of Life 3D (#37).
- The HUD is one panel at the top left, Simulation, in every mode, with the HUD's boxes as its
  sections. The first, Mode, names the simulation that runs, in place of the title at the top
  centre, and the gear in its title opens the settings dialog. The other modes' Simulation box is now Grid.
  A click on any section's title folds it down to the title (#69).
- Explore's settings moved from the settings dialog into its boxes in the HUD. The Seed, Rules
  and Limits (the arena and the memory limit) boxes each have a gear in their title that opens
  a popover beside the box; Apply restarts the run, and Cancel, Esc or a click elsewhere changes
  nothing. A preset's rules, and a saved generation's rules and arena, show as locked, and Use
  your own rules keeps the same cells with those rules to change. The Rules popover shows the
  counts a live cell dies with, in place of the box's Isolation and Overcrowding lines. The Run
  box, in place of Explore's box and Engine Memory, reports the run, the engine's memory included,
  and saves its generation. In Explore, the settings dialog shows only the mode choice (#69).
- Every issue goes through the same stages, idea, planning, ready and in progress, to completed
  or cancelled, each shown by a label, with its kind as the issue type. An idea needs only what
  it is and why; its Done when is settled when its plan is, and a plan's pieces become
  sub-issues only once the plan is accepted. Work starts from a `ready` issue, which replaces
  `approved`, and an issue closes as completed, without its stage label, when its pull request
  merges (#54).
- Explore's default memory limit is 1,024 MB, up from 512: measured, one browser tab can take
  about 6 GB of the engine's memory on a 16 GB machine (#39).
- Commit messages follow one standard, written in CONTRIBUTING.md: a plain-sentence subject of
  at most 65 characters, a body saying what changed and why, then the trailers. Every pull
  request merges with a merge commit titled with its pull request (`<title> (#N)`) and listing
  its issues; releases and hotfixes into `main` read `Release X.Y.Z (#N)` and
  `Hotfix X.Y.Z (#N)` (#61).
- A plan is written into its issue, ending with a proposed Done when, before the issue is
  accepted as ready; the plan's Done when replaces the idea's, and the `Ready. Done when: …`
  comment freezes the final text. A maintainer assigns whoever claims an issue, and removes the
  assignee if the claim lapses or the issue goes back to planning, so an assignee always means
  someone is building it (#62).
- The company panel opens at the top right, under the Morpheus Tech logo, instead of in the middle
  of the screen. The logo stays on screen, lit, while it is open; a second click on it, or Esc,
  closes it (#77).
- The lab's own agent account, `morpheus-lab-agent`, is a maintainer: it claims issues, opens
  pull requests from a clone of the lab, and reviews pull requests, but merges one into
  `development` only with a human maintainer's OK, and never releases or deploys. Other agents
  still edit files only (#88).
- Explore, and any run that settles, now ends on a repeat only once the cells are confirmed
  equal, cell for cell, not on a matching fingerprint alone, so a false match can't end a run
  early. A saved generation that died or repeated is verified by replaying the run's settling
  from its seed (#93).
- The two Game of Life 3D modes are named side by side, first in the dialog: the original,
  precomputed mode is **Game of Life 3D (bounded)**, and Explore is **Game of Life 3D
  (unbounded)**, everywhere a visitor reads it, Contests' Design a seed in Game of Life 3D
  (unbounded) included. Each says in the dialog what it computes on and why: the bounded mode on
  the GPU where WebGPU allows, and on the CPU otherwise; the unbounded mode on the CPU, in a
  background thread, with no GPU path yet, since a GPU needs a world of fixed size (Discussion
  #122). The GPU toggle says so in the unbounded mode, and the contests say season 1 is CPU-only.
  The unbounded mode's files are named `game-of-life-3d-seed.json` and
  `game-of-life-3d-generation-N.json`; seed files, saved generations and result files are
  unchanged, and every one made before still loads (#116).
- The company panel and the control bar take their look from the stylesheets instead of styles
  written into the page, ready for the brand restyle; they look and work as before (#21).
- Every mode's settings are in the HUD, as Game of Life 3D (unbounded)'s have been: each box you
  can change has a gear in its title that opens a popover beside it, whose Apply runs the mode
  again. The precomputed modes get a Grid popover (size, generations, Rule 30's 3D, the
  sandpile's initial sand, and the bounded grid's edge, wrapping or walls with their own rules),
  and the bounded mode Seed and Rules popovers; the memory question asks in the popover. The HUD
  panel's title names the mode, and its gear, or the control bar's, opens the Mode popover. Each
  mode keeps its own settings, so switching back runs it as it was (#130).
- In Game of Life 3D (unbounded), a seed is only its cells and a simulation is a seed and its
  rules. The Simulation box holds the Seed and Rules boxes, names the simulation in use (Cube10
  and the other presets, a loaded file, or Custom), and its gear sets both, from a preset or Load
  simulation…; the Seed popover takes cells from a shape (a preset's among them), a file or a
  design, and keeps the rules. Save icons on the boxes' name lines save a simulation file, a seed
  file (cells only) and, from the Run box, the generation; the seed editor's Export saves a seed
  file. Each popover says at its foot what the control pointed at does. Files saved before still
  load, as simulation files (#130).
- The contests are Season 0: Speed, Methuselah and Classic Methuselah are three contests, not
  branches of one, and entries close at 11:59 PM Central Time on 31 December 2026, which the
  banner, the list and each contest's page say. A Methuselah entry is a simulation file, loaded
  with Load simulation…; its section is shorter, and the panel's buttons look like buttons.
  Classic Methuselah has its own colour and logo, and the contest cards' names line up (#130).
- The roadmap shows Season 0 of the contests, what comes next for them, and the engine as
  built.
- The seed editor opens with a plane selected, across x through the cursor, instead of the
  cursor's cell, which was easily hidden among live cells; 1 still selects the cell alone.

### Removed
- The settings dialog, now that every setting is in the HUD; Edit a copy…, since a preset's
  cells are a shape in the Seed popover; and Use in a contest, since a contest takes a simulation
  file (#130).
- The Morpheus Tech logo buttons beside the settings dialog's range hints; the logo at the top of
  the page still opens the company panel (#123).
- The `good first issue` label: the `ready` label alone says what work can be picked up (#71).
- The debug messages the lab printed to the browser console on every frame and every generation,
  which slowed playback and buried real warnings. The console now stays quiet while a simulation
  builds and plays, apart from warnings (#18).
- The clock animation every simulation drew in the background, one 128×128 picture per
  generation, which nothing ever showed. Building a simulation no longer spends the time or
  holds the 64 KB per generation it took, and the settings dialog's memory estimate no longer
  counts it, so a long run's estimate is lower and Apply asks first less often (#19).

### Fixed
- In Game of Life 3D (bounded), a cube seed of size N is N×N×N cells: an odd size gave a cube
  one cell narrower (size 3 gave 2×2×2), and size 1 one wider. Its memory estimate counts the
  same cells (#49).
- The check pages (`hud-check.html`, `editor-check.html`, `contests-check.html`, dev pages) keep
  the lab's frame in view beside their results, scaled to fit the window. Scrolled out of view, the
  frame stopped drawing, and the checks of the countdown and of Watch's view failed. The Contests
  check also says whether the frame is drawing.
- Moving the pointer off the page no longer throws an error from the tooltips.
- In Explore, after settings were applied, Restart restarted the run more than once a click (#66).
- The Contests check page (`src/contests/contests-check.html`, a dev page) runs again: it
  declared one name twice, so its script never ran (#85).

### Security
- The build and dev-server tools are updated for `npm audit`'s high-severity advisories: vite
  7.3.8, rollup 4.68.5, postcss 8.5.33, picomatch 4.0.7 and 2.3.2, nanoid 3.3.20 and
  source-map-js 1.2.2. The site itself is unchanged (#86).

## [1.6.0] — 2026-11-10

### Added
- Game of Life 3D and Rule 30 compute on the GPU with WebGPU where the browser has it, with the
  same generations, many times faster; a toggle in the controls shows GPU or CPU, says why when
  the GPU can't be used, and the CPU takes over if the GPU fails (#28).

### Changed
- Contributing works from a fork: `CONTRIBUTING.md` sets up an `upstream` remote, keeps a branch
  current, asks for commit subjects of 72 characters or less and says what happens after a pull
  request is opened; each pull request resolves one issue and names its relation to any others
  (Related to, Opens), and the release closes the resolved ones; and the pull-request template
  asks what changed, how it was tested and for screenshots (#30).
- Work starts from an issue a maintainer has labelled `approved`, sized for one pull request:
  `CONTRIBUTING.md` explains how and on what criteria a maintainer approves an issue, the idea
  form's new "Done when" field and how to claim an issue with a date and a confidence, and every
  pull request resolves an approved issue, except a small fix (#32).

## [1.5.6] — 2026-11-09

### Changed
- The deploy step in `RELEASING.md` switches back to `development` afterwards, and
  `RELEASING.md`, `AGENTS.md` and `CLAUDE.md` say to edit only on `development` or a feature
  branch, never on `main`.

## [1.5.5] — 2026-11-09

### Changed
- The new-issue page lists vulnerability reporting once, as GitHub's own "Report a security
  vulnerability" entry. The separate link to `SECURITY.md` is gone.

## [1.5.4] — 2026-11-09

### Added
- `ROADMAP.md`: the public roadmap, covering the engine, new demos, the brand restyle and the
  community.
- `CODE_OF_CONDUCT.md`: the Contributor Covenant 2.1.
- `SECURITY.md`: only the latest release is supported, and vulnerabilities are reported
  privately through GitHub.
- Issue templates for bug reports and ideas, with blank issues turned off, and a pull-request
  template with the contribution checklist.

### Changed
- The README's next steps point to the roadmap, which now holds the ideas that were listed
  there.

## [1.5.3] — 2026-11-08

### Fixed
- The company panel links to the lab's GitHub repository again, next to morpheustech.net.
  v1.5.1 had replaced that link instead of adding the website alongside it.

## [1.5.2] — 2026-11-08

### Fixed
- The company panel opens in the centre of the screen, and hides the control bar and the
  top-right logo while it is open. On phones it keeps its width instead of filling the screen.

## [1.5.1] — 2026-11-08

### Fixed
- The top-right logo opens the company panel again, as in v1.4.0, and the panel's link now
  goes to https://morpheustech.net instead of GitHub. v1.5.0 had made the logo itself a link.

## [1.5.0] — 2026-11-08

### Changed
- Relicensed from MIT to the **Apache License 2.0**, with an Apache-style `NOTICE`. Releases
  v1.0.0 to v1.4.0 remain under the MIT License. The Morpheus Tech name, logo and brand files
  stay outside the license.
- The top-right logo now links to https://morpheustech.net instead of opening the GitHub panel.
- The agent and architecture docs (`CLAUDE.md`, `AGENTS.md`, `ARCHITECTURE.md`) are
  self-contained: they name no paths outside this repo, and plans and the roadmap live in this
  repo and its issues.
- `npm run brand:sync` now needs `--org <brand repo>`; it no longer assumes where the brand
  repo is cloned.
- The README describes the lab as an open-source cellular-automata, math-engine and simulator
  project, built with the community.

### Added
- `RELEASING.md`: branches, versions, changelog format and the release steps.
- `CONTRIBUTING.md`: setup, branching, the changelog, and sign-off.
- The Developer Certificate of Origin: every commit must be signed off (`git commit -s`).
- CI on every pull request: a `build` check (`npm ci`, `npm run build`, including the brand
  check) and a `DCO` check that every commit is signed off by its author.

## [1.4.0] — 2026-11-08

### Changed
- The site moves to **lab.morpheustech.net**, built for the domain root. The repo's `github.io`
  project address redirects there; the pre-rename `…/morpheus-tech-web/` address no longer
  resolves.
- Renamed Morpheus Tech Lab, replacing "MatMagic" in the site and the README. The repo is now
  `morpheus-tech-lab`.
- `package.json` carries the release version instead of 0.0.0.
- `dist/` is no longer tracked; the `gh-pages` branch holds the build.

### Added
- Agent and architecture docs: `CLAUDE.md`, `AGENTS.md`, `ARCHITECTURE.md` and this changelog.
- The Morpheus Tech favicon, and the brand tokens ready for a restyle, pinned from `brand/v3.2.0`
  (`brand.lock`, `npm run brand:check`).
- `NOTICE`: the MIT License covers the code, not the Morpheus Tech name, logo or brand files.

## [1.3.0] — 2025-12-16
### Added
- Abelian sandpile mode.
- Sine wave mode.
- Configuration modal and a reworked control bar with a 3D/2D toggle.

## [1.2.0] — 2025-11-13
### Added
- Rule 30, in 1D and 2D.
- Boundary rules for corner, edge and face cells when wrapping is off.
- Flip-orientation toggle.

## [1.1.1] — 2025-11-06
### Changed
- Grid wrapping, cell size and the visual 3D grid refined.

## [1.1.0] — 2025-11-03
### Added
- Wireframe display, Perlin and Worley noise seeds, and a grid-wrap toggle.

## [1.0.0] — 2025-10-31
### Added
- Game of Life 3D on a 50³ grid, with orbit controls and playback.
