/**
 * TrackYourTution Worker. Serves the API under /api; static files (the React app) are served by
 * Workers static assets. Layers, outermost first:
 * security headers → body size limit → CSRF guard → today → [session] → zod-validated handler.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from './env';
import { ApiError } from './lib/errors';
import { csrfGuard, handleError, requireSession, securityHeaders, withToday } from './middleware';
import { api } from './routes/api';
import { authRoutes } from './routes/auth';

const app = new Hono<AppEnv>();

app.use('/api/*', securityHeaders);
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 1_100_000, // the CSV import is the largest body (≤ 1 MB)
    onError: () => {
      throw new ApiError(413, 'too_large', 'That request is too large');
    },
  }),
);
app.use('/api/*', csrfGuard);
app.use('/api/*', withToday);

app.route('/api/auth', authRoutes);

app.use('/api/*', requireSession);
app.route('/api', api);

app.all('/api/*', () => {
  throw new ApiError(404, 'not_found', 'No such API route');
});

app.onError(handleError);

export default app;
