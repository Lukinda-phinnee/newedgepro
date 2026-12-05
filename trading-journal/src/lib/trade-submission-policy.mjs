export function getTradeSubmissionDisposition(verdict) {
  if (verdict === "ACCEPT" || verdict === "WARN") return "PERSIST";
  return "BLOCK";
}
