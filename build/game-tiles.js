/** Authored pattern indices become HTML records during rendering. */
import tilemaps from '../client/games/aether-wing/tilemaps.json' with { type: 'json' };

/** @type {Record<string, {columns: number, rows: number, tiles: number[]}>} */
export const gameTiles = tilemaps;
