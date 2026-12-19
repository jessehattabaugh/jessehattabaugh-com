import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';
import { holidays, project } from './model.js';
import { signInLink } from '../../../shared/templates/account.js';

/** @typedef {import('./types.js').LightPost} Post */
/** @typedef {import('./types.js').ModeratedLightPost} ModeratedPost */
/** @typedef {{holiday: string, season: number, lat: number, lon: number, radius: number, history: boolean, zoom: number, view: string, scope: 'county'|'state'|'country', region: string, countryRegion: string, stateRegion: string}} Filters */
/** @typedef {{posts: Post[], filters: Filters, user: {id: string, display_name: string, is_owner: number} | null, today: string, account?: {display_name: string, email_verified?: number} | null, error?: string, notice?: string, values?: Record<string, string>, selected?: Post | null, queue?: ModeratedPost[], standings?: import('./types.js').AwardStandings, circuit?: {posts: Post[], distance: number, duration: number, coordinates: number[][], steps: string[], navigation: string}, routeMessage?: string, truncated?: boolean}} LightsData */

/** @param {Filters} f @param {Record<string, string | number>} [changes] */
export function lightsHref(f, changes = {}) {
	const params = new URLSearchParams({
		holiday: f.holiday,
		season: String(f.season),
		lat: String(f.lat),
		lon: String(f.lon),
		radius: String(f.radius),
		zoom: String(f.zoom),
		view: f.view,
		...(f.history ? { history: '1' } : {}),
		scope: f.scope,
		region: f.region,
		countryRegion: f.countryRegion,
		stateRegion: f.stateRegion,
	});
	for (const [key, value] of Object.entries(changes)) { params.set(key, String(value)); }
	return `${paths.lightsfinder}?${params}`;
}

/** @param {string} chosen */
function holidayOptions(chosen) {
	return html`${chosen.startsWith('custom:') && html`<option selected value="${chosen}">🏮 ${chosen.slice(7)}</option>`}${holidays.map((h) => {
		return html`<option value="${h.id}" ${h.id === chosen && html`selected`}>${h.icon} ${h.name}</option>`;
	})}`;
}

/** Forms carry the same filters as navigation links, including the map center.
 * @param {Filters} filters */
function filterInputs(filters) {
	return html`${[...new URLSearchParams(lightsHref(filters).split('?')[1])].map(([name, value]) => {
		return html`<input type="hidden" name="${name}" value="${value}" />`;
	})}`;
}

/** @param {LightsData} data */
function renderMap(data) {
	const { filters: f } = data;
	const center = project(f.lat, f.lon, f.zoom);
	const left = center.x - 384;
	const top = center.y - 256;
	const tiles = [];
	const wrap = 2 ** f.zoom;
	for (let y = Math.floor(top / 256); y <= Math.floor((top + 512) / 256); y++) {
		for (let x = Math.floor(left / 256); x <= Math.floor((left + 768) / 256); x++) {
			if (y >= 0 && y < wrap) {
				tiles.push(html`<image href="https://tile.openstreetmap.org/${f.zoom}/${((x % wrap) + wrap) % wrap}/${y}.png" x="${x * 256 - left}" y="${y * 256 - top}" width="256" height="256" />`);
			}
		}
	}
	const points = (data.circuit?.coordinates ?? []).map(([lon, lat]) => {
		const p = project(lat, lon, f.zoom);
		return `${p.x - left},${p.y - top}`;
	}).join(' ');
	return html`<lightsfinder-map><section aria-label="Lights map" data-map>
		<form action="${paths.lightsfinder}" method="get" aria-label="Map viewport" data-map-form data-target="#main" hidden>${filterInputs(f)}</form>
		<div data-map-caption>
			<span><span aria-hidden="true">✦</span> Your next little adventure</span>
			<span data-map-busy role="status" hidden>Finding lights…</span>
			<span>${data.posts.length} sightings nearby</span>
		</div>
		<svg viewBox="0 0 768 512" width="768" height="512" aria-label="Street map with holiday light sightings" role="group" tabindex="0">
			<title>Holiday lights near ${f.lat.toFixed(3)}, ${f.lon.toFixed(3)}</title>
			<g data-map-tiles>${tiles}</g>
			<g data-map-features>
				${points && html`<polyline points="${points}" fill="none" stroke="#7433af" stroke-width="5" stroke-linejoin="round" />`}
				<circle cx="384" cy="256" r="10" fill="#fff" stroke="#332445" stroke-width="4" />
				<circle cx="384" cy="256" r="3" fill="#332445" />
				${data.posts.map((p, i) => {
					const xy = project(p.lat, p.lon, f.zoom);
					const world = 256 * wrap;
					const x = xy.x - left + Math.round((center.x - xy.x) / world) * world;
					const y = xy.y - top;
					const predicted = p.season < f.season;
					// Keep nearby pins available when the enhanced viewport is dragged.
					return html`<a href="${lightsHref(f, { post: p.id })}" aria-label="View ${p.title}" data-predicted="${String(predicted)}">
						<title>${p.title} — ${p.address}</title>
						<path d="M${x},${y + 18} l-13,-19 a17,17 0 1,1 26,0 Z" fill="${predicted ? '#fff8e8' : '#593475'}" stroke="#fff" stroke-width="3" />
						<text x="${x}" y="${y - 7}" text-anchor="middle" fill="${predicted ? '#593475' : '#fff'}" font-size="13" font-weight="700">${i + 1}</text>
					</a>`;
				})}
			</g>
		</svg>
		<nav aria-label="Map controls">
			<a href="${lightsHref(f, { zoom: Math.min(16, f.zoom + 1) })}" aria-label="Zoom in">＋</a>
			<a href="${lightsHref(f, { zoom: Math.max(3, f.zoom - 1) })}" aria-label="Zoom out">−</a>
			<a href="${lightsHref(f, { lat: Math.min(85, f.lat + 0.15 * 2 ** (12 - f.zoom)) })}" aria-label="Pan north">↑</a>
			<a href="${lightsHref(f, { lon: (f.lon + 180 - 0.3 * 2 ** (12 - f.zoom) + 360) % 360 - 180 })}" aria-label="Pan west">←</a>
			<a href="${lightsHref(f, { lat: Math.max(-85, f.lat - 0.15 * 2 ** (12 - f.zoom)) })}" aria-label="Pan south">↓</a>
			<a href="${lightsHref(f, { lon: (f.lon + 180 + 0.3 * 2 ** (12 - f.zoom)) % 360 - 180 })}" aria-label="Pan east">→</a>
		</nav>
		<p data-attribution>Map © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Street tiles need an internet connection</p>
	</section></lightsfinder-map>`;
}

/** @param {LightsData} data */
function renderSearchForm(data) {
	const f = data.filters;
	const v = data.values ?? {};
	return html`<search><form action="${paths.lightsfinder}" method="get" aria-label="Find lights" data-target="#main" data-location-form>
		<fieldset><legend>Map filters</legend><div data-fields>
			<div><label for="search-holiday">Holiday</label><select id="search-holiday" name="holiday">${holidayOptions(v.holiday ?? f.holiday)}</select></div>
			<div><label for="search-season">Season</label><input id="search-season" name="season" type="number" inputmode="numeric" min="2000" max="${new Date(data.today).getUTCFullYear() + 1}" value="${v.season ?? f.season}" required /></div>
			<div><label for="search-radius">Within (km)</label><input id="search-radius" name="radius" type="number" inputmode="numeric" min="1" max="100" value="${v.radius ?? f.radius}" required /></div>
		</div>
		<div><label for="search-custom-holiday">Other holiday name (optional)</label><input id="search-custom-holiday" name="customHoliday" maxlength="100" value="${v.customHoliday ?? ''}" placeholder="Use with Other holiday / festival" /></div></fieldset>
		<input type="hidden" name="lat" value="${v.lat ?? f.lat}" />
		<input type="hidden" name="lon" value="${v.lon ?? f.lon}" />
		<input type="hidden" name="zoom" value="${v.zoom ?? f.zoom}" />
		<div data-check><input id="search-history" name="history" type="checkbox" value="1" ${(v.history !== undefined ? v.history === '1' : f.history) && html`checked`} /><label for="search-history">Include likely spots from the last 3 seasons</label></div>
		<button type="submit">Find lights <span aria-hidden="true">↗</span></button>
	</form></search>`;
}

/** @param {Post} p @param {Filters} f @param {boolean} active */
function sightingStatus(p, f, active) {
	if (p.status === 'hidden') { return 'Hidden for review'; }
	if (p.season < f.season) { return `◇ Likely spot · seen in ${p.season}`; }
	if (active) { return '● Lights on'; }
	return '○ Lights taken down / season ended';
}

/** @param {Post} p @param {LightsData} data @param {boolean} [detail] */
function renderCard(p, data, detail = false) {
	const { filters: f, today, user } = data;
	const active = p.status === 'active' && p.ends >= today && p.season === f.season;
	return html`<article aria-label="${p.title}" data-post>
		<img src="${paths.lightsfinder}?photo=${p.photo_id}" alt="${p.title} holiday decorations" width="640" height="420" loading="lazy" />
		<div>
			<p data-eyebrow>${sightingStatus(p, f, active)}</p>
			<h3><a href="${lightsHref(f, { post: p.id })}">${p.title}</a></h3>
			<p>${p.address}</p>
			<p>${p.description}</p>
			<p data-rating><span aria-hidden="true">★</span> ${p.votes ? p.average.toFixed(1) : 'New'} <span>· ${p.votes} ratings · Seen ${p.observed}</span></p>
			${detail && html`
				<p>${p.county} · ${p.state} · ${p.country}</p>
				<p>Expected through ${p.ends}. Public viewing only; do not enter private property.</p>
				<p><a href="https://www.openstreetmap.org/?mlat=${p.lat}&amp;mlon=${p.lon}#map=18/${p.lat}/${p.lon}">Open this location</a></p>
				<lightsfinder-share><button type="button" data-share hidden>Share this sighting</button>
				<p role="status" data-share-status></p></lightsfinder-share>
				${user ? html`
					${active && user.id !== p.user_id && html`<form method="post" action="${lightsHref(f)}" aria-label="Rate ${p.title}">
						<input type="hidden" name="action" value="rate" />
						<input type="hidden" name="id" value="${p.id}" />
						<label for="rate-${p.id}">Your rating</label><select id="rate-${p.id}" name="score">
							${[['5', '5 — Spectacular'], ['4', '4 — Lovely'], ['3', '3 — Nice'], ['2', '2 — A little sparkle'], ['1', '1 — Disappointing']].map(([score, label]) => {
								return html`<option value="${score}" ${(data.values?.score ?? '5') === score && html`selected`}>${label}</option>`;
							})}
						</select>
						<button type="submit">Save rating</button>
					</form>`}
					<form method="post" action="${lightsHref(f)}" aria-label="Report ${p.title}">
						<input type="hidden" name="action" value="report" />
						<input type="hidden" name="id" value="${p.id}" />
						<label for="report-${p.id}">Report reason</label><select id="report-${p.id}" name="reason">
							<option value="gone">Lights have been taken down</option>
							<option value="spam">Spam or inappropriate content</option>
						</select>
						<button type="submit" data-secondary>Send report</button>
					</form>
				` : signInLink({ returnTo: paths.lightsfinder, label: 'Sign in to rate or report' })}
			`}
		</div>
	</article>`;
}

/** @param {LightsData} data */
function renderShareForm(data) {
	const v = data.values ?? {};
	const f = data.filters;
	const unverifiedAccount = Boolean(data.account && !data.account.email_verified);
	let shareAuth;
	if (data.user) { shareAuth = null; }
	else if (unverifiedAccount) {
		shareAuth = html`<p role="status">Confirm your email address on <a href="${paths.profile}?returnTo=${encodeURIComponent(paths.lightsfinder)}">your account</a> before sharing lights.</p>`;
	} else {
		shareAuth = signInLink({ returnTo: paths.lightsfinder, label: 'Sign in to share lights ↗', button: true });
	}
	return html`<section aria-label="Share lights" data-panel>
		<p data-eyebrow>Share a sighting</p>
		<h2>Where did you see the lights?</h2>
		<p>Take a picture from the street. Anyone who visits the map can see the photo, the address and the coordinates.</p>
		${shareAuth ?? html`
			<form method="post" action="${lightsHref(f)}" enctype="multipart/form-data" aria-label="Share a sighting" data-location-form>
				<input type="hidden" name="action" value="publish" />
				${v.photoId && html`
					<input type="hidden" name="photoId" value="${v.photoId}" />
					<img data-preview src="${paths.lightsfinder}?photo=${v.photoId}" alt="Your saved photo, ready to publish" width="320" height="210" />
					<p>Your photo is saved for 24 hours while you finish this form.</p>
				`}
				<lightsfinder-photo-input><div><label for="share-photo">Photo</label><input id="share-photo" type="file" name="photo" accept="image/jpeg,image/png,image/webp" capture="environment" aria-describedby="share-photo-hint"${data.error && html` aria-invalid="true"`} ${!v.photoId && html`required`} /></div></lightsfinder-photo-input>
				<p id="share-photo-hint">JPEG, PNG, or WebP, up to 750 KB. Supported browsers resize camera photos before upload.</p>
				<div><label for="share-title">Display title</label><input id="share-title" name="title" maxlength="100" required value="${v.title ?? ''}" placeholder="The pumpkin house on the corner" /></div>
				<div><label for="share-description">What makes it special?</label><textarea id="share-description" name="description" maxlength="1000" rows="3">${v.description ?? ''}</textarea></div>
				<fieldset><legend>Location</legend>
				<div><label for="share-address">Street address</label><input id="share-address" name="address" maxlength="200" autocomplete="street-address" required value="${v.address ?? ''}" /></div>
				<div data-fields>
					<div><label for="share-county">County / district</label><input id="share-county" name="county" maxlength="100" autocomplete="address-level2" aria-describedby="share-region-hint" required value="${v.county ?? ''}" /></div>
					<div><label for="share-state">State / province</label><input id="share-state" name="state" maxlength="100" autocomplete="address-level1" aria-describedby="share-region-hint" required value="${v.state ?? ''}" /></div>
					<div><label for="share-country">Country</label><input id="share-country" name="country" maxlength="100" autocomplete="country-name" aria-describedby="share-region-hint" required value="${v.country ?? ''}" /></div>
				</div>
				<p id="share-region-hint">Use the same spelling as other sightings nearby so the houses compete for the same awards.</p>
				</fieldset>
				<input name="lat" type="hidden" value="${v.lat ?? f.lat}" />
				<input name="lon" type="hidden" value="${v.lon ?? f.lon}" />
				<p>Use your browser location while at the display, or use the location you selected on the map.</p>
				<lightsfinder-location><button type="button" data-locate hidden>Use my location</button>
				<p role="status" data-location-status></p></lightsfinder-location>
				<fieldset><legend>Holiday &amp; dates</legend>
				<div data-fields>
					<div><label for="share-holiday">Holiday</label><select id="share-holiday" name="holiday">${holidayOptions(v.holiday ?? f.holiday)}</select></div>
					<div><label for="share-season">Season</label><input id="share-season" name="season" type="number" inputmode="numeric" min="2000" max="${new Date(data.today).getUTCFullYear() + 1}" required value="${v.season ?? f.season}" /></div>
				</div>
				<div><label for="share-custom-holiday">Other holiday name (required for Other)</label><input id="share-custom-holiday" name="customHoliday" maxlength="100" value="${v.customHoliday ?? ''}" placeholder="e.g. Diwali or Hanukkah" /></div>
				<div data-fields>
					<div><label for="share-observed">Date seen</label><input id="share-observed" name="observed" type="date" max="${data.today}" required value="${v.observed ?? data.today}" /></div>
					<div><label for="share-ends">Expected last night</label><input id="share-ends" name="ends" type="date" required value="${v.ends ?? ''}" /></div>
				</div>
				</fieldset>
				<div data-check><input id="share-consent" type="checkbox" name="consent" value="yes" required ${v.consent === 'yes' && html`checked`} /><label for="share-consent">I took this photo, may share it, and confirm this is a public viewing location.</label></div>
				<button type="submit">Publish sighting <span aria-hidden="true">✦</span></button>
				<p role="status" data-upload-status></p>
			</form>
		`}
	</section>`;
}

/** @param {LightsData} data */
function renderRouteForm(data) {
	const f = data.filters;
	const v = data.values ?? {};
	return html`<section aria-label="Plan a drive" data-panel>
		<p data-eyebrow>Plan a drive</p>
		<h2>How far do you want to drive?</h2>
		<p>Tell me how much time you have and I’ll try to get you past as many displays as I can and back home again.</p>
		<form action="${paths.lightsfinder}" method="get" aria-label="Plan a lights loop" data-location-form>
			<input type="hidden" name="view" value="route" />
			<input type="hidden" name="plan" value="1" />
			<div><label for="route-holiday">Holiday</label><select id="route-holiday" name="holiday">${holidayOptions(f.holiday)}</select></div>
			<div><label for="route-custom-holiday">Other holiday name (optional)</label><input id="route-custom-holiday" name="customHoliday" maxlength="100" value="${v.customHoliday ?? ''}" /></div>
			<input name="season" type="hidden" value="${f.season}" />
			<input name="lat" type="hidden" value="${v.lat ?? f.lat}" />
			<input name="lon" type="hidden" value="${v.lon ?? f.lon}" />
			<p>Your drive starts at the map center. Use your location or move the map to change it.</p>
			<lightsfinder-location><button type="button" data-locate hidden>Use my location</button>
			<p role="status" data-location-status></p></lightsfinder-location>
			<fieldset><legend>Trip budget</legend><div data-fields>
				<div><label for="route-km">Maximum distance (km)</label><input id="route-km" name="km" type="number" inputmode="numeric" min="1" max="100" required value="${v.km ?? '20'}" /></div>
				<div><label for="route-minutes">Maximum driving time (minutes)</label><input id="route-minutes" name="minutes" type="number" inputmode="numeric" min="5" max="240" required value="${v.minutes ?? '45'}" /></div>
			</div></fieldset>
			<div><label for="route-preference">Which lights should I include?</label><select id="route-preference" name="preference">
				<option value="most" ${v.preference !== 'best' && html`selected`}>As many lights as possible</option>
				<option value="best" ${v.preference === 'best' && html`selected`}>Highest rated lights first</option>
			</select></div>
			<button type="submit">Make my lights loop <span aria-hidden="true">↗</span></button>
		</form>
		<p>I send the coordinates to the public OSRM routing service to plan a loop with up to 8 stops. The estimates include the trip back. Allow extra time for traffic and stops. You might find a shorter route.</p>
	</section>`;
}

/** @param {LightsData} data */
function renderCircuit(data) {
	if (data.routeMessage) { return html`<p role="status">${data.routeMessage}</p>`; }
	const route = data.circuit;
	if (!route) { return html``; }
	return html`<section aria-label="Your lights loop" data-panel>
		<h2>Your lights loop</h2>
		<p data-metrics><strong>${route.posts.length}</strong> light stops · <strong>${(route.distance / 1000).toFixed(1)} km</strong> · <strong>${Math.ceil(route.duration / 60)} min</strong></p>
		<ol>
			${route.posts.map((p) => { return html`<li><a href="${lightsHref(data.filters, { post: p.id })}">${p.title}</a> — ${p.address}</li>`; })}
			<li>Return to your starting point</li>
		</ol>
		<a data-button href="${route.navigation}" target="_blank" rel="noopener noreferrer">Open driving directions <span aria-hidden="true">↗</span><span> (opens in a new tab)</span></a>
		<p>Your navigation app may change the route and distance. Follow posted signs.</p>
		<details>
			<summary>Turn-by-turn road directions</summary>
			<ol>${route.steps.map((s) => { return html`<li>${s}</li>`; })}</ol>
		</details>
	</section>`;
}

/** @param {LightsData} data */
function renderAwards(data) {
	const f = data.filters;
	const v = data.values ?? {};
	const rows = data.standings ?? [];
	const winner = rows.find((p) => { return p.votes >= 3; });
	// Close only after the latest listed display ends; rankings remain transparent about mutable community data.
	const closed = rows.length > 0 && rows.every((p) => { return p.season_end < data.today; }) && f.season < new Date(data.today).getUTCFullYear();
	return html`<section aria-label="Season awards" data-panel>
		<p data-eyebrow>Season awards</p>
		<h2>Who has the best lights?</h2>
		<p>Pick a county, state or country to see how the houses stack up.</p>
		<search><form action="${paths.lightsfinder}" method="get" aria-label="Award region">
			<input type="hidden" name="view" value="awards" />
			<fieldset><legend>Awards filter</legend>
			<div data-fields>
				<div><label for="awards-holiday">Holiday</label><select id="awards-holiday" name="holiday">${holidayOptions(v.holiday ?? f.holiday)}</select></div>
				<div><label for="awards-season">Season</label><input id="awards-season" name="season" type="number" inputmode="numeric" min="2000" max="${new Date(data.today).getUTCFullYear() + 1}" value="${v.season ?? f.season}" required /></div>
				<div><label for="awards-scope">Award scope</label><select id="awards-scope" name="scope">${['county', 'state', 'country'].map((s) => {
					return html`<option value="${s}" ${s === (v.scope ?? f.scope) && html`selected`}>${s}</option>`;
				})}</select></div>
			</div>
			<div><label for="awards-custom-holiday">Other holiday name (optional)</label><input id="awards-custom-holiday" name="customHoliday" maxlength="100" value="${v.customHoliday ?? ''}" /></div>
			<div><label for="awards-region">Region name</label><input id="awards-region" name="region" maxlength="100" required value="${v.region ?? f.region}" placeholder="e.g. King County" /></div>
			<div data-fields>
				<div><label for="awards-country">Country of region (for county/state)</label><input id="awards-country" name="countryRegion" maxlength="100" value="${v.countryRegion ?? f.countryRegion}" /></div>
				<div><label for="awards-state">State of county (for county)</label><input id="awards-state" name="stateRegion" maxlength="100" value="${v.stateRegion ?? f.stateRegion}" /></div>
			</div>
			</fieldset>
			<button type="submit">Show standings <span aria-hidden="true">✦</span></button>
		</form></search>
		${winner ? html`<aside data-award>
			<span aria-hidden="true">🏆</span>
			<p data-eyebrow>${closed ? 'Community season award' : 'Current frontrunner'} · ${f.region} · ${f.season}</p>
			<h3>${winner.address}</h3>
			<p>★ ${winner.average.toFixed(1)} · ${winner.votes} distinct voters</p>
		</aside>` : html`<p>No award yet. An address needs at least 3 distinct voters to qualify.</p>`}
		<p>I group sightings by street address and region. If you rate the same house more than once, I average your ratings into one vote.</p><p>To rank the houses I start each one with five imaginary 3-star votes. That way a single 5-star review doesn’t automatically beat a whole neighborhood’s worth of 4-star reviews. Ties go to the house with more voters, then by address.</p><p>Once the calendar year is over and all the displays have come down, the leader gets the award. People enter their own region names. Late sightings and moderation can still change the results.</p>
		<ol aria-label="Award standings">${rows.map((p) => {
			return html`<li><a href="${lightsHref(f, { view: 'explore', post: p.id })}">${p.address}</a> · ★ ${p.average.toFixed(1)} · ${p.votes} voters · ${p.posts} posts</li>`;
		})}</ol>
	</section>`;
}

/** @param {LightsData} data */
function renderModeration(data) {
	if (!data.user?.is_owner) { return html``; }
	return html`<section aria-label="Moderation queue" data-panel>
		<h2>Moderation queue</h2>
		<p>Review reports and restore, mark taken down, or hide posts. Resolving clears their reports.</p>
		${(data.queue ?? []).map((p) => {
			return html`<article aria-label="Review ${p.title}">
				<h3>${p.title}</h3>
				<img src="${paths.lightsfinder}?photo=${p.photo_id}" alt="${p.title} under review" width="320" height="210" loading="lazy" />
				<p>${p.description}</p>
				<p>${p.address} · ${p.status} · ${p.spam_reports} spam reports · ${p.gone_reports} taken-down reports</p>
				<form action="${paths.lightsfinder}" method="post" aria-label="Moderate ${p.title}">
					<input type="hidden" name="action" value="moderate" />
					<input type="hidden" name="id" value="${p.id}" />
					<label for="moderate-${p.id}">Decision for ${p.title}</label><select id="moderate-${p.id}" name="status">
						<option value="active">Restore</option>
						<option value="gone">Taken down</option>
						<option value="hidden">Hide spam</option>
					</select>
					<button type="submit">Resolve report</button>
				</form>
			</article>`;
		})}
		${data.queue?.length ? html`` : html`<p>No reports waiting.</p>`}
	</section>`;
}

/** @param {LightsData} data @param {{ icon: string }} holiday */
function renderExplorer(data, holiday) {
	const f = data.filters;
	let sightings;
	if (data.selected) {
		sightings = renderCard(data.selected, data, true);
	} else if (data.posts.length) {
		sightings = html`<ol data-sightings>${data.posts.map((p) => { return html`<li>${renderCard(p, data)}</li>`; })}</ol>`;
	} else {
		sightings = html`<div data-empty>
			<span aria-hidden="true">✧</span>
			<h3>No sightings here yet</h3>
			<p>Try a different area or include past seasons to see where people put up lights last year.</p>
			<a data-button href="${lightsHref(f, { view: 'share' })}">Add a sighting</a>
		</div>`;
	}
	const sidebar = f.view === 'route'
		? renderRouteForm(data)
		: html`
			<p data-eyebrow>Search the map</p>
			<h2>Which holiday?</h2>
			${renderSearchForm(data)}
			<aside data-tip>
				<span aria-hidden="true">${holiday.icon}</span>
				<p><strong>Did I miss a house?</strong><br />Take a picture and put it on the map.</p>
				<a href="${lightsHref(f, { view: 'share' })}">Share a sighting ↗</a>
			</aside>
		`;
	return html`
		<div data-explorer><aside>${sidebar}</aside>${renderMap(data)}</div>
		${renderCircuit(data)}
		<section aria-label="Nearby sightings">
			<div data-section-heading>
				<h2>${data.selected ? 'A closer look' : 'Nearby sightings'}</h2>
				<p>Select a sighting to see it on the map.</p>
			</div>
			${data.truncated && html`<p role="status">Showing the first 500 sightings. Narrow your radius to see more.</p>`}
			${sightings}
		</section>
	`;
}

/** Single fragment code path for full documents and enhanced responses. @param {LightsData} data */
export function lightsfinderFragment(data) {
	const f = data.filters;
	const holiday = holidays.find((h) => { return h.id === f.holiday; }) ?? {
		...holidays.at(-1),
		id: f.holiday,
		name: f.holiday.startsWith('custom:') ? f.holiday.slice(7) : 'Other holiday',
		icon: '🏮',
		theme: 'other',
	};
	const decoration = ['halloween', 'christmas'].includes(holiday.id) ? holiday.id : 'default';
	let content;
	if (f.view === 'share') { content = renderShareForm(data); }
	else if (f.view === 'awards') { content = renderAwards(data); }
	else if (f.view === 'moderation') { content = renderModeration(data); }
	else { content = renderExplorer(data, holiday); }
	return html`<article data-lightsfinder data-theme="${holiday.theme}">
		<nav aria-label="Lightsfinder">
			<a href="${paths.lightsfinder}" data-brand><span aria-hidden="true">✦</span> lightsfinder<span>take the scenic route</span></a>
			<div>
				<a href="${lightsHref(f, { view: 'explore' })}" ${f.view === 'explore' && html`aria-current="page"`}>Explore</a>
				<a href="${lightsHref(f, { view: 'route' })}" ${f.view === 'route' && html`aria-current="page"`}>Plan a drive</a>
				<a href="${lightsHref(f, { view: 'awards' })}" ${f.view === 'awards' && html`aria-current="page"`}>Season awards</a>
				<a href="${lightsHref(f, { view: 'share' })}" data-button ${f.view === 'share' && html`aria-current="page"`}><span aria-hidden="true">＋</span> Share lights</a>
			</div>
		</nav>
		<header data-hero>
			<div>
				<p data-eyebrow><span aria-hidden="true">${holiday.icon}</span> ${holiday.name} ${f.season}</p>
				<h1>Lightsfinder</h1>
				<h2>Find holiday decorations<br /><em>near you.</em></h2>
				<p>Start where you are or move the map to a neighborhood you’d like to visit.</p>
				<search><form action="${paths.lightsfinder}" method="get" aria-label="Find decorations near you" data-location-form data-locate-search data-target="#main">
					${filterInputs({ ...f, view: 'explore', zoom: 12 })}
					<lightsfinder-location><button type="button" data-locate hidden>Use my location</button>
					<p role="status" data-location-status>Allow location access when your browser asks, or explore using the map controls.</p></lightsfinder-location>
					<noscript><p>Browser location needs JavaScript. Use the map’s zoom and direction links to choose an area, then search or share there.</p></noscript>
				</form></search>
			</div>
			<div data-illustration aria-hidden="true">
				<span>${holiday.icon}</span>
				<svg viewBox="0 0 360 210">
					<use href="./illustrations.svg#scene" />
					<use href="${`./illustrations.svg#${decoration}`}" />
				</svg>
				<p>I think it’s the next house.</p>
			</div>
		</header>
		${data.error && html`<p id="lightsfinder-error" role="alert">${data.error}</p>`}
		${data.notice && html`<p role="status">${data.notice}</p>`}
		${Boolean(data.user?.is_owner) && html`<p data-account><a href="${lightsHref(f, { view: 'moderation' })}">Review reports</a></p>`}
		${content}
		<footer>
			<p>Stay on public streets. A house that had lights last year might be dark this year.</p>
			<p><a href="${paths.apps}">All apps</a> · <a href="${paths.lightsfinder}">Upcoming holiday</a> · <a href="${paths.lightsfinderDocs}">About Lightsfinder</a></p>
		</footer>
	</article>`;
}

/** @param {LightsData} data */
export function lightsfinder(data) {
	return layout({
		viewTransitions: false,
		title: 'Lightsfinder — Find your next little adventure',
		path: paths.lightsfinder,
		app: 'lightsfinder',
		user: data.account,
		description: 'Find houses with holiday lights, add one to the map or plan a drive past your favorites.',
		// The shared layout owns favicon and touch-icon controls for every app.
		head: html`<link rel="manifest" href="./manifest.webmanifest" /><meta name="theme-color" content="#17121e" /><link rel="stylesheet" href="./styles.css" />`,
		body: lightsfinderFragment(data),
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
