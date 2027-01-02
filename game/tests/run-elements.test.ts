import { it } from 'vitest';
import { wholeRun } from './wholeRun';

it('a middling player gets through a whole run with elements, Warden and all', () => wholeRun('elements'), 90000);
