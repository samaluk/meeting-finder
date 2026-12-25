import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {},
  lint: {
    jsPlugins: [
      {
        name: "landmines-testing",
        specifier: "@interfere/landmines/testing",
      },
      {
        name: "landmines-structure",
        specifier: "@interfere/landmines/structure",
      },
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
    rules: {
      "landmines-testing/no-test-doubles": "error",
      "landmines-testing/strict-msw": "error",
      "landmines-testing/no-fixed-sleep": [
        "error",
        {
          allow: {
            "test/gws-process.test.ts": 1,
          },
        },
      ],
      "landmines-testing/no-unsignaled-poll": "error",
      "landmines-testing/no-flake-masking": "error",
      "landmines-structure/test-file-names": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  root: "web",
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:4310", changeOrigin: false },
    },
  },
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
  },
  test: {
    root: ".",
    environment: "node",
    globals: true,
    isolate: false,
    include: ["test/**/*.test.ts"],
  },
});
