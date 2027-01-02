import { it } from 'vitest';
import { wholeRun } from './wholeRun';

it('a middling player gets through a whole run with time, Warden and all', () => wholeRun('time'), 90000);
