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
    // A crop may be larger than the picture, and then there is white round it.
    const side = (start: number, length: number, of: number) => {
      const from = Math.min(of - 1, Math.round(start * of));
      const to = Math.max(from + 1, Math.round((start + length) * of));
      return { from, to, before: Math.max(0, -from), after: Math.max(0, to - of) };
    };
    const x = side(crop.x, crop.width, info.width);
    const y = side(crop.y, crop.height, info.height);
    const roomy = await sharp(turned)
      .extend({ left: x.before, right: x.after, top: y.before, bottom: y.after, background: "#ffffff" })
      .toBuffer();
    const { data } = await sharp(roomy)
      .extract({ left: x.from + x.before, top: y.from + y.before, width: x.to - x.from, height: y.to - y.from })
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
