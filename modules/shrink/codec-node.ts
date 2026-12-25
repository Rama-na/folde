import "server-only";
import sharp from "sharp";
import type {
  ImageCodec,
  ImageSize,
  PreparedPicture,
  PrepareRequest,
  RawPixels,
  TranscodeRequest,
} from "./types";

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

  async prepare(source: Uint8Array, request: PrepareRequest): Promise<PreparedPicture> {
    const { turn, crop, width, height, retouch } = request;
    const upright = await sharp(source).autoOrient().flatten({ background: "#ffffff" }).toBuffer();
    const { data: turned, info } = await sharp(upright).rotate(turn).toBuffer({ resolveWithObject: true });
    const left = Math.min(info.width - 1, Math.round(crop.x * info.width));
    const top = Math.min(info.height - 1, Math.round(crop.y * info.height));
    const { data } = await sharp(turned)
      .extract({
        left,
        top,
        width: Math.min(info.width - left, Math.max(1, Math.round(crop.width * info.width))),
        height: Math.min(info.height - top, Math.max(1, Math.round(crop.height * info.height))),
      })
      .resize(width, height, { fit: "fill" })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    retouch?.(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width, height);
    return {
      async encode(quality) {
        const out = await sharp(data, { raw: { width, height, channels: 4 } })
          .removeAlpha()
          .jpeg({ quality: Math.max(1, Math.round(quality * 100)) })
          .toBuffer();
        return new Uint8Array(out);
      },
      close() {},
    };
  },
};
