// file: jest.config.ts
import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src/tests'],
  clearMocks: true,
  setupFilesAfterEnv: ['<rootDir>/src/tests/setup.ts'],
  verbose: false
};

export default config;
