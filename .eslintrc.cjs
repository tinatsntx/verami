module.exports = {
  root: true,
  env: {
    browser: true,
    es2021: true,
    node: true,
    jest: false,
  },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react/recommended',
    'plugin:react-hooks/recommended',
    'plugin:react-native/all',
    'prettier',
  ],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaFeatures: {
      jsx: true,
    },
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint', 'react', 'react-hooks', 'react-native'],
  settings: {
    react: {
      version: 'detect',
    },
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'warn',
    'react/prop-types': 'off',
    'react-native/no-raw-text': 'off',
  },
  overrides: [
    {
      files: ['*.ts', '*.tsx'],
      parserOptions: {
        project: null,
      },
    },
    {
      files: ['apps/backend/**/*.ts'],
      env: {
        browser: false,
        node: true,
      },
    },
  ],
  ignorePatterns: ['node_modules', 'dist', 'coverage', '*.d.ts'],
};