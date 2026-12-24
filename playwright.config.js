import './build/shared/environment.js';
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './test',
	// Bound simultaneous preview traffic, including when whole directories are selected.
	workers: 1,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	reporter: process.argv.includes('--list') ? 'list' : [['html', { open: 'never' }]],
	globalSetup: './test/global-setup.js',
	use: {
		baseURL: process.env.PREVIEW_URL,
		trace: 'on-first-retry',
		// Avoid HTTP/3 (QUIC) stalls and duplicate POST retries against *.workers.dev previews.
		launchOptions: { args: ['--disable-quic'] },
	},
	projects: [
		{
			name: 'Desktop Chrome',
			grepInvert: /@(lighthouse|no-js|touch)\b/,
			use: { ...devices['Desktop Chrome'] },
		},
		{
			name: 'Desktop Chrome (no JS)',
			grepInvert: /@(lighthouse|once|js|touch)\b/,
			use: {
				...devices['Desktop Chrome'],
				javaScriptEnabled: false,
			},
		},
		{
			name: 'Mobile Chrome',
			grepInvert: /@(lighthouse|once|no-js|desktop)\b/,
			use: { ...devices['Pixel 5'] },
		},
		{
			name: 'Mobile Chrome (no JS)',
			grepInvert: /@(lighthouse|once|js|desktop|touch)\b/,
			use: {
				...devices['Pixel 5'],
				javaScriptEnabled: false,
			},
		},
		{
			name: 'Lighthouse',
			grep: /@lighthouse/,
			use: { ...devices['Desktop Chrome'] },
		},
	],
});
