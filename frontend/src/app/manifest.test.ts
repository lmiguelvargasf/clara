import manifest from "@/app/manifest";

test("returns installable web app metadata", () => {
  const appManifest = manifest();

  expect(appManifest.name).toBe("Clara");
  expect(appManifest.short_name).toBe("Clara");
  expect(appManifest.start_url).toBe("/");
  expect(appManifest.display).toBe("standalone");
  expect(appManifest.background_color).toBe("#f5efe6");
  expect(appManifest.theme_color).toBe("#14645d");
  expect(appManifest.icons).toContainEqual({
    src: "/icon-192x192.png",
    sizes: "192x192",
    type: "image/png",
  });
  expect(appManifest.icons).toContainEqual({
    src: "/icon-512x512.png",
    sizes: "512x512",
    type: "image/png",
  });
});
