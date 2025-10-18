/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: ".",
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  collectCoverage: false,
  maxWorkers: 2,
  clearMocks: true,
  setupFilesAfterEnv: ["<rootDir>/tests/setupEnv.ts"]
};
