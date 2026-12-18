import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const MEASUREMENT_ID = "G-C0ZXJGJD5H";

/** Survives a remount so the same route is not sent twice. */
let lastPagePath = "";

/**
 * One GA4 page_view per address change. The gtag snippet does not send its own.
 */
export default function GoogleAnalytics() {
  const location = useLocation();

  useEffect(() => {
    const pagePath = `${location.pathname}${location.search}`;
    if (!pagePath || pagePath === lastPagePath) return;
    if (typeof window.gtag !== "function") return;

    lastPagePath = pagePath;
    window.gtag("event", "page_view", {
      send_to: MEASUREMENT_ID,
      page_path: pagePath,
      page_location: window.location.href,
      page_title: document.title,
    });
  }, [location.pathname, location.search]);

  return null;
}
