// Contract of CGA Mail Scanner 0.1.0-pilot; see Go Result json tags.
export function classifyScannerResponse(value, sha) {
  const retry = { state: "retry", resultSha: null };
  if (!value || typeof value !== "object" || !/^[0-9a-f]{64}$/.test(sha)
      || value.sha256 !== sha || value.version !== "0.1.0-pilot") return retry;
  const matches = value.matches === undefined ? [] : value.matches;
  if (!Array.isArray(matches)) return retry;
  if (value.status === "match" && matches.length > 0
      && matches.every(m => typeof m?.identifier === "string" && m.identifier.length > 0)
      && value.reason === undefined) return { state: "match", resultSha: sha };
  if (value.status === "no_match" && matches.length === 0
      && value.reason === undefined) return { state: "no_match", resultSha: sha };
  if (value.status === "incomplete" && matches.length === 0
      && typeof value.reason === "string" && value.reason.length > 0)
    return { state: "incomplete", resultSha: null };
  return retry;
}
