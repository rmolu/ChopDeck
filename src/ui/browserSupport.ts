// First usable version is tested on desktop Chrome and Edge 130+ (PLAN.md §5.3).
export function isTestedBrowser(userAgent: string): boolean {
  if (/Mobi|Android|iPhone|iPad/.test(userAgent)) return false;
  if (/OPR\/|Firefox\/|SamsungBrowser\//.test(userAgent)) return false;
  const m = /(?:Chrome|Edg)\/(\d+)/.exec(userAgent);
  return m !== null && Number(m[1]) >= 130;
}
