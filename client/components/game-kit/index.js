import { GameScreen, GameLayer, GameSprite, GameTilemap } from './game-layer.js';
import { GameScene, GameFlow, GameMenu, GameModal } from './game-navigation.js';
import { GameWorld, GameStage, GamePalette, GameTileset, GameTile } from './world.js';
import { GameInput } from './game-input.js';

export {
	GameScreen, GameLayer, GameSprite, GameTilemap,
	GameScene, GameFlow, GameMenu, GameModal,
	GameWorld, GameStage, GamePalette, GameTileset, GameTile,
	GameInput,
};

if (!customElements.get('game-screen')) {
	customElements.define('game-screen', GameScreen);
}
if (!customElements.get('game-layer')) {
	customElements.define('game-layer', GameLayer);
}
if (!customElements.get('game-sprite')) {
	customElements.define('game-sprite', GameSprite);
}
if (!customElements.get('game-tilemap')) {
	customElements.define('game-tilemap', GameTilemap);
}
if (!customElements.get('game-world')) {
	customElements.define('game-world', GameWorld);
}
if (!customElements.get('game-stage')) {
	customElements.define('game-stage', GameStage);
}
if (!customElements.get('game-palette')) {
	customElements.define('game-palette', GamePalette);
}
if (!customElements.get('game-tileset')) {
	customElements.define('game-tileset', GameTileset);
}
if (!customElements.get('game-tile')) {
	customElements.define('game-tile', GameTile);
}
if (!customElements.get('game-input')) {
	customElements.define('game-input', GameInput);
}
if (!customElements.get('game-flow')) {
	customElements.define('game-flow', GameFlow);
}
if (!customElements.get('game-scene')) {
	customElements.define('game-scene', GameScene);
}
if (!customElements.get('game-menu')) {
	customElements.define('game-menu', GameMenu);
}
if (!customElements.get('game-modal')) {
	customElements.define('game-modal', GameModal);
}
