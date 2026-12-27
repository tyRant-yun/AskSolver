// Range recipes are replayed bit-for-bit on both Node and embedded Chromium.
// Math.exp/log may differ by one or more last bits across engines. Keep the
// range-model operations in binary64, with a fixed evaluation order. This is
// confined to heuristic curves: no solver, stored weight or hash is rounded.

// Split ln(2) so k * high is exact for the reduced exponents here.
const high = 0.6931471803691238;
const low = 1.9082149292705877e-10;
const reciprocalFactorial = [1];
let factorial = 1;
for (let i = 1; i <= 15; i++) {
  factorial *= i;
  reciprocalFactorial.push(1 / factorial);
}

/** Only the negative arguments used by hand priors and clipped sigmoids. */
export function curveExp(x: number) {
  if (!(x >= -64 && x <= 0)) throw Error("range-model-curve");
  const k = Math.round(x / Math.LN2),
    r = x - k * high - k * low;
  // |r| <= ln(2)/2. Taylor remainder after order 15 is below 4e-21.
  let p = reciprocalFactorial[15];
  for (let i = 14; i >= 1; i--) p = reciprocalFactorial[i] + p * r;
  return (1 + r * p) * 2 ** k;
}

/** Positive rank ratios and finite odds in the custom curve editor. */
export function curveLog(x: number) {
  if (!(x > 0 && Number.isFinite(x))) throw Error("range-model-curve");
  let k = 0;
  while (x > Math.SQRT2) {
    x *= 0.5;
    k++;
  }
  while (x < Math.SQRT1_2) {
    x *= 2;
    k--;
  }
  // log(x) = 2 atanh(w) with |w| < 0.172, so the omitted odd terms
  // from w^27 contribute less than 2e-22. Write 2w as y - y*w near 1.
  const y = x - 1,
    w = y / (x + 1),
    z = w * w;
  let p = 1 / 25;
  for (let i = 23; i >= 3; i -= 2) p = 1 / i + z * p;
  const reduced = y + (2 * w * z * p - y * w);
  return k * high + (reduced + k * low);
}
