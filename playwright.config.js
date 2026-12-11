import './build/shared/environment.js';
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './test',
	fullyParallel: true,
	workers: 2,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	reporter: [['html', { open: 'never' }]],
	globalSetup: './test/global-setup.js',
	use: {
		baseURL: process.env.PREVIEW_URL,
		trace: 'on-first-retry',
	},
	projects: [
		{
			name: 'Desktop Chrome',
			grepInvert: /scores at least 90 in/,
			use: { ...devices['Desktop Chrome'] },
		},
		{
			name: 'Desktop Chrome (no JS)',
			grepInvert: /scores at least 90 in/,
			use: {
				...devices['Desktop Chrome'],
				javaScriptEnabled: false,
			},
		},
		{
			name: 'Mobile Chrome',
			grepInvert: /scores at least 90 in/,
			use: { ...devices['Pixel 5'] },
		},
		{
			name: 'Mobile Chrome (no JS)',
			grepInvert: /scores at least 90 in/,
			use: {
				...devices['Pixel 5'],
				javaScriptEnabled: false,
			},
		},
		{
			name: 'Lighthouse',
			grep: /scores at least 90 in/,
			dependencies: ['Desktop Chrome', 'Desktop Chrome (no JS)', 'Mobile Chrome', 'Mobile Chrome (no JS)'],
			fullyParallel: false,
			use: { ...devices['Desktop Chrome'] },
		},
	],
});
