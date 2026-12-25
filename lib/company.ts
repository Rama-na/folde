/**
 * Who operates this, in one place.
 *
 * Only the owner can fill these in. Until every one of them is set, a build made for
 * release fails (see scripts/check-release.ts), because a legal page that does not say
 * who is behind it is worse than no legal page. Every other build works, and says in
 * place of the detail that it is missing.
 */
export const COMPANY = {
  /** Registered name of the person or business, as it appears on official papers. */
  legalName: "BLANCHIC",
  /** Full registered address, on one line. */
  address: "Chromepet, Chennai, Tamil Nadu",
  /** Whose laws apply. */
  jurisdiction: "Tamil Nadu, India",
  /** Where a dispute is heard. */
  courts: "Chennai",
  /** An address somebody reads. */
  supportEmail: "support@thinnai.app",
} as const;

export type CompanyDetail = keyof typeof COMPANY;

export function missingCompanyDetails(): CompanyDetail[] {
  return (Object.keys(COMPANY) as CompanyDetail[]).filter((key) => !COMPANY[key].trim());
}
