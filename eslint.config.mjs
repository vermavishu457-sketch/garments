import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      // HARD RULE from the brief: TypeScript strict, no `any`.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // Animation libraries must only ever be reached through dynamic imports
      // inside components/motion (desktop-only). See components/motion/README.md.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'gsap',
              message: 'Import GSAP only via dynamic import() inside components/motion/engine.',
            },
            {
              name: 'gsap/ScrollTrigger',
              message: 'Import ScrollTrigger only via dynamic import() inside components/motion/engine.',
            },
            {
              name: 'lenis',
              message: 'Import Lenis only via dynamic import() inside components/motion/engine.',
            },
            {
              name: 'three',
              message: 'Import three only inside components/motion/three (lazy, desktop-only).',
            },
            {
              name: '@react-three/fiber',
              message: 'Import R3F only inside components/motion/three (lazy, desktop-only).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['components/motion/three/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'types/database.ts',
    'playwright-report/**',
    'test-results/**',
    '.lighthouseci/**',
    'public/**',
    // esbuild bundle of the /admin/tally e2e harness (generated, gitignored)
    'tests/e2e/tally/harness/dist/**',
  ]),
]);
