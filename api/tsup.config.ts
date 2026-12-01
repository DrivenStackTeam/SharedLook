import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  clean: true,
  sourcemap: true,
  // @sharedlook/shared ships TypeScript source, so it must be compiled
  // into this bundle rather than left as an external import.
  noExternal: ["@sharedlook/shared"],
});
