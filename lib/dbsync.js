// Account saves for games that keep their progress in a browser database (IndexedDB), with no export of their own.
// Each game page lives on the second address, so it cannot call your account. Instead:
//   restore page  (game address)  asks the wrapper page for your saved copy and puts it in the browser's database, then starts the game
//   game page     (game address)  looks for changes every 30 s (and when you leave the tab) and hands them to the wrapper
//   wrapper page  (main address)  talks to the account (/api/save/<game>/Data.bin) and passes the data back and forth with postMessage
import { view } from './view.js';

// dbs: which of the game's databases hold its progress (a regular expression on the database name; the games' downloaded
// files are kept in other databases and are left alone)
export const DB_GAMES = {
  'terraria': { dbs: '^/libsdl' },       // the Terraria web port keeps players and worlds in the IDBFS database mounted at /libsdl
  'bloons-td-6': { dbs: '^/idbfs' },     // Unity WebGL keeps its persistent data in the IDBFS database /idbfs
};
export const DB_FILE = 'Data.bin';
const vars = (game, main) => ({ gameJs: JSON.stringify(game), mainJs: JSON.stringify(main || ''), patJs: JSON.stringify(DB_GAMES[game].dbs) });
export const dbLoaderPage = (game, main) => view('dbsync-loader.html', vars(game, main));
export const dbGameScript = (game, main) => '<script>' + view('dbsync-game.js', vars(game, main)) + '</script>';
export const dbWrapperScript = (game, content) => '<script>' + view('dbsync-wrapper.js', { gameJs: JSON.stringify(game), contentJs: JSON.stringify(content || '') }) + '</script>';
