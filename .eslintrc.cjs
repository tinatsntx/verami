module.exports = {
  root: true,
  env: {
    browser: true,
    es2021: true,
    node: true,
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint', 'react', 'react-hooks', 'jsx-a11y', 'import'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react/recommended',
    'plugin:react-hooks/recommended',
    'plugin:jsx-a11y/recommended',
    'prettier',
  ],
  settings: {
    react: {
      version: 'detect',
    },
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'warn',
    'react/prop-types': 'off',
  },
  overrides: [
    {
      files: ['apps/backend/**/*.{ts,tsx}'],
      parserOptions: {
        project: ['./apps/backend/tsconfig.json'],
        tsconfigRootDir: __dirname,
      },
      env: {
        node: true,
        browser: false,
      },
    },
    {
      files: ['apps/web/**/*.{ts,tsx}'],
      parserOptions: {
        project: ['./apps/web/tsconfig.json'],
        tsconfigRootDir: __dirname,
      },
      env: {
        browser: true,
        node: false,
      },
    },
    {
      files: ['apps/mobile/**/*.{ts,tsx}'],
      parserOptions: {
        project: ['./apps/mobile/tsconfig.json'],
        tsconfigRootDir: __dirname,
      },
      env: {
        browser: true,
        node: false,
      },
    },
  ],
  ignorePatterns: ['node_modules', 'dist', 'coverage', '*.d.ts'],
};
