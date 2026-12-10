import tseslint from "@typescript-eslint/eslint-plugin"
import tsparser from "@typescript-eslint/parser"
import jsxA11y from "eslint-plugin-jsx-a11y"
import reactHooks from "eslint-plugin-react-hooks"

/**
 * Browser code must not runtime-import server modules.
 *
 * Type-only imports (`import type`) are fine — they erase at compile time
 * and are how DTOs cross the boundary. A runtime import pulls server code
 * (and everything it touches) into the client bundle; that is how
 * `@/lib/workspace-permissions` once shipped the server authz tables to
 * public pages. The tables now live in `@/lib/capabilities`. This is a
 * tiny inline plugin rather than a boundaries dependency: the existing
 * architecture tests guard other layering rules, and this one is the
 * cheapest enforcement that fails fast on the regression that matters.
 * Server files (`*.server.ts`) and routes/root are outside the file
 * globs below, so legitimate server-side imports are untouched.
 */
const browserServerBoundary = {
  rules: {
    "no-runtime-server-import": {
      create(context) {
        const filename = context.filename ?? context.getFilename?.() ?? "";
        if (/(^|\/)[^/]+\.server\.[tj]sx?$/.test(filename)) return {};
        const isServerSource = (source) =>
          /(^|\/)server\//.test(source) || /\.server(\.[tj]sx?)?$/.test(source);
        const report = (node, source) =>
          context.report({
            node,
            messageId: "runtimeServerImport",
            data: { source },
          });
        return {
          ImportDeclaration(node) {
            const source = node.source.value;
            if (!isServerSource(source)) return;
            if (node.importKind === "type") return;
            const specifiers = node.specifiers ?? [];
            if (specifiers.length > 0 && specifiers.every((s) => s.importKind === "type")) return;
            report(node, source);
          },
          ImportExpression(node) {
            const source = node.source?.value;
            if (typeof source === "string" && isServerSource(source)) report(node, source);
          },
          // Re-exports are runtime edges too: `export { x } from "@/server/…"`
          // in a browser module ships exactly what the equivalent import
          // would, and was passing this rule unchecked. `export type …`
          // (exportKind "type", or every specifier type-only) stays allowed.
          ExportAllDeclaration(node) {
            const source = node.source?.value;
            if (typeof source === "string" && isServerSource(source)) report(node, source);
          },
          ExportNamedDeclaration(node) {
            const source = node.source?.value;
            if (typeof source !== "string" || !isServerSource(source)) return;
            if (node.exportKind === "type") return;
            const specifiers = node.specifiers ?? [];
            if (specifiers.length > 0 && specifiers.every((s) => s.exportKind === "type")) return;
            report(node, source);
          },
          CallExpression(node) {
            if (node.callee?.type !== "Identifier" || node.callee.name !== "require") return;
            const source = node.arguments?.[0]?.value;
            if (typeof source === "string" && isServerSource(source)) report(node, source);
          },
        };
      },
      meta: {
        type: "problem",
        schema: [],
        messages: {
          runtimeServerImport:
            "Browser code must not runtime-import server module '{{source}}'. Use type-only imports for DTOs, or move shared data to src/lib (see @/lib/capabilities).",
        },
      },
    },
  },
};

export default [
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.ts"],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tseslint,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
    },
    settings: {
      "jsx-a11y": {
        components: {
          Input: "input",
          Textarea: "textarea",
          Select: "select",
          Button: "button",
        },
      },
    },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      "jsx-a11y/label-has-associated-control": ["error", { assert: "either", depth: 4 }],
      // Manually selected TypeScript-ESLint recommended rules
      "@typescript-eslint/adjacent-overload-signatures": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
      "@typescript-eslint/no-array-constructor": "warn",
      "@typescript-eslint/no-empty-function": "warn",
      "@typescript-eslint/no-empty-interface": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-extra-non-null-assertion": "warn",
      "@typescript-eslint/no-loss-of-precision": "warn",
      "@typescript-eslint/no-misused-new": "warn",
      "@typescript-eslint/no-namespace": "warn",
      "@typescript-eslint/no-non-null-asserted-optional-chain": "warn",
      "@typescript-eslint/no-this-alias": "warn",
      "@typescript-eslint/no-unnecessary-type-constraint": "warn",
      "@typescript-eslint/no-unsafe-declaration-merging": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-var-requires": "warn",
      "@typescript-eslint/prefer-as-const": "warn",
      "@typescript-eslint/prefer-namespace-keyword": "warn",
      "@typescript-eslint/triple-slash-reference": "warn",
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],

      // React hooks
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",

      // General
      // Logging goes through `@/lib/logger`; the logger module itself is
      // the one sanctioned console consumer (override block below).
      "no-console": "error",
      "prefer-const": "warn",
      "no-var": "warn",
      "prefer-template": "warn",
    },
  },
  // Browser/shared directories: no runtime imports of server modules
  // (type-only DTO imports remain allowed). See browserServerBoundary.
  {
    files: [
      "src/lib/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/features/**/*.{ts,tsx}",
      "src/types/**/*.{ts,tsx}",
    ],
    plugins: { boundary: browserServerBoundary },
    rules: { "boundary/no-runtime-server-import": "error" },
  },
  // The logger is the single console consumer for the whole tree.
  {
    files: ["src/lib/logger.ts"],
    rules: { "no-console": "off" },
  },
  // Tests build partial fixtures (a record with three columns, a request stub, a
  // response body). `any` is the honest type there; src/ stays strict. This
  // block is last on purpose: flat config is applied in order.
  {
    files: ["tests/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
]
