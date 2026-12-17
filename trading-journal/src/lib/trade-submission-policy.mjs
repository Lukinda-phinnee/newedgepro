import { getSubmissionDisposition } from "./governance-policy.mjs";

export function getTradeSubmissionDisposition(verdict) {
  const disposition = getSubmissionDisposition(verdict);
  if (disposition === "accepted" || disposition === "warned") return "PERSIST";
  return "BLOCK";
}
