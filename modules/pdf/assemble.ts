import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObject,
  PDFPage,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  PDFString,
  degrees,
} from "@cantoo/pdf-lib";
import { retireSignatures } from "./signature";

/**
 * The one way pages move.
 *
 * Merging, reordering, taking pages out and dividing for email are all the same
 * operation: a list of pages, each from some document, in the order they should
 * appear. They used to share pdf-lib's `copyPages`, which copies what is drawn and
 * nothing else, so a filled-in form came back with its answers gone.
 *
 * Two routes. When every page of one document is still there, that document is edited
 * where it stands and nothing is lost, down to the accessibility tags. When pages have
 * been left out, the kept ones are copied with their form fields, bookmarks and links,
 * and nothing that belonged to a page left behind comes along. The second half matters
 * as much as the first: a page is often removed because of what is on it.
 */

export interface Take {
  doc: PDFDocument;
  /** 0-based page index in `doc`. */
  page: number;
  /** Quarter turns to add to whatever the page already had. */
  rotate?: number;
}

export interface Assembled {
  bytes: Uint8Array;
  /** What happened to the things that are not drawn on the page, in plain words. */
  notes: string[];
}

const N = (key: string): PDFName => PDFName.of(key);
type Text = PDFString | PDFHexString;
const isText = (o: unknown): o is Text => o instanceof PDFString || o instanceof PDFHexString;

export async function assemble(takes: readonly Take[]): Promise<Assembled> {
  const [first] = takes;
  const whole =
    takes.every((t) => t.doc === first.doc) &&
    takes.length === first.doc.getPageCount() &&
    new Set(takes.map((t) => t.page)).size === takes.length;
  return whole ? rearrange(first.doc, takes) : copy(takes);
}

/** Every page is still here, so change the order and leave everything else alone. */
async function rearrange(doc: PDFDocument, takes: readonly Take[]): Promise<Assembled> {
  const { context, catalog } = doc;
  const notes = new Set<string>();
  if (retireSignatures(doc) > 0) notes.add(SIGNATURE_NOTE);
  if (hasFields(doc)) notes.add(FIELDS_NOTE);
  dropXfa(doc);

  const pages = doc.getPages();
  const moved = takes.some((t, i) => t.page !== i);
  const kids = PDFArray.withContext(context);
  const tree = context.obj({ Type: "Pages", Count: takes.length });
  const treeRef = context.register(tree);
  for (const take of takes) {
    const page = pages[take.page];
    makeStandalone(page.node);
    turn(page, take.rotate);
    page.node.set(N("Parent"), treeRef);
    kids.push(page.ref);
  }
  tree.set(N("Kids"), kids);
  catalog.set(N("Pages"), treeRef);
  // Labels are written against positions, so they are wrong once anything moves.
  if (moved) catalog.delete(N("PageLabels"));

  return { bytes: await doc.save({ useObjectStreams: true }), notes: [...notes] };
}

const SIGNATURE_NOTE =
  "This was digitally signed. Changing a signed document ends the signature, so only its mark is kept.";
const FIELDS_NOTE = "Form fields and what was typed in them are kept, and can still be edited.";

async function copy(takes: readonly Take[]): Promise<Assembled> {
  try {
    return await copyWithFields(takes, false);
  } catch {
    // A form too broken to carry across is still worth keeping as it looks.
    return copyWithFields(takes, true);
  }
}

async function copyWithFields(takes: readonly Take[], flatten: boolean): Promise<Assembled> {
  const out = await PDFDocument.create({ updateMetadata: false });
  const notes = new Set<string>();

  // A page asked for twice needs its own copy of everything on it, so each repeat
  // goes into a pass of its own.
  const passes: { doc: PDFDocument; at: Map<number, number> }[] = [];
  for (const [position, take] of takes.entries()) {
    let pass = passes.find((p) => p.doc === take.doc && !p.at.has(take.page));
    if (!pass) passes.push((pass = { doc: take.doc, at: new Map() }));
    pass.at.set(take.page, position);
  }

  const pages: PDFPage[] = new Array(takes.length);
  const target = new Target(out);
  for (const doc of new Set(takes.map((t) => t.doc))) {
    if (retireSignatures(doc) > 0) notes.add(SIGNATURE_NOTE);
    if (flatten && hasFields(doc)) {
      try {
        doc.getForm().flatten();
        notes.add("The answers in this form are kept as they look, but can no longer be edited.");
      } catch {
        notes.add("This form's fields could not be read, so they were left out.");
        doc.catalog.delete(N("AcroForm"));
      }
    }
  }
  for (const pass of passes) {
    const copier = new Copier(pass.doc, out, new Set(pass.at.keys()));
    for (const [index, position] of pass.at) {
      const page = copier.page(index);
      turn(page, takes[position].rotate);
      pages[position] = page;
    }
    target.absorb(copier, notes);
  }
  for (const page of pages) out.addPage(page);
  target.finish(notes);

  return { bytes: await out.save({ useObjectStreams: true }), notes: [...notes] };
}

function turn(page: PDFPage, by = 0): void {
  if (by % 360 === 0) return;
  // Added to whatever the page already had. A scan that arrived sideways is already
  // at 90, and setting rather than adding would silently undo that.
  page.setRotation(degrees((((page.getRotation().angle + by) % 360) + 360) % 360));
}

/** Write down what the page was inheriting, so it no longer depends on its parent. */
function makeStandalone(leaf: PDFPageLeaf): void {
  for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"]) {
    if (leaf.has(N(key))) continue;
    const inherited = leaf.getInheritableAttribute(N(key));
    if (inherited) leaf.set(N(key), inherited);
  }
}

function acroForm(doc: PDFDocument): PDFDict | undefined {
  const form = doc.catalog.lookup(N("AcroForm"));
  return form instanceof PDFDict ? form : undefined;
}

function hasFields(doc: PDFDocument): boolean {
  const fields = acroForm(doc)?.lookup(N("Fields"));
  return fields instanceof PDFArray && fields.size() > 0;
}

/** The XFA copy of a form describes pages in their old order and overrides the real one. */
function dropXfa(doc: PDFDocument): void {
  acroForm(doc)?.delete(N("XFA"));
}

/** Keys that point back up into structure the output does not have. */
const LEFT_BEHIND = new Set(["StructParent", "StructParents", "B", "PieceInfo"]);
const FILTERED_LISTS = new Set(["Kids", "Annots", "CO", "Fields"]);

/**
 * Copies objects from one document to another, stopping at the pages.
 *
 * Every reference to a kept page becomes a reference to its copy, and every reference
 * to a page left behind, or to a form field that lived only there, becomes nothing.
 * That is what stops a link or a shared field from dragging a removed page along.
 *
 * Works from a list rather than by recursion, because an outline or a field tree can
 * be deeper than a phone's stack.
 */
class Copier {
  readonly fieldRoots: PDFRef[] = [];
  readonly complete: boolean;
  private readonly refs = new Map<PDFRef, PDFRef>();
  private readonly blocked = new Set<PDFRef>();
  private readonly queue: [PDFRef, PDFRef][] = [];
  private readonly named: Map<string, PDFArray>;
  private readonly sourcePages: PDFPage[];

  constructor(
    readonly source: PDFDocument,
    private readonly out: PDFDocument,
    private readonly kept: ReadonlySet<number>,
  ) {
    this.sourcePages = source.getPages();
    this.complete = kept.size === this.sourcePages.length;
    this.named = namedDestinations(source);
    const widgets = new Set<PDFRef>();
    for (const [index, page] of this.sourcePages.entries()) {
      if (!kept.has(index)) {
        this.blocked.add(page.ref);
        continue;
      }
      this.refs.set(page.ref, out.context.nextRef());
      for (const ref of annotationRefs(page.node)) widgets.add(ref);
    }
    this.sortFields(widgets);
  }

  page(index: number): PDFPage {
    const { node, ref } = this.sourcePages[index];
    makeStandalone(node);
    const leaf = PDFPageLeaf.fromMapWithContext(new Map(), this.out.context);
    for (const [key, value] of node.entries()) {
      const name = key.decodeText();
      if (name === "Parent" || name === "Metadata" || LEFT_BEHIND.has(name)) continue;
      const copied = name === "Annots" ? this.annotations(node) : this.value(value, name);
      if (copied) leaf.set(key, copied);
    }
    const target = this.refs.get(ref) as PDFRef;
    this.out.context.assign(target, leaf);
    this.drain();
    return PDFPage.of(leaf, target, this.out);
  }

  /** Copy any object, following what it refers to. */
  object(value: PDFObject, key = ""): PDFObject | undefined {
    const copied = this.value(value, key);
    this.drain();
    return copied;
  }

  /** Where an outline item or link points, as a page of the output. */
  destination(holder: PDFDict): PDFArray | undefined | "gone" {
    const array = this.sourceDestination(holder);
    if (!array) return undefined;
    const page = this.pageOf(array);
    if (!page || this.blocked.has(page)) return "gone";
    const copied = PDFArray.withContext(this.out.context);
    copied.push(this.refs.get(page) as PDFRef);
    for (let i = 1; i < array.size(); i++) {
      const value = this.value(array.get(i), "");
      if (value) copied.push(value);
    }
    return copied;
  }

  private sourceDestination(holder: PDFDict): PDFArray | undefined {
    let value: PDFObject | undefined = holder.lookup(N("Dest"));
    if (!value) {
      const action = holder.lookup(N("A"));
      if (action instanceof PDFDict && action.get(N("S")) === N("GoTo")) value = action.lookup(N("D"));
    }
    return this.explicit(value);
  }

  private explicit(value: PDFObject | undefined): PDFArray | undefined {
    if (value instanceof PDFArray) return value;
    if (value instanceof PDFName || isText(value)) return this.named.get(value.decodeText());
    return undefined;
  }

  private pageOf(destination: PDFArray): PDFRef | undefined {
    const target = destination.size() > 0 ? destination.get(0) : undefined;
    // Some writers put a page number where the format asks for a reference.
    if (target instanceof PDFNumber) return this.sourcePages[target.asNumber()]?.ref;
    return target instanceof PDFRef ? target : undefined;
  }

  private annotations(page: PDFPageLeaf): PDFObject | undefined {
    const list = page.lookup(N("Annots"));
    if (!(list instanceof PDFArray)) return undefined;
    const copied = PDFArray.withContext(this.out.context);
    for (let i = 0; i < list.size(); i++) {
      const entry = list.get(i);
      const annotation = this.source.context.lookup(entry);
      if (!(annotation instanceof PDFDict)) continue;
      if (annotation.get(N("Subtype")) === N("Link")) {
        const array = this.sourceDestination(annotation);
        const target = array && this.pageOf(array);
        // A link to a page that is no longer here has nowhere to go.
        if (target && this.blocked.has(target)) continue;
      }
      const value = this.value(entry, "");
      if (value) copied.push(value);
    }
    return copied.size() > 0 ? copied : undefined;
  }

  private value(value: PDFObject, key: string): PDFObject | undefined {
    if (value instanceof PDFRef) {
      if (this.blocked.has(value)) return undefined;
      const known = this.refs.get(value);
      if (known) return known;
      if (!this.source.context.lookup(value)) return undefined;
      const next = this.out.context.nextRef();
      this.refs.set(value, next);
      this.queue.push([value, next]);
      return next;
    }
    if (value instanceof PDFRawStream) {
      // The bytes are shared, not copied: a scan is megabytes and never changes here.
      return PDFRawStream.of(this.dict(value.dict), value.getContents());
    }
    if (value instanceof PDFDict) return this.dict(value);
    if (value instanceof PDFArray) {
      const copied = PDFArray.withContext(this.out.context);
      for (let i = 0; i < value.size(); i++) {
        const entry = this.value(value.get(i), "");
        if (entry) copied.push(entry);
        else if (!FILTERED_LISTS.has(key)) copied.push(PDFNull);
      }
      return copied;
    }
    return value.clone(this.out.context);
  }

  private dict(source: PDFDict): PDFDict {
    const copied = this.out.context.obj({});
    const goTo = source.get(N("S")) === N("GoTo");
    for (const [key, value] of source.entries()) {
      const name = key.decodeText();
      if (LEFT_BEHIND.has(name)) continue;
      if (name === "Dest" || (goTo && name === "D")) {
        // Named destinations are written out in full, so the list of names, which
        // covers every page in the original, never has to come along.
        const array = this.explicit(this.source.context.lookup(value));
        const target = array && this.pageOf(array);
        if (!array || !target || this.blocked.has(target)) continue;
        copied.set(key, this.value(array, "") as PDFObject);
        continue;
      }
      const next = this.value(value, name);
      if (next) copied.set(key, next);
    }
    return copied;
  }

  private drain(): void {
    for (let next = this.queue.pop(); next; next = this.queue.pop()) {
      const [from, to] = next;
      const value = this.source.context.lookup(from);
      const copied = value && this.value(value, "");
      this.out.context.assign(to, copied ?? PDFNull);
    }
  }

  /** Decide which form fields come along: the ones with something on a kept page. */
  private sortFields(widgets: ReadonlySet<PDFRef>): void {
    const { context } = this.source;
    const seen = new Set<PDFRef>();
    const keep = (ref: PDFRef, depth: number): boolean => {
      if (seen.has(ref) || depth > 64) return false;
      seen.add(ref);
      const node = context.lookup(ref);
      if (!(node instanceof PDFDict)) return false;
      const kids = node.lookup(N("Kids"));
      let wanted = widgets.has(ref) || this.complete;
      if (kids instanceof PDFArray) {
        wanted = this.complete;
        for (let i = 0; i < kids.size(); i++) {
          const kid = kids.get(i);
          if (kid instanceof PDFRef && keep(kid, depth + 1)) wanted = true;
        }
      }
      if (!wanted) this.blocked.add(ref);
      return wanted;
    };

    const fields = acroForm(this.source)?.lookup(N("Fields"));
    if (fields instanceof PDFArray) {
      for (let i = 0; i < fields.size(); i++) {
        const ref = fields.get(i);
        if (ref instanceof PDFRef && keep(ref, 0)) this.fieldRoots.push(ref);
      }
    }
    // Fields drawn on a page that the form forgot to list.
    for (const ref of widgets) {
      const node = context.lookup(ref);
      if (seen.has(ref) || !(node instanceof PDFDict)) continue;
      if (node.get(N("Subtype")) !== N("Widget") || !node.has(N("T")) || node.has(N("Parent"))) continue;
      if (node.has(N("FT")) && keep(ref, 0)) this.fieldRoots.push(ref);
    }
  }
}

/** Gathers what belongs to the document rather than to any one page. */
class Target {
  private readonly fields: PDFArray;
  private readonly order: PDFArray;
  private readonly fonts = new Map<string, { key: string; value: PDFObject }>();
  private readonly names = new Set<string>();
  private readonly outline: Bookmark[] = [];
  private readonly trees = new Map<string, Map<string, PDFObject>>();
  private readonly layers: PDFDict[] = [];
  private needAppearances = false;
  private renamed = 0;

  constructor(private readonly out: PDFDocument) {
    this.fields = PDFArray.withContext(out.context);
    this.order = PDFArray.withContext(out.context);
  }

  absorb(copier: Copier, notes: Set<string>): void {
    this.absorbForm(copier);
    this.outline.push(...readOutline(copier));
    this.absorbNames(copier, notes);

    const layers = copier.source.catalog.lookup(N("OCProperties"));
    if (layers instanceof PDFDict) {
      const copied = copier.object(layers);
      if (copied instanceof PDFDict) this.layers.push(copied);
    }
    for (const key of ["Lang", "ViewerPreferences"]) {
      const value = copier.source.catalog.get(N(key));
      if (!value || this.out.catalog.has(N(key))) continue;
      const copied = copier.object(value);
      if (copied) this.out.catalog.set(N(key), copied);
    }
  }

  finish(notes: Set<string>): void {
    const { catalog, context } = this.out;
    if (this.fields.size() > 0) {
      const fonts = context.obj({});
      for (const { key, value } of this.fonts.values()) fonts.set(N(key), value);
      const form = context.obj({});
      form.set(N("Fields"), this.fields);
      form.set(N("DR"), context.obj({ Font: fonts }));
      form.set(N("DA"), PDFString.of("/Helv 0 Tf 0 g"));
      if (this.order.size() > 0) form.set(N("CO"), this.order);
      if (this.needAppearances) form.set(N("NeedAppearances"), PDFBool.True);
      catalog.set(N("AcroForm"), context.register(form));
      notes.add(FIELDS_NOTE);
      if (this.renamed > 0) {
        notes.add(
          this.renamed === 1
            ? "One form field shared a name with another, so it was renamed to keep both answers."
            : `${this.renamed} form fields shared a name with another, so they were renamed to keep every answer.`,
        );
      }
    }
    writeOutline(this.out, this.outline);
    this.writeNames();
    this.writeLayers();
  }

  private absorbForm(copier: Copier): void {
    const form = acroForm(copier.source);
    if (copier.fieldRoots.length === 0) return;
    if (form?.lookup(N("NeedAppearances")) === PDFBool.True) this.needAppearances = true;

    const fontNames = this.absorbFonts(copier, form);
    const inherited = form?.lookup(N("DA"));
    const align = form?.lookup(N("Q"));

    for (const root of copier.fieldRoots) {
      const ref = copier.object(root);
      if (!(ref instanceof PDFRef)) continue;
      const field = this.out.context.lookup(ref);
      if (!(field instanceof PDFDict)) continue;

      // What the field was inheriting from its own form is written onto it, because
      // it is about to live in a form that says something else.
      if (!field.has(N("DA")) && isText(inherited)) field.set(N("DA"), PDFString.of(inherited.decodeText()));
      if (!field.has(N("Q")) && align instanceof PDFNumber) field.set(N("Q"), align);
      if (fontNames.size > 0) this.renameFonts(ref, fontNames);

      const name = field.lookup(N("T"));
      const wanted = isText(name) ? name.decodeText() : "Field";
      let free = wanted;
      for (let n = 2; this.names.has(free); n++) free = `${wanted} (${n})`;
      this.names.add(free);
      if (free !== wanted || !isText(name)) {
        field.set(N("T"), PDFHexString.fromText(free));
        this.renamed += 1;
      }
      this.fields.push(ref);
    }

    const order = form?.lookup(N("CO"));
    if (order instanceof PDFArray) {
      const copied = copier.object(order, "CO");
      if (copied instanceof PDFArray) for (let i = 0; i < copied.size(); i++) this.order.push(copied.get(i));
    }
  }

  /** Two forms can call different fonts by one name. Returns the names that changed. */
  private absorbFonts(copier: Copier, form: PDFDict | undefined): Map<string, string> {
    const changed = new Map<string, string>();
    const resources = form?.lookup(N("DR"));
    const fonts = resources instanceof PDFDict ? resources.lookup(N("Font")) : undefined;
    if (!(fonts instanceof PDFDict)) return changed;
    for (const [key, value] of fonts.entries()) {
      const font = fonts.lookup(key);
      const wanted = key.decodeText();
      const base = font instanceof PDFDict ? String(font.lookup(N("BaseFont")) ?? "") : "";
      let name = wanted;
      for (let n = 2; ; n++) {
        const taken = this.fonts.get(name);
        if (!taken) {
          const copied = copier.object(value);
          if (copied) this.fonts.set(name, { key: name, value: copied });
          break;
        }
        const other = this.out.context.lookup(taken.value);
        if (other instanceof PDFDict && String(other.lookup(N("BaseFont")) ?? "") === base) break;
        name = `${wanted}_${n}`;
      }
      if (name !== wanted) changed.set(wanted, name);
    }
    return changed;
  }

  private renameFonts(root: PDFRef, names: ReadonlyMap<string, string>): void {
    const stack = [root];
    const seen = new Set<PDFRef>();
    for (let ref = stack.pop(); ref; ref = stack.pop()) {
      const node = this.out.context.lookup(ref);
      if (seen.has(ref) || !(node instanceof PDFDict)) continue;
      seen.add(ref);
      const look = node.lookup(N("DA"));
      if (isText(look)) {
        const text = look.decodeText().replace(/\/(\S+)(?=\s)/g, (all, font: string) => {
          const next = names.get(font);
          return next ? `/${next}` : all;
        });
        node.set(N("DA"), PDFString.of(text));
      }
      const kids = node.lookup(N("Kids"));
      if (!(kids instanceof PDFArray)) continue;
      for (let i = 0; i < kids.size(); i++) {
        const kid = kids.get(i);
        if (kid instanceof PDFRef) stack.push(kid);
      }
    }
  }

  /** Files attached to the document, and the scripts its form runs. */
  private absorbNames(copier: Copier, notes: Set<string>): void {
    const names = copier.source.catalog.lookup(N("Names"));
    if (!(names instanceof PDFDict)) return;
    for (const kind of ["EmbeddedFiles", "JavaScript"]) {
      const entries = readNameTree(names.lookup(N(kind)));
      if (entries.length === 0) continue;
      if (!copier.complete) {
        if (kind === "EmbeddedFiles") {
          notes.add("Files attached to the original stayed with the original.");
        }
        continue;
      }
      const into = this.trees.get(kind) ?? new Map<string, PDFObject>();
      this.trees.set(kind, into);
      for (const [name, value] of entries) {
        const copied = copier.object(value);
        if (!copied) continue;
        let free = name;
        for (let n = 2; into.has(free); n++) free = `${name} (${n})`;
        into.set(free, copied);
      }
    }
  }

  private writeNames(): void {
    if (this.trees.size === 0) return;
    const { context, catalog } = this.out;
    const names = context.obj({});
    for (const [kind, entries] of this.trees) {
      const list = PDFArray.withContext(context);
      for (const name of [...entries.keys()].sort()) {
        list.push(PDFHexString.fromText(name));
        list.push(entries.get(name) as PDFObject);
      }
      const tree = context.obj({});
      tree.set(N("Names"), list);
      names.set(N(kind), context.register(tree));
    }
    catalog.set(N("Names"), context.register(names));
  }

  private writeLayers(): void {
    if (this.layers.length === 0) return;
    const { context, catalog } = this.out;
    const [merged, ...rest] = this.layers;
    const gather = (into: PDFDict, from: PDFDict, key: string): void => {
      const more = from.lookup(N(key));
      if (!(more instanceof PDFArray)) return;
      let list = into.lookup(N(key));
      if (!(list instanceof PDFArray)) into.set(N(key), (list = PDFArray.withContext(context)));
      for (let i = 0; i < more.size(); i++) (list as PDFArray).push(more.get(i));
    };
    for (const other of rest) {
      gather(merged, other, "OCGs");
      const into = merged.lookup(N("D"));
      const from = other.lookup(N("D"));
      if (!(into instanceof PDFDict) || !(from instanceof PDFDict)) continue;
      for (const key of ["Order", "ON", "OFF", "RBGroups", "Locked"]) gather(into, from, key);
    }
    catalog.set(N("OCProperties"), context.register(merged));
  }
}

interface Bookmark {
  title: Text;
  dest?: PDFArray;
  action?: PDFObject;
  colour?: PDFObject;
  flags?: PDFObject;
  open: boolean;
  children: Bookmark[];
}

function readOutline(copier: Copier): Bookmark[] {
  const root = copier.source.catalog.lookup(N("Outlines"));
  if (!(root instanceof PDFDict)) return [];
  const seen = new Set<PDFDict>();
  const read = (parent: PDFDict, depth: number): Bookmark[] => {
    const found: Bookmark[] = [];
    if (depth > 64) return found;
    let item = parent.lookup(N("First"));
    while (item instanceof PDFDict && !seen.has(item)) {
      seen.add(item);
      const children = read(item, depth + 1);
      const title = item.lookup(N("Title"));
      const dest = copier.destination(item);
      const action = item.lookup(N("A"));
      const web = action instanceof PDFDict && action.get(N("S")) === N("URI");
      const count = item.lookup(N("Count"));
      // A chapter whose own page has gone is still the heading its sections sit under,
      // so it opens the first of them that is left.
      const lands = dest instanceof PDFArray ? dest : children.find((c) => c.dest)?.dest;
      if (isText(title) && (lands || web || children.length > 0 || (dest === undefined && copier.complete))) {
        found.push({
          title,
          dest: lands,
          action: web ? copier.object(action) : undefined,
          colour: item.lookup(N("C")),
          flags: item.lookup(N("F")),
          open: count instanceof PDFNumber && count.asNumber() > 0,
          children,
        });
      }
      item = item.lookup(N("Next"));
    }
    return found;
  };
  return read(root, 0);
}

function writeOutline(out: PDFDocument, items: readonly Bookmark[]): void {
  if (items.length === 0) return;
  const { context } = out;
  const write = (parent: PDFRef, into: PDFDict, list: readonly Bookmark[]): number => {
    const refs = list.map(() => context.nextRef());
    let visible = list.length;
    for (const [i, item] of list.entries()) {
      const node = context.obj({});
      node.set(N("Title"), item.title);
      node.set(N("Parent"), parent);
      if (i > 0) node.set(N("Prev"), refs[i - 1]);
      if (i < refs.length - 1) node.set(N("Next"), refs[i + 1]);
      if (item.action) node.set(N("A"), item.action);
      else if (item.dest) node.set(N("Dest"), item.dest);
      if (item.colour instanceof PDFArray) node.set(N("C"), item.colour.clone(context));
      if (item.flags instanceof PDFNumber) node.set(N("F"), item.flags);
      context.assign(refs[i], node);
      if (item.children.length > 0) {
        const below = write(refs[i], node, item.children);
        node.set(N("Count"), PDFNumber.of(item.open ? below : -below));
        if (item.open) visible += below;
      }
    }
    into.set(N("First"), refs[0]);
    into.set(N("Last"), refs[refs.length - 1]);
    return visible;
  };
  const root = context.obj({ Type: "Outlines" });
  const ref = context.register(root);
  root.set(N("Count"), PDFNumber.of(write(ref, root, items)));
  out.catalog.set(N("Outlines"), ref);
}

function annotationRefs(page: PDFPageLeaf): PDFRef[] {
  const list = page.lookup(N("Annots"));
  if (!(list instanceof PDFArray)) return [];
  const refs: PDFRef[] = [];
  for (let i = 0; i < list.size(); i++) {
    const ref = list.get(i);
    if (ref instanceof PDFRef) refs.push(ref);
  }
  return refs;
}

function readNameTree(root: PDFObject | undefined): [string, PDFObject][] {
  const found: [string, PDFObject][] = [];
  const seen = new Set<PDFObject>();
  const stack = [root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const names = node.lookup(N("Names"));
    if (names instanceof PDFArray) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const name = names.lookup(i);
        if (isText(name)) found.push([name.decodeText(), names.get(i + 1)]);
      }
    }
    const kids = node.lookup(N("Kids"));
    if (kids instanceof PDFArray) for (let i = kids.size() - 1; i >= 0; i--) stack.push(kids.lookup(i));
  }
  return found;
}

/** Every named place in the document, from either of the two ways of writing them. */
function namedDestinations(doc: PDFDocument): Map<string, PDFArray> {
  const found = new Map<string, PDFArray>();
  const add = (name: string, value: PDFObject | undefined): void => {
    const resolved = doc.context.lookup(value);
    const array = resolved instanceof PDFDict ? resolved.lookup(N("D")) : resolved;
    if (array instanceof PDFArray) found.set(name, array);
  };
  const old = doc.catalog.lookup(N("Dests"));
  if (old instanceof PDFDict) for (const [key, value] of old.entries()) add(key.decodeText(), value);
  const names = doc.catalog.lookup(N("Names"));
  if (names instanceof PDFDict) {
    for (const [name, value] of readNameTree(names.lookup(N("Dests")))) add(name, value);
  }
  return found;
}
