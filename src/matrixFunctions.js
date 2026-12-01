import { Grid3D } from './grid3D.js';
import { state } from './state.js';
import { getGpuDevice } from './gpu/device.js';
import { evolveOnGpu, gpuModeOf, isPlainGrid } from './gpu/engine.js';
import { convolve3D as denseStep } from './denseStep.js';
import { startPile, runFrom } from './sandpile/run.js';
import { settleOnGpu, gpuPays } from './gpu/sandpile.js';

// ---------------------------
// Matrix evolution
// ---------------------------

export async function generateSimulation(size, generations, shapeFn, useRule30 = false, useRule30_2D = false, useSineWave = false, useSandpile = false, sandpileParams = null) {
  const history = [];
  
  if (useSineWave) {
    // Generate sine wave simulation
    for (let gen = 0; gen <= generations; gen++) {
      const grid = generateSineWaveGrid(size, gen, generations);
      history.push(grid);
    }
  } else if (useSandpile) {
    // The Abelian sandpile (src/sandpile/, #219): its frames, played as the other modes' grids.
    // A big initial sand settles on the GPU where it can (#230), which gives the same pile; the
    // generations' drops settle on the CPU, faster there (src/gpu/sandpile.js says why). If the
    // GPU fails, the pile settles on the CPU instead, from its initial sand.
    const { dims = 2, initialSand = 0, perGeneration = 1 } = sandpileParams ?? {};
    const run = { size, dims, generations, initialSand, perGeneration };
    let pile = startPile(run);
    if (state.gpuCompute && gpuPays(initialSand, dims)) {
      const device = await getGpuDevice();
      if (device) {
        try {
          await settleOnGpu(device, pile);
        } catch (err) {
          console.warn('GPU settling of the sandpile stopped; settling it on the CPU.', err);
          pile = startPile(run);
        }
      }
    }
    for (const frame of runFrom(pile, run)) {
      history.push(frame);
    }
  } else {
    let grid = initMatrix(size, shapeFn);
    
    history.push(grid);

    // Compute on the GPU where it can. It gives the same grids as the CPU, so if it stops
    // part way (the device is lost, say), the CPU loop below carries on from its last grid.
    const gpuMode = state.gpuCompute ? gpuModeOf({ useRule30, useRule30_2D, useSineWave, useSandpile }) : null;
    if (gpuMode && generations > 0) {
      const device = await getGpuDevice();
      if (device && isPlainGrid(grid)) {
        try {
          const run = {
            mode: gpuMode,
            seed: grid,
            generations,
            wrapping: state.gridWrapping ?? true,
            rules: state.rules,
            boundaryRules: state.boundaryRules,
          };
          for await (const next of evolveOnGpu(device, run)) {
            history.push(next);
          }
        } catch (err) {
          console.warn(`GPU compute stopped after ${history.length - 1} generations; continuing on the CPU.`, err);
        }
        grid = history[history.length - 1];
      }
    }

    for (let i = history.length - 1; i < generations; i++) {
      if (useRule30_2D) {
        grid = evolveRule30_2D(grid);
      } else if (useRule30) {
        grid = evolveRule30(grid);
      } else {
        grid = convolve3D(grid);
      }
      history.push(grid);
    }
  }

  return history;
}

// ---------------------------
// Initialize starting matrix
// ---------------------------

/**
 * Initialize a 3D simulation grid.
 * @param {number} size - Size of the grid (NxNxN)
 * @param {function(Grid3D, number):void} shapeFn - Function that sets alive cells in the grid
 */
export function initMatrix(size, shapeFn) {
  const grid = new Grid3D(size, 0);

  if (typeof shapeFn === 'function') {
    shapeFn(grid, size);
  }

  return grid;
}

// ---------------------------
// Game of Life logic
// ---------------------------

/**
 * One Game of Life 3D generation on a dense grid, with the lab's current settings: wrapping,
 * rules and boundary rules from `state`. The step itself is in denseStep.js, which doesn't read
 * `state`, so Node can run it too.
 * @param {Grid3D} grid
 * @returns {Grid3D} the next generation
 */
export function convolve3D(grid) {
  return denseStep(grid, {
    wrapping: state.gridWrapping ?? true,
    rules: state.rules,
    boundaryRules: state.boundaryRules,
  });
}

// ---------------------------
// Rule 30 evolution (1D CA in 3D space)
// ---------------------------

/**
 * Rule 30: A 1D cellular automaton that evolves downward in 3D space.
 * Each layer (y-level) is computed from the layer above it using Rule 30.
 * Rule 30 pattern: 111→0, 110→0, 101→0, 100→1, 011→1, 010→1, 001→1, 000→0
 */
export function evolveRule30(grid) {
  const size = grid.size;
  const newGrid = new Grid3D(size, 0);
  const wrapping = state.gridWrapping ?? true;

  // Rule 30 lookup table
  const rule30 = {
    '111': 0,
    '110': 0,
    '101': 0,
    '100': 1,
    '011': 1,
    '010': 1,
    '001': 1,
    '000': 0
  };

  // Find the bottommost layer that has any cells using the active array
  let bottomLayer = -1;
  for (const [x, y, z] of grid.active) {
    bottomLayer = Math.max(bottomLayer, y);
  }

  // If no cells found, return empty grid
  if (bottomLayer === -1) {
    return newGrid;
  }

  // Copy all existing cells to the new grid
  for (const [x, y, z] of grid.active) {
    newGrid.set(x, y, z, 1);
  }

  // If we've reached the bottom of the space, can't evolve further
  if (bottomLayer >= size - 1) {
    return newGrid;
  }

  // Evolve one new layer below the bottommost layer
  const newLayerY = bottomLayer + 1;
  const sourceLayerY = bottomLayer; // Evolve from the bottommost layer

  // Helper to get neighbor value with wrapping
  const getNeighbor = (x, y, z, dx) => {
    const nx = x + dx;
    if (wrapping) {
      return grid.get(grid._wrap(nx), y, z);
    } else {
      const clampedX = Math.max(0, Math.min(size - 1, nx));
      return grid.get(clampedX, y, z);
    }
  };

  // For each z slice, evolve the new layer based on the source layer
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      // Get the three neighbors from the source layer (left, center, right)
      const left = getNeighbor(x, sourceLayerY, z, -1);
      const center = grid.get(x, sourceLayerY, z);
      const right = getNeighbor(x, sourceLayerY, z, 1);
      
      // Create pattern string - ensure values are 0 or 1
      const pattern = `${left}${center}${right}`;
      
      // Apply Rule 30
      const newValue = rule30[pattern] !== undefined ? rule30[pattern] : 0;
      
      // Set the cell in the new layer below
      if (newValue === 1) {
        newGrid.set(x, newLayerY, z, 1);
      }
    }
  }

  return newGrid;
}

// ---------------------------
// Rule 30 2D evolution (2D CA in 3D space)
// ---------------------------

/**
 * Rule 30 2D: A 2D cellular automaton that evolves downward in 3D space.
 * Each layer (y-level) is computed from the layer above it using Rule 30 adapted for 2D.
 * Uses the full 3x3 neighborhood (9 cells, including the center) from the previous generation.
 * The classic 1D Rule 30 behaviour is preserved when activity is confined to a single row.
 */
export function evolveRule30_2D(grid) {
  const size = grid.size;
  const newGrid = new Grid3D(size, 0);
  const wrapping = state.gridWrapping ?? true;

  // Rule 30 lookup table (same as 1D version)
  const rule30 = {
    '111': 0,
    '110': 0,
    '101': 0,
    '100': 1,
    '011': 1,
    '010': 1,
    '001': 1,
    '000': 0
  };

  // Find the bottommost layer that has any cells using the active array
  let bottomLayer = -1;
  for (const [x, y, z] of grid.active) {
    bottomLayer = Math.max(bottomLayer, y);
  }

  // If no cells found, return empty grid
  if (bottomLayer === -1) {
    return newGrid;
  }

  // Copy all existing cells to the new grid
  for (const [x, y, z] of grid.active) {
    newGrid.set(x, y, z, 1);
  }

  // If we've reached the bottom of the space, can't evolve further
  if (bottomLayer >= size - 1) {
    return newGrid;
  }

  // Evolve one new layer below the bottommost layer
  const newLayerY = bottomLayer + 1;
  const sourceLayerY = bottomLayer; // Evolve from the bottommost layer

  // Helper to get neighbor value with wrapping
  const getNeighbor = (x, y, z, dx, dz) => {
    const nx = x + dx;
    const nz = z + dz;
    if (wrapping) {
      return grid.get(grid._wrap(nx), y, grid._wrap(nz));
    } else {
      const clampedX = Math.max(0, Math.min(size - 1, nx));
      const clampedZ = Math.max(0, Math.min(size - 1, nz));
      return grid.get(clampedX, y, clampedZ);
    }
  };

  // For each cell in the new layer, evolve based on the full 3x3 neighborhood from source layer
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const topLeft = getNeighbor(x, sourceLayerY, z, -1, -1);
      const top = getNeighbor(x, sourceLayerY, z, 0, -1);
      const topRight = getNeighbor(x, sourceLayerY, z, 1, -1);
      const left = getNeighbor(x, sourceLayerY, z, -1, 0);
      const center = grid.get(x, sourceLayerY, z);
      const right = getNeighbor(x, sourceLayerY, z, 1, 0);
      const bottomLeft = getNeighbor(x, sourceLayerY, z, -1, 1);
      const bottom = getNeighbor(x, sourceLayerY, z, 0, 1);
      const bottomRight = getNeighbor(x, sourceLayerY, z, 1, 1);

      // Evaluate Rule 30 along each row of the 3x3 neighborhood
      const topPattern = `${topLeft}${top}${topRight}`;
      const midPattern = `${left}${center}${right}`;
      const bottomPattern = `${bottomLeft}${bottom}${bottomRight}`;

      const topResult = rule30[topPattern] ?? 0;
      const midResult = rule30[midPattern] ?? 0;
      const bottomResult = rule30[bottomPattern] ?? 0;

      // Combine row results: preserve classic Rule 30 when only the middle row is active,
      // but allow the other neighbors to toggle the outcome based on their own Rule 30 evaluations.
      const parity = (topResult + bottomResult) % 2;
      const newValue = parity === 0 ? midResult : (midResult ^ 1);

      // Set the cell in the new layer below
      if (newValue === 1) {
        newGrid.set(x, newLayerY, z, 1);
      }
    }
  }

  return newGrid;
}

// ---------------------------
// Sine Wave generation
// ---------------------------

/**
 * Generate a sine wave grid for a specific generation/time step.
 * Maps sin(x) to y coordinates, with the wave animating over time.
 * @param {number} size - Size of the grid (NxNxN)
 * @param {number} generation - Current generation (0 to generations)
 * @param {number} totalGenerations - Total number of generations
 * @returns {Grid3D} - Grid with sine wave pattern
 */
export function generateSineWaveGrid(size, generation, totalGenerations) {
  const grid = new Grid3D(size, 0);
  
  // Parameters for the sine wave
  const frequency = 2 * Math.PI / size; // Number of cycles across the grid
  const amplitude = (size - 1) / 2; // Half the grid size (for scaling)
  const center = (size - 1) / 2; // Center of the grid
  
  // Phase shift over time - makes the wave move/animate
  const phaseShift = (generation / totalGenerations) * 2 * Math.PI;
  
  // For each x position, calculate the y position from sin(x)
  for (let x = 0; x < size; x++) {
    // Calculate sin value at this x position with phase shift
    const sinValue = Math.sin(frequency * x + phaseShift);
    
    // Map sin value (-1 to 1) to y coordinate (0 to size-1)
    // sinValue ranges from -1 to 1
    // We want y to range from 0 to size-1
    const y = Math.round(center + sinValue * amplitude);
    
    // Clamp y to valid range
    const clampedY = Math.max(0, Math.min(size - 1, y));
    
    // Set cells along the z-axis to create a 3D wave surface
    // This creates a wave that extends in the z direction
    for (let z = 0; z < size; z++) {
      grid.set(x, clampedY, z, 1);
    }
  }
  
  return grid;
}
