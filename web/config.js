// Relay base URL for a hosted copy of the board (no trailing slash).
// The repo ships with this empty, so index.html uses app.py's own state.json instead.
// A hosted deployment sets it here, or a host package sets window.BOARD_HOST before the board loads.
window.BOARD_RELAY='';
