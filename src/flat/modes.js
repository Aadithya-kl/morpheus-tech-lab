// SPDX-License-Identifier: Apache-2.0
//
// The modes drawn on the flat view (src/flat/, #210), apart from the view itself so that modules
// Node imports can ask without loading the renderers.

export const FLAT_MODES = Object.freeze(['life2d']);

export function isFlatMode(mode) {
  return FLAT_MODES.includes(mode);
}
