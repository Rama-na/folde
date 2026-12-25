import type {
  ImageCodec,
  ImageSize,
  PreparedPicture,
  PrepareRequest,
  RawPixels,
  TranscodeRequest,
} from "./types";

/**
 * The browser image codec, built on OffscreenCanvas so it runs inside a Web Worker
 * and never touches the main thread.
 *
 * Deliberately no WASM. A mozjpeg or libwebp build would encode slightly smaller,
 * but it costs a multi-megabyte download — and asking someone on patchy mobile data
 * to fetch 18 MB of WebAssembly so they can shrink a file to 200 KB is a bad trade.
 * The browser's own JPEG encoder is built in, already optimised, and free.
 */
export const browserCodec: ImageCodec = {
  async probeSize(source: Uint8Array, sourceType: string): Promise<ImageSize> {
    const bitmap = await createImageBitmap(
      new Blob([toArrayBuffer(source)], { type: sourceType }),
    );
    try {
      return { width: bitmap.width, height: bitmap.height };
    } finally {
      bitmap.close();
    }
  },

  async transcodeJpeg(
    source: Uint8Array,
    { width, height, quality, sourceType }: TranscodeRequest,
  ): Promise<Uint8Array> {
    const blob = new Blob([toArrayBuffer(source)], { type: sourceType });
    // Decoding straight to the target size lets the browser skip most of the
    // full-resolution work, and avoids ever holding a full-size pixel buffer.
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
    });
    return encode(bitmap, width, height, quality);
  },

  async encodePixels(pixels: RawPixels, { width, height, quality }): Promise<Uint8Array> {
    const rgba = new Uint8ClampedArray(pixels.width * pixels.height * 4);
    const { data, channels } = pixels;
    for (let from = 0, to = 0; to < rgba.length; from += channels, to += 4) {
      rgba[to] = data[from];
      rgba[to + 1] = channels === 3 ? data[from + 1] : data[from];
      rgba[to + 2] = channels === 3 ? data[from + 2] : data[from];
      rgba[to + 3] = 255;
    }
    const bitmap = await createImageBitmap(new ImageData(rgba, pixels.width, pixels.height), {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
    });
    return encode(bitmap, width, height, quality);
  },

  async prepare(source: Uint8Array, request: PrepareRequest): Promise<PreparedPicture> {
    const { turn, crop, width, height, retouch } = request;
    const blob = new Blob([toArrayBuffer(source)], { type: request.sourceType });
    const whole = await createImageBitmap(blob);
    try {
      const sideways = turn === 90 || turn === 270;
      const turned = { width: sideways ? whole.height : whole.width, height: sideways ? whole.width : whole.height };
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d", { willReadFrequently: Boolean(retouch) });
      if (!ctx) throw new Error("2D canvas unavailable in this worker");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);

      // Straight from a twelve-megapixel photo to 200 pixels in one step skips most of
      // the picture and comes out jagged, so it is halved until the last step is small.
      const region = await cutOut(whole, turn, turned, crop, Math.max(width, height));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(region, 0, 0, width, height);
      region.close();
      if (retouch) {
        const pixels = ctx.getImageData(0, 0, width, height);
        retouch(pixels.data, width, height);
        ctx.putImageData(pixels, 0, 0);
      }
      return {
        async encode(quality) {
          const encoded = await canvas.convertToBlob({ type: "image/jpeg", quality });
          return new Uint8Array(await encoded.arrayBuffer());
        },
        close() {
          canvas.width = 1;
          canvas.height = 1;
        },
      };
    } finally {
      whole.close();
    }
  },
};

/** The chosen part of a picture, turned the right way, no more than twice the size needed. */
async function cutOut(
  whole: ImageBitmap,
  turn: PrepareRequest["turn"],
  turned: ImageSize,
  crop: PrepareRequest["crop"],
  longEdge: number,
): Promise<ImageBitmap> {
  let width = Math.max(1, Math.round(crop.width * turned.width));
  let height = Math.max(1, Math.round(crop.height * turned.height));
  const first = Math.min(1, 4_096 / Math.max(width, height));
  let canvas = new OffscreenCanvas(Math.round(width * first), Math.round(height * first));
  let ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable in this worker");
  ctx.imageSmoothingQuality = "high";
  ctx.scale(first, first);
  ctx.translate(-crop.x * turned.width, -crop.y * turned.height);
  ctx.translate(turned.width / 2, turned.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(whole, -whole.width / 2, -whole.height / 2);

  width = canvas.width;
  height = canvas.height;
  while (Math.max(width, height) > longEdge * 2) {
    width = Math.max(1, Math.round(width / 2));
    height = Math.max(1, Math.round(height / 2));
    const half = new OffscreenCanvas(width, height);
    ctx = half.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable in this worker");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, width, height);
    canvas.width = 1;
    canvas = half;
  }
  return canvas.transferToImageBitmap();
}

async function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  quality: number,
): Promise<Uint8Array> {
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable in this worker");

    // JPEG has no alpha. Compositing onto white first means a transparent region
    // becomes white rather than the black it would otherwise default to.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    const encoded = await canvas.convertToBlob({ type: "image/jpeg", quality });
    return new Uint8Array(await encoded.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}
