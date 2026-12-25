import { COMPANY, type CompanyDetail as Detail } from "@/lib/company";

const LABELS: Record<Detail, string> = {
  legalName: "operator's name",
  address: "registered address",
  jurisdiction: "jurisdiction",
  courts: "place of the courts",
  supportEmail: "support address",
};

/** One company detail. A release build cannot be made while any is missing. */
export function CompanyDetail({ of }: { of: Detail }) {
  const value = COMPANY[of].trim();
  if (!value) return <em>({LABELS[of]} not set in this preview build)</em>;
  if (of === "supportEmail") return <a href={`mailto:${value}`}>{value}</a>;
  return <>{value}</>;
}
