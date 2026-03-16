const { FlatCompat } = require("@eslint/eslintrc");
const js = require("@eslint/js");

const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  resolvePluginsRelativeTo: __dirname,
});

const legacyConfig = require("./.eslintrc.cjs");
const { root: _root, ...config } = legacyConfig;

module.exports = [
  {
    ignores: [
      "apps/backend/prisma/generated/**",
    ],
  },
  ...compat.config(config),
];
