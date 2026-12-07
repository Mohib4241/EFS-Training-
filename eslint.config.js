import js from '@eslint/js';
import globals from 'globals';

// Strict rules for the Project frontend (Custom-Script, Pages(fix), tests/project, build-project.mjs).
// The reference app under src/ is not linted: it is kept as the reference only.
export default [
  { ignores: ['src/**', 'dist/**', 'dist-project/**', 'node_modules/**', 'tests/*.mjs', 'build.mjs', 'server.mjs', 'scripts/**', 'tmp/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['Custom-Script/**/*.js', 'Pages(fix)/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
    rules: {
      'no-var': 'error', 'prefer-const': 'error', eqeqeq: ['error', 'always'], curly: ['error', 'all'],
      'no-implicit-globals': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }], 'no-shadow': 'error', 'no-param-reassign': ['error', { props: false }],
      'no-restricted-globals': ['error', 'event', 'name', 'status', 'length'],
      'no-restricted-properties': ['error',
        { object: 'window', property: 'jQuery', message: 'Import jQuery, do not use a global.' },
        { object: 'window', property: '$', message: 'Import jQuery, do not use a global.' }],
      'no-restricted-syntax': ['error',
        { selector: "CallExpression[callee.object.name='$'][callee.property.name='ajax']", message: '$.ajax is allowed only in Services/AjaxService.js.' },
        { selector: "CallExpression[callee.name='fetch']", message: 'Use Services/AjaxService.js, not fetch.' },
        { selector: "NewExpression[callee.name='XMLHttpRequest']", message: 'Use Services/AjaxService.js.' }],
    },
  },
  { files: ['Custom-Script/Services/AjaxService.js'], rules: { 'no-restricted-syntax': 'off' } },
  { files: ['build-project.mjs', 'tests/project/**/*.mjs'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } } },
];
