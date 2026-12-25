/**
 * Turn the paper behind a signature white and leave the ink alone.
 *
 * A phone photo of a signature has a grey, unevenly lit background, which costs bytes
 * and gets signatures rejected as unclear. The light is measured in small squares
 * across the picture, so a shadow over one corner is removed and not mistaken for ink.
 * The ink keeps its own colour: nothing is traced or redrawn.
 *
 * Works on RGBA pixels, in place.
 */
export function whitenPaper(data: Uint8ClampedArray, width: number, height: number): void {
  const cell = Math.max(8, Math.round(Math.max(width, height) / 24));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);

  // The brightness of the paper in each square: high enough to skip any ink in it.
  const paper = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const counts = new Uint32Array(256);
      let total = 0;
      for (let y = row * cell; y < Math.min(height, (row + 1) * cell); y++) {
        for (let x = col * cell; x < Math.min(width, (col + 1) * cell); x++) {
          counts[luma(data, (y * width + x) * 4)] += 1;
          total += 1;
        }
      }
      let seen = 0;
      let level = 255;
      while (level > 0 && seen < total * 0.25) seen += counts[level--];
      paper[row * cols + col] = level + 1;
    }
  }
  const even = smooth(paper, cols, rows);

  for (let y = 0; y < height; y++) {
    const fy = clamp((y + 0.5) / cell - 0.5, 0, rows - 1);
    for (let x = 0; x < width; x++) {
      const fx = clamp((x + 0.5) / cell - 0.5, 0, cols - 1);
      const white = Math.max(40, sample(even, cols, rows, fx, fy));
      const at = (y * width + x) * 4;
      // 0 is as dark as ink gets, 1 is paper. Paper and its grain go to white, and the
      // step between the two is kept soft so the edges of a stroke stay smooth.
      const light = luma(data, at) / white;
      const keep = clamp((0.88 - light) / 0.28, 0, 1);
      for (let c = 0; c < 3; c++) {
        const lit = Math.min(255, (data[at + c] / white) * 255);
        data[at + c] = 255 - (255 - lit) * keep;
      }
    }
  }
}

const luma = (d: Uint8ClampedArray, at: number): number =>
  (d[at] * 77 + d[at + 1] * 150 + d[at + 2] * 29) >> 8;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Fill in squares that were all ink from their neighbours, then even out the steps. */
function smooth(grid: Float32Array, cols: number, rows: number): Float32Array {
  const pass = (from: Float32Array, pick: (near: number[]) => number): Float32Array => {
    const to = new Float32Array(from.length);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const near: number[] = [];
        for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
          for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++) near.push(from[r * cols + c]);
        }
        to[row * cols + col] = pick(near);
      }
    }
    return to;
  };
  const filled = pass(grid, (near) => near.sort((a, b) => b - a)[Math.floor(near.length / 4)]);
  return pass(filled, (near) => near.reduce((a, b) => a + b, 0) / near.length);
}

function sample(grid: Float32Array, cols: number, rows: number, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(cols - 1, x0 + 1), y1 = Math.min(rows - 1, y0 + 1);
  const tx = x - x0, ty = y - y0;
  const top = grid[y0 * cols + x0] * (1 - tx) + grid[y0 * cols + x1] * tx;
  const bottom = grid[y1 * cols + x0] * (1 - tx) + grid[y1 * cols + x1] * tx;
  return top * (1 - ty) + bottom * ty;
}
