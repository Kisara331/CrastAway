import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  use: { baseURL: "http://localhost:4188", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -- --host localhost --port 4188 --strictPort",
    url: "http://localhost:4188",
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: "https://auth.example.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "test-public-key",
      VITE_API_BASE_URL: "",
    },
  },
});
