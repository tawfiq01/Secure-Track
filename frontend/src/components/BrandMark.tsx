import { useBranding } from "../lib/BrandingContext";

// The sidebar/Login "ST" badge, swapped for the configured logo (Configuration
// -> Branding) once one is set. Only the mark/icon itself — each caller still
// renders its own "SecureTrack" text alongside, since Layout.tsx and
// Login.tsx style that text differently.
export function BrandMark() {
  const { branding } = useBranding();
  if (branding.logo) {
    return <img src={branding.logo.dataUrl} alt="SecureTrack" className="sidebar-brand-mark sidebar-brand-logo-img" />;
  }
  return <span className="sidebar-brand-mark">ST</span>;
}
