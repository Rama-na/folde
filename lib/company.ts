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
  legalName: "",
  /** Full registered address, on one line. */
  address: "",
  /** Whose courts and laws apply, for example "Karnataka, India". */
  jurisdiction: "",
  /** An address somebody reads. */
  supportEmail: "",
} as const;

export type CompanyDetail = keyof typeof COMPANY;

export function missingCompanyDetails(): CompanyDetail[] {
  return (Object.keys(COMPANY) as CompanyDetail[]).filter((key) => !COMPANY[key].trim());
}
