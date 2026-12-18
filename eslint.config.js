import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'dist-staff/', 'node_modules/', 'worker/.wrangler/'] },
  js.configs.recommended,
  { languageOptions: { ecmaVersion: 2024, sourceType: 'module' } },
  { files: ['src/**/*.js', 'staff/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['worker/**/*.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['scripts/**/*.mjs', 'test/**/*.js', '*.config.js'], languageOptions: { globals: globals.node } },
  { rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
];
