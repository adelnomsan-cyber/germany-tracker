const { defineConfig } = require("@playwright/test");

const BASE = process.env.BASE_URL || "http://127.0.0.1:8123";

module.exports = defineConfig({
  testDir: "./tests",
  timeout: 60000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: {
    baseURL: BASE,
    locale: "ar-EG",
    timezoneId: "Africa/Cairo",
    screenshot: "only-on-failure",
    trace: "off",
  },
});
