import { createWorker } from './handlers.js';

export { PlaneHub } from './handlers.js';

// One handler per isolate, so the in-memory cache and geocode limiter persist
// between requests handled by the same isolate.
const worker = createWorker();

export default {
  fetch(request, env, ctx) {
    return worker(request, env, ctx);
  },
};
