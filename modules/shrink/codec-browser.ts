import type { ImageCodec, ImageSize, RawPixels, TranscodeRequest } from "./types";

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
};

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
