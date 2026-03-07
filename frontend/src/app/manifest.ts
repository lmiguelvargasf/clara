import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Clara",
    short_name: "Clara",
    description:
      "Home cleaning onboarding that begins with understanding the home instead of forcing a rigid intake form.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5efe6",
    theme_color: "#14645d",
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
