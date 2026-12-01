// state.js
import { perlinShape, cubeShape, tetrahedronShape, octahedronShape, worleyShape, rule30Shape } from './shapeGenerators.js';
import { initialSetup } from './explore/setup.js';

/**
 * Calculate isolation and overcrowding rules from survival values
 * @param {number[]} survival - Array of survival neighbor counts
 * @param {number} maxNeighbors - Maximum number of neighbors (26 for interior, 7 for corner, 11 for edge, 17 for face)
 * @returns {Object} Object with isolation and overcrowding arrays
 */
function calculateDeathRules(survival, maxNeighbors) {
  if (!survival || survival.length === 0) {
    return {
      isolation: [],
      overcrowding: []
    };
  }
  
  const minSurvival = Math.min(...survival);
  const maxSurvival = Math.max(...survival);
  
  // Isolation: all values from 0 to (minSurvival - 1)
  const isolation = [];
  for (let i = 0; i < minSurvival; i++) {
    isolation.push(i);
  }
  
  // Overcrowding: all values from (maxSurvival + 1) to maxNeighbors
  const overcrowding = [];
  for (let i = maxSurvival + 1; i <= maxNeighbors; i++) {
    overcrowding.push(i);
  }
  
  return { isolation, overcrowding };
}

// Calculate initial rules from survival values
const initialSurvival = Array.from({ length: 11 }, (_, i) => i + 5); // 5-15
const initialDeathRules = calculateDeathRules(initialSurvival, 26);

const initialCornerSurvival = [2, 3, 4];
const cornerDeathRules = calculateDeathRules(initialCornerSurvival, 7);

const initialEdgeSurvival = [2, 3, 4, 5, 6];
const edgeDeathRules = calculateDeathRules(initialEdgeSurvival, 11);

const initialFaceSurvival = [3, 4, 5, 6, 7, 8, 9];
const faceDeathRules = calculateDeathRules(initialFaceSurvival, 17);

// Mutable state
export const state = {
  sim_size: 50,
  sim_generations: 100,
  viewMode: null,
  sliceAxis: null,
  sliceIndex: null,
  currentGen: 0,
  isPlaying: false,
  isReversing: false,
  gridWrapping: true,
  showWireframeGrid: false,
  showCellWireframe: false,
  showHUD: true, // HUD displays are visible by default
  cellSize: 1.2, // Size of cells (points and wireframe cubes)
  scene: null,
  renderer: null,
  camera: null,
  controls: null,
  autoRotateActive: false,
  userHasInteracted: false,
  autoRotateStartTime: null,
  autoRotateInitialPosition: null,
  autoRotateInitialRadius: null,
  autoRotateInitialAngle: null,
  simulationData: null,
  simulationModel: null,
  controlsInitialized: false,
  shapeKey: "cube",
  // Game of Life 3D (bounded)'s shape, kept while Rule 30 runs on its own (src/hudSettings.js)
  lifeShapeKey: "cube",
  simulationMode: "explore", // the lab opens in Explore (src/explore/)
  useRule30: false,
  useRule30_2D: false,
  useSineWave: false,
  useSandpile: false,
  flipOrientation: false,
  // Compute Game of Life 3D and Rule 30 on the GPU when it's available (src/gpu/). The
  // control bar's toggle sets this, and remembers it per browser.
  gpuCompute: true,
  // Explore (src/explore/): its settings, as one value (src/explore/setup.js): the seed, the
  // rules, the arena and the memory limit, which the HUD's boxes show and change. Set below,
  // from the cube's shape settings.
  explore: null,
  // The sandpile (src/sandpile/, #219): a flat pile (dims 2) or one in the cube (dims 3, #229);
  // grains settled at the centre before generation 0, and grains dropped there each generation.
  // Its edge is always open: grains past it fall off. Each of the two keeps its own settings in
  // byDims, so switching 2D and 3D brings back what each had; modeValues.sandpile holds the size
  // and generations of the one running.
  sandpileParams: {
    dims: 2,
    initialSand: 0,
    perGeneration: 1,
    byDims: {
      2: { size: 50, generations: 1000, initialSand: 0, perGeneration: 1 },
      // One grain a generation would fill a ball of only about 4 cells' radius in 1,000
      // generations, so the 3D pile drops 100: 50,000 grains, about 15 cells' radius
      3: { size: 37, generations: 500, initialSand: 0, perGeneration: 100 },
    },
  },
  // Store per-mode values for size and generations
  modeValues: {
    gameOfLife: { size: 50, generations: 100 },
    sineWave: { size: 50, generations: 100 },
    rule30Stack: { size: null, generations: 100 }, // Rule 30's stacked 3D view; size is auto-calculated
    sandpile: { size: 50, generations: 1000 },
    monteCarlo: { size: 50, generations: 100 }
  },
  shapes: {
    perlin: perlinShape(10, 0.3, 30),
    cube: cubeShape(5, 1),
    tetrahedron: tetrahedronShape(13),
    octahedron: octahedronShape(8, 1),
    worley: worleyShape(8, 0.5, 20),
    rule30: rule30Shape()
  },
  // Simulation rules (neighbor counts)
  // Isolation and overcrowding are automatically calculated from survival
  rules: {
    birth: [9, 10],
    survival: initialSurvival, // 5-15
    isolation: initialDeathRules.isolation, // 0-4 (calculated from survival)
    overcrowding: initialDeathRules.overcrowding, // 16-26 (calculated from survival)
  },
  // Boundary rules for cells with fewer neighbors (proportional to interior rules)
  // Only applied when grid wrapping is OFF
  // Isolation and overcrowding are automatically calculated from survival
  boundaryRules: {
    // Corner cells: 7 neighbors (7/26 ≈ 0.269 of interior)
    // All 3 coordinates are on boundary (0 or size-1)
    corner: {
      birth: [2, 3],
      survival: initialCornerSurvival,
      isolation: cornerDeathRules.isolation, // Calculated from survival
      overcrowding: cornerDeathRules.overcrowding, // Calculated from survival
    },
    // Edge cells (two faces): 11 neighbors (11/26 ≈ 0.423 of interior)
    // Exactly 2 coordinates are on boundary
    edgeTwoFaces: {
      birth: [4],
      survival: initialEdgeSurvival,
      isolation: edgeDeathRules.isolation, // Calculated from survival
      overcrowding: edgeDeathRules.overcrowding, // Calculated from survival
    },
    // Face cells (one face): 17 neighbors (17/26 ≈ 0.654 of interior)
    // Exactly 1 coordinate is on boundary
    face: {
      birth: [6],
      survival: initialFaceSurvival,
      isolation: faceDeathRules.isolation, // Calculated from survival
      overcrowding: faceDeathRules.overcrowding, // Calculated from survival
    },
  },
  shapeParams: {
    perlin: { size: 10, density: 0.3, regionSize: 25 },
    cube: { size: 10, density: 1 },
    tetrahedron: { size: 13, density: 1 },
    octahedron: { size: 8, density: 1 },
    worley: { size: 8, density: 0.3, regionSize: 25 }
  },
  get shapeFn() {
    return this.shapes[this.shapeKey];
  },
  reset() {
    this.viewMode = null;
    this.sliceAxis = null;
    this.sliceIndex = null;
    this.currentGen = 0;
    this.isPlaying = false;
    this.isReversing = false;
    // Don't reset this - set up
    // this.scene = null;
    // this.renderer = null;
    // this.camera = null;
    this.simulationData = null;
    this.simulationModel = null;
    // this.shapeKey = "cube";
    // Don't reset useRule30 - it persists until explicitly changed
  }
};

// Explore opens on the cube in the shape settings above, under the default rules
state.explore = initialSetup(state.shapeParams.cube);
