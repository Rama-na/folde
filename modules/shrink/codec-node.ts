import "server-only";
import sharp from "sharp";
import type { ImageCodec, ImageSize, RawPixels, TranscodeRequest } from "./types";

/**
 * The Node-side image codec, used by the test runner and by any future server path.
 *
 * The browser uses `codec-browser` instead. Both sit behind the same interface so
 * the ladder, the effort curve and the target search, the parts that actually carry
 * bugs, are the same code in both environments.
 *
 * No mozjpeg. It encodes perhaps a tenth smaller and several times slower, and the
 * browser path has no equivalent, so enabling it here would make the test corpus
 * measure something users never get.
 */
export const nodeCodec: ImageCodec = {
  async probeSize(source: Uint8Array): Promise<ImageSize> {
    // Reads the header only; sharp does not decode pixels for metadata.
    const { autoOrient } = await sharp(source).metadata();
    if (!autoOrient.width || !autoOrient.height) {
      throw new Error("Image has no readable dimensions");
    }
    return { width: autoOrient.width, height: autoOrient.height };
  },

  async transcodeJpeg(
    source: Uint8Array,
    { width, height, quality }: TranscodeRequest,
  ): Promise<Uint8Array> {
    const out = await sharp(source)
      // The browser turns a photo upright as it decodes. So does this.
      .autoOrient()
      .resize(width, height, { fit: "fill" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: Math.round(quality * 100) })
      .toBuffer();
    return new Uint8Array(out);
  },

  async encodePixels(pixels: RawPixels, { width, height, quality }): Promise<Uint8Array> {
    const out = await sharp(pixels.data, {
      raw: { width: pixels.width, height: pixels.height, channels: pixels.channels },
    })
      .resize(width, height, { fit: "fill" })
      .toColourspace("srgb")
      .jpeg({ quality: Math.round(quality * 100) })
      .toBuffer();
    return new Uint8Array(out);
  },
};
