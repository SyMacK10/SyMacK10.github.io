import type { LevelDef } from '../world/LevelDef';
import { layOutLoop } from './loop';
import { layOutRailyard } from './railyard';
import { layOutRiver } from './river';
import { layOutUnderground } from './underground';

/** Where a day in the city can lead, by name. Each is the same every day. */
export const PLACES: Record<string, { name: string; layOut: () => LevelDef }> = {
  downtown: { name: 'Downtown', layOut: layOutLoop },
  underground: { name: 'The underground', layOut: layOutUnderground },
  railyard: { name: 'The rail yard', layOut: layOutRailyard },
  river: { name: 'The bridges', layOut: layOutRiver },
};
/** And where it begins. */
export const FIRST = 'downtown';
