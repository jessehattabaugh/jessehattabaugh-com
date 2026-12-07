/** Data contracts shared by server queries and build/server templates. */
/** @typedef {{id: string, user_id: string, photo_id: string, title: string, description: string, address: string, address_key: string, county: string, state: string, country: string, lat: number, lon: number, holiday: string, season: number, observed: string, ends: string, status: string, created_at: string, average: number, votes: number}} LightPost */
/** @typedef {LightPost & {reports: number, spam_reports: number, gone_reports: number}} ModeratedLightPost */
/** @typedef {Array<{address_key: string, address: string, title: string, id: string, posts: number, ends: string, season_end: string, average: number, votes: number, merit: number}>} AwardStandings */
export {};
