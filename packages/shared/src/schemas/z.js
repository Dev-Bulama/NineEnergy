import { z } from 'zod';

// Our CSP forbids eval; zod's JIT would try `new Function` and log a CSP violation before
// falling back. jitless mode skips the attempt everywhere (browser, API, mobile).
z.config({ jitless: true });

export { z };
