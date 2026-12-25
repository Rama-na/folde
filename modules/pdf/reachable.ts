import { PDFArray, PDFDict, PDFDocument, PDFObject, PDFRef, PDFStream } from "@cantoo/pdf-lib";

/**
 * Drop every object nothing points at any more.
 *
 * Editors append rather than rewrite, so a document that has been revised still
 * carries the versions it no longer shows. That is dead weight, and sometimes it is
 * the very paragraph somebody took out before sending the file.
 */
export function dropUnreachable(doc: PDFDocument): number {
  const { context } = doc;
  const reached = new Set<PDFRef>();
  const stack: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info];
  for (let value = stack.pop(); value || stack.length > 0; value = stack.pop()) {
    if (value instanceof PDFRef) {
      if (reached.has(value)) continue;
      reached.add(value);
      stack.push(context.lookup(value));
    } else if (value instanceof PDFDict) {
      for (const [, entry] of value.entries()) stack.push(entry);
    } else if (value instanceof PDFArray) {
      for (let i = 0; i < value.size(); i++) stack.push(value.get(i));
    } else if (value instanceof PDFStream) {
      stack.push(value.dict);
    }
  }
  let dropped = 0;
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (reached.has(ref)) continue;
    context.delete(ref);
    dropped += 1;
  }
  return dropped;
}
