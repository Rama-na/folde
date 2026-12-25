import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";

/**
 * Digital signatures, which cover the exact bytes of a file.
 *
 * Any change ends one, however small. Leaving the dead signature in place makes a
 * reader announce that the document has been tampered with, which is not what
 * happened. So the picture of the signature stays on the page and the claim goes.
 */

const N = (key: string): PDFName => PDFName.of(key);

function signatureFields(doc: PDFDocument): { ref: PDFRef; node: PDFDict; parent: PDFArray }[] {
  const form = doc.catalog.lookup(N("AcroForm"));
  const fields = form instanceof PDFDict ? form.lookup(N("Fields")) : undefined;
  if (!(fields instanceof PDFArray)) return [];
  const found: { ref: PDFRef; node: PDFDict; parent: PDFArray }[] = [];
  const seen = new Set<PDFRef>();
  const stack: PDFArray[] = [fields];
  for (let list = stack.pop(); list; list = stack.pop()) {
    for (let i = 0; i < list.size(); i++) {
      const ref = list.get(i);
      if (!(ref instanceof PDFRef) || seen.has(ref)) continue;
      seen.add(ref);
      const node = doc.context.lookup(ref);
      if (!(node instanceof PDFDict)) continue;
      if (node.lookup(N("FT")) === N("Sig") && node.lookup(N("V")) instanceof PDFDict) {
        found.push({ ref, node, parent: list });
        continue;
      }
      const kids = node.lookup(N("Kids"));
      if (kids instanceof PDFArray) stack.push(kids);
    }
  }
  return found;
}

export function isSigned(doc: PDFDocument): boolean {
  return signatureFields(doc).length > 0;
}

/** Turn every live signature into a plain mark. Returns how many there were. */
export function retireSignatures(doc: PDFDocument): number {
  const signed = signatureFields(doc);
  for (const { ref, node, parent } of signed) {
    for (let i = parent.size() - 1; i >= 0; i--) if (parent.get(i) === ref) parent.remove(i);
    const kids = node.lookup(N("Kids"));
    const marks = [node];
    if (kids instanceof PDFArray) {
      for (let i = 0; i < kids.size(); i++) {
        const kid = kids.lookup(i);
        if (kid instanceof PDFDict) marks.push(kid);
      }
    }
    for (const mark of marks) {
      if (mark.get(N("Subtype")) === N("Widget")) mark.set(N("Subtype"), N("Stamp"));
      for (const key of ["V", "FT", "T", "Parent", "Kids", "Lock", "SV", "Ff", "MK", "AA", "A"]) mark.delete(N(key));
    }
  }
  if (signed.length > 0) {
    doc.catalog.delete(N("Perms"));
    const form = doc.catalog.lookup(N("AcroForm"));
    if (form instanceof PDFDict) form.delete(N("SigFlags"));
  }
  return signed.length;
}
