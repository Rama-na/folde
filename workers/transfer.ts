/**
 * The buffer behind some bytes, ready to hand across a thread.
 *
 * A view may cover only part of a larger buffer, and transferring the underlying one
 * in that case would hand over the wrong bytes.
 */
export function transferable(source: Uint8Array): ArrayBuffer {
  if (
    source.byteOffset === 0 &&
    source.byteLength === source.buffer.byteLength &&
    source.buffer instanceof ArrayBuffer
  ) {
    return source.buffer;
  }
  const copy = new ArrayBuffer(source.byteLength);
  new Uint8Array(copy).set(source);
  return copy;
}
