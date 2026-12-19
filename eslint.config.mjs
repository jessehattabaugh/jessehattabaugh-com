import globals from 'globals';
import path from 'node:path';
import js from '@eslint/js';
import { includeIgnoreFile } from '@eslint/compat';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default [
	includeIgnoreFile(gitignorePath),
	js.configs.recommended,
	{
		languageOptions: {
			globals: { ...globals.es2024 },

			ecmaVersion: 'latest',
			sourceType: 'module',

			parserOptions: { ecmaFeatures: { impliedStrict: true } },
		},

		rules: {
			'accessor-pairs': 'error',
			'array-callback-return': 'error',
			'arrow-body-style': ['error', 'always'],
			camelcase: 'error',
			curly: 'error',
			'consistent-return': 'error',
			'no-await-in-loop': 'error',
			'no-constant-binary-expression': 'error',
			'no-constructor-return': 'error',
			'no-duplicate-imports': 'error',
			'no-nested-ternary': 'error',
			'no-param-reassign': 'error',
			'no-promise-executor-return': 'error',
			'no-restricted-globals': ['error', 'event', 'fdescribe'],
			'no-restricted-syntax': [
				'error',
				{
					selector:
						'CallExpression[callee.object.name="document"][callee.property.name="write"]',
					message: 'Do not use document.write()',
				},
			],
			'no-script-url': 'error',
			'no-self-compare': 'error',
			'no-template-curly-in-string': 'error',
			'no-unmodified-loop-condition': 'error',
			'no-unreachable-loop': 'error',
			'no-unused-private-class-members': 'error',
			'no-unused-vars': 'error',
			'no-use-before-define': 'error',
			'no-var': 'error',
			'object-shorthand': 'error',
			'prefer-arrow-callback': 'error',
			'prefer-const': 'error',
			'prefer-destructuring': 'error',
			'prefer-rest-params': 'error',
			'prefer-spread': 'error',
			'prefer-template': 'error',
			'require-atomic-updates': 'error',
		},
	},
	// Each runtime gets only its own globals. Cross-runtime code uses Web APIs
	// available to Node, Cloudflare Workers, and browsers, never DOM/Node bindings.
	{ files: ['client/**/*.js'], ignores: ['client/**/sw.js', 'client/enhance/sw.js'], languageOptions: { globals: globals.browser } },
	{ files: ['client/**/sw.js', 'client/enhance/sw.js'], languageOptions: { globals: globals.serviceworker } },
	{ files: ['server/**/*.js'], languageOptions: { globals: { ...globals.worker, AbortSignal: 'readonly', FixedLengthStream: 'readonly', HTMLRewriter: 'readonly' } } },
	{ files: ['shared/**/*.js'], languageOptions: { globals: Object.fromEntries(['URL', 'URLSearchParams', 'fetch', 'AbortSignal', 'console', 'TextEncoder', 'TextDecoder'].map((name) => { return [name, 'readonly']; })) } },
	{ files: ['build/**/*.js', 'test/**/*.js', '*.mjs', 'playwright.config.js'], languageOptions: { globals: globals.node } },
	{ files: ['test/**/*.js'], languageOptions: { globals: globals.browser } },
	{
		files: ['shared/**/*.js'],
		rules: {
			'no-restricted-imports': ['error', { patterns: [{
				group: ['node:*', 'cloudflare:*', '@cloudflare/*', '**/server/**', '**/client/**', '**/build/**', '**/test/**'],
				message: 'Root shared modules must be runtime-independent. Put runtime-specific code in its owning context.',
			}] }],
		},
	},
	{
		files: ['server/**/*.js'],
		rules: {
			'no-restricted-imports': ['error', { patterns: [{
				group: ['node:*', '**/client/**', '**/build/**', '**/test/**'],
				message: 'Cloudflare request handlers import only server code and runtime-independent shared modules.',
			}] }],
		},
	},
	{
		files: ['client/**/*.js'],
		rules: {
			'no-restricted-imports': ['error', { patterns: [{
				group: ['node:*', 'cloudflare:*', '@cloudflare/*', '**/server/**', '**/build/**', '**/test/**'],
				message: 'Browser code must not import build tooling, tests, or Cloudflare server modules.',
			}] }],
		},
	},
	{
		files: ['client/components/**/*.js'],
		ignores: ['client/components/code-block/code-block.js'],
		rules: {
			'no-restricted-imports': ['error', { patterns: [{
				group: ['node:*', 'cloudflare:*', '@cloudflare/*', '**/server/**', '**/build/**', '**/test/**', '**/shared/**', '**/apps/**', '**/enhance/**'],
				message: 'Standalone components must not import site, app, server, or shared modules.',
			}] }],
		},
	},
	{
		files: ['server/apps/*/templates.js', 'server/templates/**/*.js', 'build/templates/**/*.js'],
		rules: {
			'no-restricted-imports': ['error', { patterns: [{
				group: ['node:*', 'cloudflare:*', '@cloudflare/*', '**/worker.js', '**/data.js', '**/auth/**', '**/server/**', '**/build/**', '**/client/**', '**/test/**'],
				message: 'Templates render pre-authorized data without importing request handlers, persistence, or browser code.',
			}] }],
		},
	},
];
