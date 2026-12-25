/** The one assertion helper, shared by the newer suites. */
let failures = 0;

export function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` (${detail})` : ""}`);
  }
}

export function section(title: string): void {
  console.log(`\n${title}`);
}

export function finish(what: string): never {
  console.log(
    failures === 0 ? `\nAll ${what} checks passed.\n` : `\n${failures} ${what} check(s) FAILED.\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}
