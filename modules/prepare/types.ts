/** Which part of a picture to keep, as fractions of the upright picture. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a person chose to do to a picture before it is measured. */
export interface Edit {
  crop?: Crop;
  /** Quarter turns clockwise, applied before the crop. */
  turn?: 0 | 90 | 180 | 270;
  /**
   * Nobody drew a crop, and none of this may be lost: writing on paper. If the form wants
   * another shape, white goes round it where a photo would be trimmed.
   */
  whole?: boolean;
  /** Whiten the paper behind a signature. Never for a face. */
  clean?: boolean;
}

/** One line of a receipt. Read back from the finished file, never from the plan. */
export interface Check {
  id: "size" | "minimum" | "format" | "pixels";
  label: string;
  /** What was asked for. */
  asked: string;
  /** What the finished file has. */
  got: string;
  ok: boolean;
}
