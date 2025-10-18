const originalDateNow = Date.now;
const originalRandom = Math.random;

let seed = 42;
function seededRandom() {
  // Simple LCG for deterministic randomness in tests
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
}

Date.now = () => 1_700_000_000_000;
globalThis.Math.random = seededRandom as Math["random"];

afterAll(() => {
  Date.now = originalDateNow;
  globalThis.Math.random = originalRandom;
});
