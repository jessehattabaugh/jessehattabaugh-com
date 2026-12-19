import { paths } from '../../../shared/routes.js';
import { crunchTime, crunchFragment } from './templates.js';
import { crunchHistory, saveCrunchWorkout, feedCrunchPet } from './data.js';
import { createSession, verifySession } from '../../auth/session.js';
import { sessionUser } from '../../auth/service.js';
import { readForm, ServiceError } from '../../http/request.js';
import { createPageRenderer, redirect } from '../../http/responses.js';

const COOKIE = '__Host-crunch';
const page = createPageRenderer(crunchTime, crunchFragment);
/** Uses a separate 30-day sliding device cookie rather than the site account so anonymous workouts work immediately.
 * @param {Pick<import('../../types.js').RouteContext, 'request' | 'env' | 'url'>} context */
export async function handleCrunchTime({ request, env, url }) {
	if (!env.SESSION_SECRET) { throw new ServiceError('SESSION_SECRET_MISSING'); }
	const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-crunch=([^;]+)/)?.[1];
	const existing = cookie ? await verifySession(env.SESSION_SECRET, cookie) : null;
	const owner = existing ?? crypto.randomUUID();
	const signed = await createSession(env.SESSION_SECRET, owner);
	const cookieHeader = { 'Set-Cookie': `${COOKIE}=${signed}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` };
	let workoutId = crypto.randomUUID();
	let mealId = crypto.randomUUID();
	let values = { reps: '', style: 'standard' };
	let error = '';
	if (request.method === 'POST') {
		const form = await readForm(request, { maxBytes: 8192 });
		const action = String(form.get('action') ?? '');
		const id = String(form.get('id') ?? '');
		values = { reps: String(form.get('reps') ?? ''), style: String(form.get('style') ?? '') || 'standard' };
		if (action === 'workout') { workoutId = id; } else { mealId = id; }
		if (!existing) { error = 'Enable cookies, reload this page, and try again. Your count is below.'; }
		else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) { error = 'This form has expired. Reload the page and try again.'; workoutId = crypto.randomUUID(); mealId = crypto.randomUUID(); }
		else if (action === 'workout') {
			const reps = Number(values.reps);
			if (!/^\d+$/.test(values.reps) || !Number.isInteger(reps) || reps < 1 || reps > 1000 || !['standard', 'twist'].includes(values.style)) {
				error = 'Enter a whole number of situps from 1 to 1000 and choose a workout style.';
			} else {
				await saveCrunchWorkout(env.DB, owner, id, reps, values.style);
				return redirect(`${paths.crunch}?saved=${id}`, cookieHeader);
			}
		} else if (action === 'feed') {
			if (await feedCrunchPet(env.DB, owner, id)) { return redirect(`${paths.crunch}?fed=1`, cookieHeader); }
			error = 'Mochi needs 10 snack points for a meal. Save a workout first.';
		} else { error = 'Choose a workout or a snack from the forms below.'; }
	}
	let notice = '';
	if (url.searchParams.has('saved')) { notice = 'Workout saved. Every situp earns one snack point!'; }
	if (url.searchParams.has('fed')) { notice = 'Yum! Mochi enjoyed a snack. Thank you!'; }
	const [user, history] = await Promise.all([
		sessionUser(request, env),
		existing ? crunchHistory(env.DB, owner) : Promise.resolve({ reps: 0, meals: 0, fed: '', history: [] }),
	]);
	const data = { ...history, nowMs: Date.now(), user, workoutId, mealId, values, error, notice };
	return page(request, data, error ? 422 : 200, cookieHeader);
}
