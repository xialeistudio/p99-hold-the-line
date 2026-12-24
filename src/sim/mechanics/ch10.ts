import type { Mechanic } from '../mechanic';
import { aigateway } from './aigateway';
import { inference } from './inference';
import { modelroute } from './modelroute';
import { semcache } from './semcache';

/**
 * Chapter 10 mechanics, in hook order. Registered in ./index.ts.
 * inference before modelroute: a small model's answer is judged after its latency is known.
 */
export const CH10_MECHANICS: readonly Mechanic[] = [aigateway, inference, modelroute, semcache];
