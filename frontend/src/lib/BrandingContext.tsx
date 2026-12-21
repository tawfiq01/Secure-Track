import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Branding } from "./api";

interface BrandingContextValue {
  branding: Branding;
  reloadBranding: () => Promise<void>;
}

const EMPTY_BRANDING: Branding = { logo: null, favicon: null };

const BrandingContext = createContext<BrandingContextValue | undefined>(undefined);

// Fetched once, app-wide, independent of auth state: GET /branding is public
// (the Login page needs the logo/favicon too, before any session exists).
// ConfigBrandingPage calls reloadBranding() after a successful upload/clear
// so the sidebar/Login logo and the browser tab icon update immediately,
// without a full page reload.
export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<Branding>(EMPTY_BRANDING);

  const reloadBranding = useCallback(async () => {
    try {
      setBranding(await api.getBranding());
    } catch {
      setBranding(EMPTY_BRANDING);
    }
  }, []);

  useEffect(() => {
    reloadBranding();
  }, [reloadBranding]);

  // index.html ships with no <link rel="icon"> of its own — create one on
  // first use, then just swap its href as the favicon setting changes.
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!branding.favicon) {
      if (link) link.href = "data:,"; // back to the browser's own default
      return;
    }
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.href = branding.favicon.dataUrl;
  }, [branding.favicon]);

  return <BrandingContext.Provider value={{ branding, reloadBranding }}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error("useBranding must be used within BrandingProvider");
  return ctx;
}
