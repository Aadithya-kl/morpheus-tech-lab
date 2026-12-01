// animation.js
import { state } from './state.js';
import { updatePoints } from './simulationModel.js';
import { isExplore, exploreFrame, setSpeed } from './explore/explore.js';
import { isEditorOpen, editorFrame } from './explore/editor.js';
import { isContests, contestsFrame, watchSpeed } from './contests/contests.js';
import { isGuideOpen } from './guide/guide.js';
import { isAtlasOpen } from './atlas/atlas.js';
import { isFlat, flatFrame, setFlatSpeed } from './flat/flat.js';
import { isWireworld, wireworldFrame, setWireSpeed } from './wireworld/wireworld.js';
import { isWireEditorOpen, wireEditorFrame } from './wireworld/editor.js';

let lastFrameTime = 0;
let lastUpdateTime = 0;

let fps = 60;
let frameInterval = 1000 / fps;

let frameCount = 0;
let lastFpsUpdate = 0;
let measuredFps = 0;

let simSpeed = 2.6;        // user multiplier (1/4 of the way up: 0.1 + (10-0.1)*0.25 = 2.575, rounded to 2.6)
const baseInterval = 100;  // ms per generation at normal speed → 10 gens/s base rate

// Auto-rotation parameters
const ROTATION_DURATION = 10000; // 10 seconds for full 360° rotation

// Track user input to stop auto-rotation
function setupUserInputTracking() {
  const stopAutoRotate = () => {
    if (state.autoRotateActive) {
      state.autoRotateActive = false;
      state.userHasInteracted = true;
      // Clear stored initial values
      state.autoRotateInitialPosition = null;
      state.autoRotateInitialRadius = null;
      state.autoRotateInitialAngle = null;
      // Re-enable OrbitControls
      if (state.controls) {
        state.controls.enabled = true;
      }
    }
  };

  // Track mouse events
  document.addEventListener('mousedown', stopAutoRotate, { once: true });
  document.addEventListener('mousemove', stopAutoRotate, { once: true });
  document.addEventListener('wheel', stopAutoRotate, { once: true });
  
  // Track touch events
  document.addEventListener('touchstart', stopAutoRotate, { once: true });
  document.addEventListener('touchmove', stopAutoRotate, { once: true });
  
  // Track keyboard events
  document.addEventListener('keydown', stopAutoRotate, { once: true });
  document.addEventListener('keyup', stopAutoRotate, { once: true });
  
  // Track any control interactions
  const interactiveElements = document.querySelectorAll('button, input, select, [role="button"]');
  interactiveElements.forEach(el => {
    el.addEventListener('click', stopAutoRotate, { once: true });
    el.addEventListener('input', stopAutoRotate, { once: true });
    el.addEventListener('change', stopAutoRotate, { once: true });
  });
}

// Initialize user input tracking
setupUserInputTracking();

const fpsDisplay = document.getElementById('fps-value');
const speedControl = document.getElementById('speed-control');

function updateSpeedDisplay() {
  const gensPerSecond = (1000 / (baseInterval / simSpeed)).toFixed(0);
  // Update bottom display
  const bottomSpeedValue = document.getElementById('bottom-speed-value');
  if (bottomSpeedValue) {
    bottomSpeedValue.textContent = `${gensPerSecond}`;
  }
}

if (speedControl) {
  // Initialize slider value to match simSpeed
  speedControl.value = simSpeed;
  speedControl.addEventListener('input', (e) => {
    simSpeed = parseFloat(e.target.value);
    // Explore asks its Worker for that many generations per second instead
    if (isExplore()) setSpeed(e.target.value);
    else if (isFlat()) setFlatSpeed(e.target.value); // Game of Life 2D's Worker, as Explore's
    else if (isWireworld()) setWireSpeed(e.target.value); // Wireworld 3D's Worker, as the flat modes'
    else if (isContests()) watchSpeed(e.target.value); // Watch's rate, as Explore's; else nothing runs
    else updateSpeedDisplay();
  });
  updateSpeedDisplay(); // initialize on load
}

export function animate(currentTime) {
  requestAnimationFrame(animate);

  if (!lastFrameTime) lastFrameTime = currentTime;
  const elapsedFrame = currentTime - lastFrameTime;

  // maintain smooth rendering at ~60 FPS
  if (elapsedFrame >= frameInterval) {
    lastFrameTime = currentTime - (elapsedFrame % frameInterval);

    // === Auto-rotation ===
    if (state.autoRotateActive && state.camera && state.controls) {
      // Store initial camera position on first frame of rotation
      if (!state.autoRotateInitialPosition) {
        const initialPos = state.camera.position;
        state.autoRotateInitialPosition = initialPos.clone();
        state.autoRotateInitialRadius = Math.sqrt(initialPos.x * initialPos.x + initialPos.z * initialPos.z);
        state.autoRotateInitialAngle = Math.atan2(initialPos.z, initialPos.x);
      }
      
      const elapsed = currentTime - state.autoRotateStartTime;
      
      if (elapsed < ROTATION_DURATION) {
        // Disable OrbitControls during auto-rotation
        state.controls.enabled = false;
        
        // Calculate rotation angle (0 to 2π)
        const angle = (elapsed / ROTATION_DURATION) * Math.PI * 2;
        
        // Calculate new camera position in a circle around origin
        // Start from initial angle and rotate by the elapsed angle
        const newAngle = state.autoRotateInitialAngle + angle;
        const x = state.autoRotateInitialRadius * Math.cos(newAngle);
        const z = state.autoRotateInitialRadius * Math.sin(newAngle);
        const y = state.autoRotateInitialPosition.y; // Keep same height
        
        state.camera.position.set(x, y, z);
        state.camera.lookAt(0, 0, 0); // Always look at center
      } else {
        // Rotation complete, stop auto-rotation
        state.autoRotateActive = false;
        state.userHasInteracted = true;
        // Clear stored initial values
        state.autoRotateInitialPosition = null;
        state.autoRotateInitialRadius = null;
        state.autoRotateInitialAngle = null;
        // Re-enable OrbitControls
        state.controls.enabled = true;
      }
    }

    // === FPS Measurement ===
    frameCount++;
    const now = performance.now();
    if (now - lastFpsUpdate >= 1000) {
      measuredFps = frameCount;
      frameCount = 0;
      lastFpsUpdate = now;
      if (fpsDisplay) fpsDisplay.textContent = measuredFps.toFixed(0);
    }

    // The seed editor takes over the view while it is open, and draws only when something changes;
    // Explore's view waits behind it
    if (isEditorOpen()) {
      editorFrame();
      return;
    }
    // So does Wireworld 3D's circuit editor (#236); the run waits, paused, behind it
    if (isWireEditorOpen()) {
      wireEditorFrame();
      return;
    }

    // The Contests mode draws nothing in 3D, so a run has the machine to itself; only its
    // panel's countdown moves
    if (isContests()) {
      contestsFrame(currentTime);
      return;
    }

    // The guide (#159) and the Atlas (#185) cover the view: nothing moves or draws behind them
    if (isGuideOpen() || isAtlasOpen()) {
      lastUpdateTime = currentTime;
      return;
    }

    // A flat mode draws on its own canvas over the 3D view, only when something changed; the 3D
    // view waits behind it, drawing nothing (src/flat/, #210)
    if (isFlat()) {
      flatFrame(currentTime);
      return;
    }

    // === Simulation Timing ===
    if (!lastUpdateTime) lastUpdateTime = currentTime;
    const elapsedSim = currentTime - lastUpdateTime;

    if (isExplore()) {
      // Explore streams generations from its Worker: draw the latest, and follow the pattern
      exploreFrame(currentTime);
    } else if (isWireworld()) {
      // Wireworld 3D's Worker posts frames: the latest recolours the circuit (#220)
      wireworldFrame();
    } else if (elapsedSim >= baseInterval / simSpeed) {
      lastUpdateTime = currentTime;

      if (state.isPlaying && state.simulationData?.length) { // none after a refused run (#123)
        const totalGens = state.simulationData.length;
        state.currentGen = state.isReversing
          ? (state.currentGen - 1 + totalGens) % totalGens
          : (state.currentGen + 1) % totalGens;
      }

      updatePoints();
    }

    // Update OrbitControls (only if enabled)
    if (state.controls && state.controls.enabled) {
      state.controls.update();
    }

    // Always render the scene
    state.renderer.render(state.scene, state.camera);

    // Safety: hide loading overlay once we are rendering with data
    const overlay = document.getElementById('loading-overlay');
    if (overlay && !overlay.classList.contains('hidden') && state.simulationData && state.simulationModel) {
      overlay.classList.add('hidden');
    }
  }
}



// let lastFrameTime = 0;
// const fps = 60;
// const frameInterval = 1000 / fps; // ~16.67 ms per frame

// export function animate(currentTime) {
//   requestAnimationFrame(animate);

//   if (!lastFrameTime) lastFrameTime = currentTime;

//   const elapsed = currentTime - lastFrameTime;

//   // Only render if enough time has passed for 60 FPS
//   if (elapsed >= frameInterval) {
//     lastFrameTime = currentTime - (elapsed % frameInterval);

//     if (state.isPlaying) {
//       const totalGens = state.simulationData.length;
//       state.currentGen = state.isReversing
//         ? (state.currentGen - 1 + totalGens) % totalGens
//         : (state.currentGen + 1) % totalGens;
//     }

//     updatePoints();
//     state.renderer.render(state.scene, state.camera);
//   }
// }

// export function animate() {
//   requestAnimationFrame(animate);

//   if (state.isPlaying) {
//     const totalGens = state.simulationData.length;
//     state.currentGen = state.isReversing
//       ? (state.currentGen - 1 + totalGens) % totalGens
//       : (state.currentGen + 1) % totalGens;
//   }

//   updatePoints();

//   state.renderer.render(state.scene, state.camera);
// }
