import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Prisma's generated client. It is machine-written, gitignored and rewritten
    // on every `prisma generate`, so linting it only ever produces noise nobody
    // can act on — 1,235 problems, none of them ours.
    "src/generated/**",
  ]),
]);

export default eslintConfig;
