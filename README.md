<p align="center">
  <a href="https://lab.morpheustech.net/" target="_blank" rel="noopener noreferrer">
    <img src="src/assets/images/morpheus-tech.png" alt="Morpheus Tech" width="120"/>
  </a>
</p>

<h1 align="center">Morpheus Tech Lab</h1>

<p align="center">
  <img src="src/assets/images/game-of-life-screenshot-readme.png" alt="Game of Life 3D in the lab" width="400"/>
</p>

<div align="center">

| | |
|----------------------|--------------------------|
| **Creator:** | <a href="https://github.com/wmauz677" target="_blank" rel="noopener noreferrer">Weston Mauz</a> |
| **Company:** | Morpheus Tech LLC |
| **Release:** | v1.10.1 - November 27th, 2026 |
| **Lab** | <a href="https://lab.morpheustech.net/" target="_blank" rel="noopener noreferrer">lab.morpheustech.net</a> |
| **Company** | <a href="https://morpheustech.net/" target="_blank" rel="noopener noreferrer">morpheustech.net</a> |

</div>

### Project Index:

1. [Mission Statement](#1-mission-statement)
2. [Rules](#2-rules)
3. [Design Methodology](#3-design-methodology)
4. [Status](#4-status)
5. [Next Steps](#5-next-steps)
6. [Run Locally](#6-run-locally)
7. [License](#7-license)

## 1. Mission Statement

**Morpheus Tech Lab** is a platform for the community to explore and research cellular automata.
It began by re-imagining <a href="https://en.wikipedia.org/wiki/Conway%27s_Game_of_Life" target="_blank" rel="noopener noreferrer">Conway's Game of Life</a>
in three dimensions, and it now holds several automata, in 2D and 3D, that you can seed, play,
rewind, slice and orbit, under rules you choose. Everything is free to use in your browser at
<a href="https://lab.morpheustech.net/" target="_blank" rel="noopener noreferrer">lab.morpheustech.net</a>,
and runs on your own computer; nothing is sent anywhere.

The lab is built on one idea: a community working in the open will build and improve this
software better than any one person could. So all of it is open source, under the Apache License
2.0, and every part is open to contribution: new automata, faster engines, research and findings,
fixes and docs. Morpheus Tech LLC maintains it. To take part, see
[CONTRIBUTING.md](CONTRIBUTING.md) and the [roadmap](ROADMAP.md). Everyone taking part follows the
[code of conduct](CODE_OF_CONDUCT.md), and vulnerabilities are reported privately, as
[SECURITY.md](SECURITY.md) says.

## 2. Rules

In the Game of Life modes, every cell is alive or dead, and each generation it counts its live
neighbours: 8 on a flat grid, 26 in a cube. A rule says which counts bring a dead cell to life
(**B**, birth) and which keep a live cell alive (**S**, survival), written in the shorthand Life
programs share. Conway's Game of Life is **B3/S23**; the lab's 3D default is **B9,10/S5–15**.
Both are only starting points: every Life mode lets you set your own rule.

The pictures are from the lab's Guide (steps 3 and 6): a cell (orange) and its live neighbours
now, and the same cell in the next generation.

| Outcome | When it happens | 2D: Conway's B3/S23 | 3D: the lab's B9,10/S5–15 |
|---|---|:---:|:---:|
| **Birth** | A dead cell's count is in B | <img src="src/assets/images/readme/rule-2d-birth.png" alt="2D: a dead cell with 3 live neighbours is born" width="300"> | <img src="src/assets/images/readme/rule-3d-birth.png" alt="3D: a dead cell with 9 live neighbours is born" width="300"> |
| **Survival** | A live cell's count is in S | <img src="src/assets/images/readme/rule-2d-survival.png" alt="2D: a live cell with 2 live neighbours survives" width="300"> | <img src="src/assets/images/readme/rule-3d-survival.png" alt="3D: a live cell with 8 live neighbours survives" width="300"> |
| **Death by isolation** | A live cell's count is below S | <img src="src/assets/images/readme/rule-2d-isolation.png" alt="2D: a live cell with 1 live neighbour dies" width="300"> | <img src="src/assets/images/readme/rule-3d-isolation.png" alt="3D: a live cell with 4 live neighbours dies" width="300"> |
| **Death by overcrowding** | A live cell's count is above S | <img src="src/assets/images/readme/rule-2d-overcrowding.png" alt="2D: a live cell with 4 live neighbours dies" width="300"> | <img src="src/assets/images/readme/rule-3d-overcrowding.png" alt="3D: a live cell with 17 live neighbours dies" width="300"> |

The [manual](MANUAL.md#life-rules) has the full state transition table, for any rule. Walls in
the bounded mode and the unbounded arena have rules of their own, and Rule 30, the sandpile and
Wireworld 3D follow theirs; the manual has those too.

## 3. Design Methodology

### Tools
This project is built with vanilla JavaScript and the <a href="https://threejs.org" target="_blank" rel="noopener noreferrer">three.js</a> library. <a href="https://cursor.com" target="_blank" rel="noopener noreferrer">Cursor</a>, <a href="https://chatgpt.com" target="_blank" rel="noopener noreferrer">ChatGPT</a>, & <a href="https://claude.ai/" target="_blank" rel="noopener noreferrer">Claude</a> were used to assist with writing code, researching mathematical concepts, & brainstorming different ideas.

The lab is currently developed on <a href="https://omarchy.org" target="_blank" rel="noopener noreferrer">Omarchy</a>, an Arch Linux setup with the Hyprland window manager, running on a <a href="https://www.minisforum.com" target="_blank" rel="noopener noreferrer">Minisforum</a> mini PC with an AMD Ryzen AI 9 HX 370 and its Radeon 890M graphics. Earlier versions were programmed on an M4 <a href="https://www.apple.com/mac-mini/" target="_blank" rel="noopener noreferrer">Mac Mini</a> & M1 <a href="https://www.apple.com/shop/buy-mac/macbook-air" target="_blank" rel="noopener noreferrer">MacBook Air</a> using macOS.

### Resources
Much of the inspiration for the design for this project was from <a href="https://www.youtube.com/@3blue1brown" target="_blank" rel="noopener noreferrer">3Blue1Brown</a>, specifically the course <a href="https://www.youtube.com/watch?v=fNk_zzaMoSs&list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab" target="_blank" rel="noopener noreferrer">Essence of linear algebra</a>. Further inspiration came from the <a href="https://lexfridman.com/podcast/" target="_blank" rel="noopener noreferrer">Lex Friedman Podcast</a>, specifically conversations with <a href="https://www.youtube.com/watch?v=ez773teNFYA" target="_blank" rel="noopener noreferrer">Stephen Wolfram</a> & <a href="https://www.youtube.com/watch?v=YDjOS0VHEr4" target="_blank" rel="noopener noreferrer">Neil Gershenfeld</a>. Two Game of Life websites also helped formulate the UI, such as <a href="https://playgameoflife.com" target="_blank" rel="noopener noreferrer">Play Game of Life</a> & <a href="https://conwaylife.com" target="_blank" rel="noopener noreferrer">Conway Life</a>. Finally, an interview of Conway himself, by <a href="https://www.youtube.com/watch?v=R9Plq-D1gEk" target="_blank" rel="noopener noreferrer">Numberphile</a>.

### Process
The original idea began on pen-and-paper, starting with a 3D drawing representing a 3D cube made of cubes (see company logo).

The 3D model was determined to be best represented mathematically by a three dimensional matrix, as linear algebra can be leveraged for computational efficiency. The idea was then delivered to various LLM to build a prototype of the software in Python. That prototype, was then reviewed & re-written line-by-line by a human software engineer. That version was then translated to javascript by an LLM, then passed back to the human engineer to be re-written manually, again. There were many iterations & refactors performed by handing off between LLM & human engineer. The end goal of this process was to deliver software that was clearly human readable & followed software development best practices. Since then, it has been "pencils down": every change has been made exclusively with an LLM, guided by a human engineer.

<table>
<tr>
<td align="center" valign="middle" width="260">✏️ <b>Pen and paper</b><br>a cube made of cubes<br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/game-of-life-3d-drawing.png" alt="The first drawing: a 3D cube made of cubes, on paper" width="210"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🧮 <b>Math</b><br>a 3D matrix, for linear algebra<br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/math-matrix.gif" alt="A 3 by 3 by 3 cube of cells splits into its three layers, and each layer becomes a 3 by 3 grid of 1s (alive) and 0s (dead): together, a 3D matrix" width="400"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🟦 <b>LLMs build a Python prototype</b><br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/progress-0.gif" alt="An early Python plot: a wireframe octahedron turning in 3D" width="210"> <img src="src/assets/images/readme/progress-1.gif" alt="Python prototype: a blue seed growing over 30 generations inside a grid of dead cells" width="210"> <img src="src/assets/images/readme/progress-2.gif" alt="Python prototype: the grid shown slice by slice, each cell a coloured ball" width="210"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🟧 <b>A human engineer reviews it and rewrites it line by line</b><br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/progress-3.gif" alt="The rewritten prototype: a dense cube of live and dead cells" width="210"> <img src="src/assets/images/readme/progress-4.gif" alt="The rewritten prototype: a cube collapsing into a sphere and growing back" width="210"> <img src="src/assets/images/readme/progress-5.jpg" alt="The rewritten prototype: a sphere of cells in green and orange" width="210"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🟦 <b>An LLM translates it to JavaScript</b><br><br>⬇️<br><br>🟧 <b>The engineer rewrites it by hand again</b><br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/progress-6.gif" alt="In JavaScript: a point cloud of cells in cyan and pink, turning" width="210"> <img src="src/assets/images/readme/progress-7.gif" alt="In JavaScript: the point cloud zoomed, sliced and turned" width="210"> <img src="src/assets/images/readme/progress-8.jpg" alt="In JavaScript: live cells drawn as wireframe cubes" width="210"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🔁 <b>Refactor</b><br>LLM and engineer hand it back and forth, until it is human readable and follows best practices<br><br>⬇️</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/progress-9.gif" alt="Game of Life 3D in the browser, growing from a cube" width="210"></td>
</tr>
<tr>
<td align="center" valign="middle" width="260">🟪 <b>Pencils down</b><br>every change since is made with an LLM, guided by a human engineer</td>
<td align="center" valign="middle"><img src="src/assets/images/readme/now-life3d.gif" alt="Today: Game of Life 3D (unbounded) running Cube10, a cube that swells into a ball" width="260"> <img src="src/assets/images/readme/now-life2d.gif" alt="Today: Game of Life 2D, zoomed in on a random soup as it settles into blinkers, blocks and gliders" width="260"><br><img src="src/assets/images/readme/now-rule30.gif" alt="Today: Rule 30 drawing its triangle down the board, a row a generation" width="260"> <img src="src/assets/images/readme/now-wireworld.gif" alt="Today: Wireworld 3D, a full adder built of wire, with electrons running along it" width="260"></td>
</tr>
</table>

<p align="center">🟦 LLM steps &nbsp; 🟧 Human steps &nbsp; 🟪 LLM, guided by a human</p>

## 4. Status

### Simulation modes

| Mode | What it is |
|---|---|
| **Game of Life 3D (unbounded)** | Life in 3D with no walls, so a pattern grows as far as it likes. Any rule, preset seeds and ships, a seed editor, and an optional arena |
| **Game of Life 3D (bounded)** | Life in a fixed cube that wraps around or has walls, computed ahead so you can scrub and play it backwards |
| **Game of Life 2D** | Conway's Life on a flat board of up to 8,192² cells, under any rule, with a paint tool and RLE import and export |
| **Rule 30** | Wolfram's elementary automaton, scrolling without end, and the lab's own 2D variant, flat or stacked in 3D |
| **Abelian Sandpile** | Grains of sand that topple into fractal patterns, on a flat pile or filling a cube |
| **Wireworld 3D** | The automaton for digital circuits, in 3D: logic gates, adders, a Rule 30 machine and a Game of Life computer, with a circuit editor |
| **Sine Wave** | A smooth wave field, a visual reference |

### Also in the lab

- **Contests**: Season 0's Speed, Methuselah and Classic Methuselah, open until 31 March 2027,
  11:59 PM Central Time, to entrants 13 or older. Every entry is verified by replaying it, and the
  verified ones are listed in each contest's Hall of Fame.
- **Guide**: a ten-step introduction to cellular automata, with animations and sources.
- **Atlas**: *An atlas of Life in 3D*, the lab's working paper on 3D Life's rules and what lives
  in them.

Game of Life 3D (bounded), Game of Life 2D and Rule 30's stacked view compute on your GPU with
WebGPU where your browser has it, and on the CPU otherwise, with the same results. Every mode,
setting, file format and limit is described in the [manual](MANUAL.md).

## 5. Next Steps
More demos are coming to the lab. Feedback is welcome, so please reach out or tag us in your
content. Where the lab is heading, and what is ready to pick up, is in the
[roadmap](ROADMAP.md); to build something on it, see [CONTRIBUTING.md](CONTRIBUTING.md).

## 6. Run Locally

Requires Node.js 20.19 or newer (for Vite 7).

1. Clone the repository
2. `npm install`
3. `npm run dev`, then open http://localhost:5180

`npm run build` writes the production site to `dist/`, `npm run preview` serves it, and
`npm test` runs the tests. The command-line scripts, for checking contest results and building
Wireworld 3D circuits, are in the [manual](MANUAL.md#command-line-scripts).

Releases are published to GitHub Pages by the maintainers, following [RELEASING.md](RELEASING.md); see [CHANGELOG.md](CHANGELOG.md) for what each version changed.

## 7. License

The code is licensed under the [Apache License 2.0](LICENSE) from v1.5.0; releases v1.0.0 to
v1.4.0 remain under the MIT License. The Morpheus Tech name, logo and brand files are not
covered by it; see [NOTICE](NOTICE).
