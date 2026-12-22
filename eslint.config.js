import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.claude/**', '**/dist/**', '**/node_modules/**', 'data/**', 'assets/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/core/**/*.ts', 'tools/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/stage/**/*.{ts,tsx}', 'apps/admin/**/*.{ts,tsx}', 'packages/shared/**/*.ts'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
