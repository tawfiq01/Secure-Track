// BR-010: version-range matching for identify-affected (FR-VUL-005) and for
// the client-dependency-version comparison Step 2 deferred. Not a full semver
// parser — the SRS data dictionary allows arbitrary dotted/hyphenated version
// strings across package ecosystems (Npm, NuGet, Maven, OS packages, ...), so
// this compares dot/hyphen/plus-separated segments numerically when a segment
// is numeric and lexically otherwise (e.g. "1.2.0-beta.1" vs "1.2.0").
export function compareVersions(a: string, b: string): number {
  const segsA = splitVersion(a);
  const segsB = splitVersion(b);
  const len = Math.max(segsA.length, segsB.length);

  for (let i = 0; i < len; i++) {
    const segA = segsA[i];
    const segB = segsB[i];

    if (segA === undefined) return -1;
    if (segB === undefined) return 1;
    if (segA === segB) continue;

    const numA = toNumber(segA);
    const numB = toNumber(segB);
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA < numB ? -1 : 1;
      continue;
    }
    return segA < segB ? -1 : 1;
  }
  return 0;
}

function splitVersion(version: string): string[] {
  return version.trim().split(/[.\-+]/).filter((s) => s.length > 0);
}

function toNumber(segment: string): number | null {
  return /^\d+$/.test(segment) ? Number(segment) : null;
}

export interface VersionRange {
  from?: string | null;
  to?: string | null;
  toInclusive?: boolean;
}

// True when `version` falls within [from, to) or [from, to] per toInclusive.
// A null/undefined bound is open on that side (BR-010: "null means no bound").
export function versionInRange(version: string, range: VersionRange): boolean {
  if (range.from && compareVersions(version, range.from) < 0) return false;
  if (range.to) {
    const cmp = compareVersions(version, range.to);
    if (range.toInclusive ? cmp > 0 : cmp >= 0) return false;
  }
  return true;
}

import { DependencyComparisonStatus } from "@prisma/client";

// BR-010's "Outdated vs Newer vs Equal" comparison of an installed version
// against its baseline, replacing Step 2's placeholder (Equal/Unknown only).
export function compareAgainstBaseline(
  installedVersion: string | null | undefined,
  baselineVersion: string | null | undefined,
): DependencyComparisonStatus {
  if (!installedVersion || !baselineVersion) return DependencyComparisonStatus.Unknown;
  const cmp = compareVersions(installedVersion, baselineVersion);
  if (cmp === 0) return DependencyComparisonStatus.Equal;
  return cmp < 0 ? DependencyComparisonStatus.Outdated : DependencyComparisonStatus.Newer;
}
