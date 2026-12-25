/**
 * Refuse to build something for the public that does not say who made it.
 *
 * Runs before every static build. It only stops a release: a build on Cloudflare, or
 * one asked for with RELEASE=1. Local and CI builds carry on with a note.
 */
import { missingCompanyDetails } from "../lib/company";

const missing = missingCompanyDetails();
const release = process.env.RELEASE === "1" || process.env.WORKERS_CI === "1";

if (missing.length > 0) {
  const what = `lib/company.ts is missing: ${missing.join(", ")}`;
  if (release) {
    console.error(`\n  Not building for release. ${what}\n`);
    process.exit(1);
  }
  console.log(`  preview build. ${what}`);
}
