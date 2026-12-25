/** Only the link opens it, and only if it is exactly as it was left. */
import { open, seal, sealedSize } from "../modules/links/seal";
import { check, finish, section } from "./check";

const bytesOf = async (blob: Blob): Promise<Buffer<ArrayBuffer>> => Buffer.from(await blob.arrayBuffer());
const opens = (sealed: Blob, key: string): Promise<boolean> => open(sealed, key).then(() => true, () => false);

async function main(): Promise<void> {
  section("encrypted links");
  const MB = 1_048_576;
  for (const size of [0, 1, MB - 1, MB, MB + 1, 3 * MB + 17]) {
    const file = new Blob([Buffer.alloc(size, "The quick brown fox. ")], { type: "application/pdf" });
    const { bytes, key } = await seal(file, "Aadhaar आधार.pdf");
    const back = await open(bytes, key);
    check(`${size} bytes come back exactly, with their name`, Buffer.compare(await bytesOf(back.file), await bytesOf(file)) === 0 && back.name === "Aadhaar आधार.pdf" && back.file.type === "application/pdf");
    check("and weigh what was promised", bytes.size === sealedSize(size), `${bytes.size} against ${sealedSize(size)}`);
  }
  const text = Buffer.alloc(3 * MB, "SECRET WORDS ");
  const { bytes, key } = await seal(new Blob([text]), "secret name.pdf");
  const other = await seal(new Blob([text]), "secret name.pdf");
  const raw = Buffer.from(await bytes.arrayBuffer());
  check("nothing in it can be read", !raw.includes("SECRET") && !raw.includes("secret name"));
  check("the same file never looks the same twice", Buffer.compare(raw, await bytesOf(other.bytes)) !== 0 && key !== other.key);
  check("another key does not open it", !(await opens(bytes, other.key)));
  const changed = new Uint8Array(raw);
  changed[2_000_000] ^= 1;
  check("nor does the right one, if a single bit has changed", !(await opens(new Blob([changed]), key)));
  const piece = MB + 16;
  const start = 8 + 1_024 + 16;
  check("or if the end is missing", !(await opens(new Blob([raw.subarray(0, start + 2 * piece)]), key)));
  check("or if two pieces have changed places", !(await opens(new Blob([raw.subarray(0, start), raw.subarray(start + piece, start + 2 * piece), raw.subarray(start, start + piece), raw.subarray(start + 2 * piece)]), key)));
  const long = await seal(new Blob(["x"]), `${"दस्तावेज़ ".repeat(200)}.pdf`);
  check("a very long name is cut and keeps its ending", (await open(long.bytes, long.key)).name.endsWith(".pdf"));
  finish("sealing");
}
void main();
