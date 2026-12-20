import type { MetadataRoute } from "next";

// PWA manifest — lets the app be installed ("Add to Home Screen") on a phone
// or the Chainway handheld and run full-screen like a native app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RSPL Returnable Asset Tracking",
    short_name: "RSPL Tracking",
    description: "Returnable asset tracking and circular supply chain management",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0f1117",
    theme_color: "#1e1b4b",
    icons: [
      { src: "/Rustoppers_Logo.jpg", sizes: "any", type: "image/jpeg", purpose: "any" },
    ],
  };
}
