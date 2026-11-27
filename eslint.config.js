import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier/flat";

export default tseslint.config(
  // `dist` is build output. `android` is Gradle output (it copies the built
  // web assets, including generated JS, into its intermediates) and
  // `isolate` is a snapshot copy of this tree kept for the Android release —
  // both contain duplicates of source files, so linting them reported every
  // finding twice and buried the real ones. `_generated` is written by Convex.
  { ignores: ["dist", "android", "isolate", "src/convex/_generated"] },
  {
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      eslintConfigPrettier,
    ],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      // `_name` marks a binding kept on purpose but not read yet — an unfilled
      // placeholder parameter, or a value the next iteration of a component
      // will use. Everything else is a genuine unused variable and an error.
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // The audit scripts are development probes run by hand with `bun`. They
    // read arbitrary JSON from deployed endpoints, so `any` is the honest type
    // for what comes back, and an unused probe variable is a diagnostic left
    // in place on purpose rather than a leak in app code.
    files: ["scripts/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
);
