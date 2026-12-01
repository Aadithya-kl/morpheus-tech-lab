// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's rules (#212): which neighbour counts, 0 to 8, bring a dead cell to life
// (birth) and which keep a live one alive (survival), written the usual way for 2D Life,
// B3/S23. No DOM, so the tests run it in Node.

/** A cell's neighbours on a flat board: the eight around it. */
export const NEIGHBOURS = 8;

/** Conway's Life. */
export const CONWAY = Object.freeze({ birth: Object.freeze([3]), survival: Object.freeze([2, 3]) });

export class RuleError extends Error {}

/**
 * Checks a rule and gives it back with its counts sorted and unique.
 * @param {{birth: number[], survival: number[]}} rules
 * @throws {RuleError} for a count outside 0 to 8, or B0
 */
export function validateRules(rules) {
  const tidy = (counts, name) => {
    if (!Array.isArray(counts)) throw new RuleError(`The ${name} counts must be a list.`);
    for (const n of counts) {
      if (!Number.isInteger(n) || n < 0 || n > NEIGHBOURS) {
        throw new RuleError(`The ${name} counts go from 0 to ${NEIGHBOURS}, the neighbours a cell has; ${n} isn't one.`);
      }
    }
    return [...new Set(counts)].sort((a, b) => a - b);
  };
  const birth = tidy(rules?.birth, 'birth');
  const survival = tidy(rules?.survival, 'survival');
  // With B0 every empty stretch of the board would come alive at once, and flicker on and off
  if (birth.includes(0)) throw new RuleError('B0 is refused: a dead cell with no live neighbour would be born, so the whole empty board would come alive at once.');
  return { birth, survival };
}

/**
 * Reads a rule as B…/S…, such as B3/S23, B36/S23 or b3/s23; either part may be empty (B3/S).
 * Each count is one digit, as is usual for 2D rules.
 * @throws {RuleError} saying what's wrong
 */
export function parseRule(text) {
  const match = /^\s*B([0-9]*)\s*\/\s*S([0-9]*)\s*$/i.exec(String(text ?? ''));
  if (!match) throw new RuleError(`"${String(text ?? '').trim()}" isn't a rule: write it as B, the birth counts, a slash, then S and the survival counts, such as B3/S23.`);
  const counts = (digits) => [...digits].map(Number);
  const rules = validateRules({ birth: counts(match[1]), survival: counts(match[2]) });
  if (!rules.birth.length) throw new RuleError('Give at least one birth count, or no cell can ever be born.');
  return rules;
}

/** A rule as B…/S…, such as B3/S23. */
export function ruleText({ birth, survival }) {
  return `B${birth.join('')}/S${survival.join('')}`;
}

/** Whether `rules` is Conway's B3/S23. */
export function isConway({ birth, survival }) {
  return birth.length === 1 && birth[0] === 3 && survival.length === 2 && survival[0] === 2 && survival[1] === 3;
}
