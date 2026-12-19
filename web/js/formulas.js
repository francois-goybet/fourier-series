/**
 * LaTeX builders for the Fourier series of a drawing.
 * Each function returns a LaTeX string, rendered with KaTeX by the caller.
 */

/** A single coefficient with its modulus, e.g. c_1 = 0.046 - 0.387 i, |c_1| = 0.389. */
export function coefficientLatex(c) {
  const sign = c.im >= 0 ? "+" : "-";
  const value = `${c.re.toFixed(3)} ${sign} ${Math.abs(c.im).toFixed(3)}\\,i`;
  return String.raw`c_{${c.n}} = ${value}, \quad |c_{${c.n}}| = ${c.amp.toFixed(3)}`;
}

/** General formulas shown at the top of the gallery. */
export const THEORY = [
  String.raw`z(t) = x(t) + i\,y(t), \qquad t \in [0, 1), \qquad z(t+1) = z(t)`,
  String.raw`c_n = \int_0^1 z(t)\,e^{-2i\pi n t}\,dt, \qquad n \in \mathbb{Z}`,
  String.raw`z(t) = \sum_{n=-\infty}^{+\infty} c_n\,e^{2i\pi n t}`,
  String.raw`z_N(t) = \sum_{n=-N}^{N} c_n\,e^{2i\pi n t}`,
];
