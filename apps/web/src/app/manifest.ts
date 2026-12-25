import type { MetadataRoute } from "next";

const shortcutIcon = [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }];

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "KuberFloww",
    short_name: "KuberFloww",
    description: "Salary, expenses, portfolio and trading tax, all in one place.",
    lang: "en-IN",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f8faf9",
    theme_color: "#047857",
    categories: ["finance"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Expenses", url: "/app/money", icons: shortcutIcon },
      { name: "Portfolio", url: "/app/portfolio", icons: shortcutIcon },
      { name: "My tax", url: "/app/tax", icons: shortcutIcon },
      { name: "Sync everything", short_name: "Sync", url: "/app/sync", icons: shortcutIcon },
    ],
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        files: [
          {
            name: "files",
            accept: [
              "application/pdf",
              "text/csv",
              "text/comma-separated-values",
              "application/vnd.ms-excel",
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              ".pdf",
              ".csv",
              ".xls",
              ".xlsx",
            ],
          },
        ],
      },
    },
  };
}
