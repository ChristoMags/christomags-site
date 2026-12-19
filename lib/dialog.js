import { view } from './view.js';
// Site-styled replacements for the browser's alert / confirm / prompt boxes.
// siteConfirm(msg, {ok, cancel, danger}) -> Promise<boolean>     sitePrompt(msg, default) -> Promise<string|null>
// window.alert is replaced by a non-blocking site box, so any old alert(...) call also looks like part of the site.
export const DIALOG_JS = view('dialog.js');
