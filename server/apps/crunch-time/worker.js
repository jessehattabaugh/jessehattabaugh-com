import { render } from '../../../shared/html.js';
import { paths } from '../../../shared/routes.js';
import { crunchTime, crunchFragment } from './templates.js';
import { crunchHistory, saveCrunchWorkout, feedCrunchPet } from './data.js';
import { createSession, verifySession, getSessionUser } from '../../auth/session.js';
import { getUserById } from '../../data/accounts.js';
import { readForm } from '../../http/request.js';

const COOKIE = '__Host-crunch';
/** @param {Request} request @param {import('../../types.js').Env} env */
export async function handleCrunchTime(request, env) {
	const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-crunch=([^;]+)/)?.[1];
	const existing = cookie ? await verifySession(env.SESSION_SECRET, cookie) : null;
	const owner = existing ?? crypto.randomUUID();
	const signed = await createSession(env.SESSION_SECRET, owner);
	const headers = { 'Content-Type': 'text/html;charset=utf-8', Vary: 'X-Fragment', 'Set-Cookie': `${COOKIE}=${signed}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` };
	let workoutId = crypto.randomUUID();
	let mealId = crypto.randomUUID();
	let values = { reps: '', style: 'standard' };
	let error = '';
	if (request.method === 'POST') {
		const form = await readForm(request, 8192);
		const action = String(form.get('action') ?? '');
		const id = String(form.get('id') ?? '');
		values = { reps: String(form.get('reps') ?? ''), style: String(form.get('style') ?? '') };
		if (action === 'workout') { workoutId = id; } else { mealId = id; }
		if (!existing) { error = 'Enable cookies, reload this page, and try again. Your count is below.'; }
		else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) { error = 'This form has expired. Reload the page and try again.'; workoutId = crypto.randomUUID(); mealId = crypto.randomUUID(); }
		else if (action === 'workout') {
			const reps = Number(values.reps);
			if (!/^\d+$/.test(values.reps) || !Number.isInteger(reps) || reps < 1 || reps > 1000 || !['standard', 'twist'].includes(values.style)) {
				error = 'Enter a whole number of situps from 1 to 1000 and choose a workout style.';
			} else {
				await saveCrunchWorkout(env.DB, owner, id, reps, values.style);
				return new Response(null, { status: 303, headers: { ...headers, Location: `${paths.crunch}?saved=${id}` } });
			}
		} else if (action === 'feed') {
			if (await feedCrunchPet(env.DB, owner, id)) { return new Response(null, { status: 303, headers: { ...headers, Location: `${paths.crunch}?fed=1` } }); }
			error = 'Mochi needs 10 snack points for a meal. Save a workout first.';
		} else { error = 'Choose a workout or a snack from the forms below.'; }
	}
	const url = new URL(request.url);
	let notice = '';
	if (url.searchParams.has('saved')) { notice = 'Workout saved. Every situp earns one snack point!'; }
	if (url.searchParams.has('fed')) { notice = 'Yum! Mochi enjoyed a snack. Thank you!'; }
	const userId = await getSessionUser(request, env.SESSION_SECRET);
	const [user, history] = await Promise.all([
		userId ? getUserById(env.DB, userId) : Promise.resolve(null),
		existing ? crunchHistory(env.DB, owner) : Promise.resolve({ reps: 0, meals: 0, fed: '', history: [] }),
	]);
	const data = { ...history, user, workoutId, mealId, values, error, notice };
	return new Response(render(request.headers.get('X-Fragment') === 'true' ? crunchFragment(data) : crunchTime(data)), { status: error ? 422 : 200, headers });
}
