import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const HTML_SINK = 'Raw HTML is banned (TRD §6.2). Render React elements instead.';

export default defineConfig([
  globalIgnores(['**/dist', '**/coverage', '**/.wrangler', '**/generated']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // Security rules for all shipped code.
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.ts'],
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use crypto.getRandomValues.' },
      ],
      // Same job as react/no-danger, which does not support ESLint 10. This version
      // also catches spread props and createElement calls.
      'no-restricted-syntax': [
        'error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: HTML_SINK },
        { selector: "Property[key.name='dangerouslySetInnerHTML']", message: HTML_SINK },
        { selector: "Property[key.value='dangerouslySetInnerHTML']", message: HTML_SINK },
        {
          selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML|srcdoc)$/]',
          message: HTML_SINK,
        },
        {
          selector: 'CallExpression[callee.property.name=/^(insertAdjacentHTML|writeln)$/]',
          message: HTML_SINK,
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-console': 'error',
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Nothing may persist here (TRD §3.5).' },
        { name: 'sessionStorage', message: 'Nothing may persist here (TRD §3.5).' },
      ],
    },
  },
  { files: ['{scripts,e2e}/**/*.mjs', '*.js'], languageOptions: { globals: globals.node } },
  prettier,
]);
