import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** @import { TestCase, TestResult } from '@playwright/test/reporter' */

export default class Timings {
	/** @type {{ test: string, status: string, ms: number, slowestStep: string, stepMs: number }[]} */
	rows = [];
	output = '';

	/** @param {TestCase} test @param {TestResult} result */
	onTestEnd(test, result) {
		if (result.status === 'skipped' || result.workerIndex < 0) { return; }
		this.output = test.parent.project()?.outputDir ?? '';
		// Step titles can contain sign-in URLs and form values. Record only their source.
		const [step] = result.steps.toSorted((a, b) => { return b.duration - a.duration; });
		const location = step?.location;
		this.rows.push({
			test: test.titlePath().filter(Boolean).join(' › '),
			status: result.status,
			ms: result.duration,
			slowestStep: location ? `${basename(location.file)}:${location.line}` : step?.category ?? '',
			stepMs: step?.duration ?? 0,
		});
	}

	onEnd() {
		if (!this.rows.length) { return; }
		this.rows.sort((a, b) => { return b.ms - a.ms; });
		const path = join(this.output, 'timings.json');
		if (this.output) { mkdirSync(this.output, { recursive: true }); }
		writeFileSync(path, JSON.stringify(this.rows, null, '\t'));
		console.log(`\nAll ${this.rows.length} timings in ${path}`);
		for (const passed of [true, false]) {
			const group = this.rows.filter((row) => { return (row.status === 'passed') === passed; });
			if (!group.length) { continue; }
			console.log(passed ? 'Slowest passing tests' : 'Slowest failures, timeouts and interruptions');
			for (const row of group.slice(0, 10)) {
				console.log(`${row.ms}ms [${row.status}] ${row.test} (${row.slowestStep} ${row.stepMs}ms)`);
			}
		}
	}
}
