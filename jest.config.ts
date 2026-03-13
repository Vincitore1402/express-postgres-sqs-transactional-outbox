import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  clearMocks: true,
  verbose: false,
  testTimeout: 120000
};

export default config;
