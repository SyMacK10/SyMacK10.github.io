/**
 * Every sound, as data URLs: inside a script they work wherever the page is hosted.
 * Import this on demand, so that it loads as one file of its own.
 */
const found = import.meta.glob<string>('./files/*.mp3', { query: '?inline', import: 'default', eager: true });

export const FILES = Object.entries(found).map(([path, url]) => ({ name: path.slice('./files/'.length, -'.mp3'.length), url }));
