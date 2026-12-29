/// <reference types="node" />
import { defineConfig, devices } from "@playwright/test";
import { env } from "node:process";

const production = env.BOARDFLOW_E2E_PRODUCTION === "1";
const external = env.BOARDFLOW_TEST_ORIGIN;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: external ?? (production ? "http://127.0.0.1:8080" : "http://localhost:5173"),
    trace: "retain-on-failure",
  },
  webServer: external ? undefined : [
    {
      command: production ? "npm start" : "npm run dev --workspace @boardflow/server",
      env: { PORT: "8080", AI_PROVIDER: "mock", EMBEDDING_PROVIDER: "mock", MONGODB_URI: "", REDIS_URL: "" },
      url: "http://127.0.0.1:8080/health",
      timeout: 60_000,
    },
    ...(production ? [] : [{
      command: "npm run dev --workspace @boardflow/client",
      url: "http://localhost:5173",
      timeout: 60_000,
    }]),
  ],
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
});
