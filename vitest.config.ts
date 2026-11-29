import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "src/test/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: [
        "src/lib/domain.ts",
        "src/lib/server/**/*.ts",
        "src/lib/companion/**/*.ts",
        "src/lib/client/**/*.{ts,tsx}",
        "src/app/api/**/*.ts",
        "daemon/**/*.mjs",
      ],
      exclude: ["**/*.test.*"],
    },
  },
});
