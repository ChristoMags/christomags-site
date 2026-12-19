import { view } from './view.js';
// Site-wide ping notifications: a small script that runs on every page (also on proxied pages, via the shim).
// It listens to the chat stream and shows an in-page popup when someone @mentions you or DMs you. No browser permission needed.
// F = the page's original fetch (captured before the proxy shim patches it).
export const PING_JS = view('popups.js');
