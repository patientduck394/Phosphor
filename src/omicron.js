// The Omicron App Builder is private: its code lives here and is only sent to signed in people on the list below.
import { json, authUser } from './lib.js';
import { CSS, JS } from './omicron-bundle.js';

const ALLOWED = ['patientduck394', 'sunnysunshine'];
const ORIGINS = ['https://radii-office.com', 'https://www.radii-office.com'];

async function bundle(x) {
  const origin = x.req.headers.get('origin');
  const cors = ORIGINS.includes(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' } : { vary: 'Origin' };
  const me = await authUser(x.D, x.req);
  if (!me) return json({ error: 'Sign in to Phosphor first!', code: 'signin' }, 401, cors);
  if (!ALLOWED.includes(String(me.username).toLowerCase())) return json({ error: 'The App Builder is in a private beta.', code: 'private' }, 403, cors);
  return json({ css: CSS, js: JS, user: me.username }, 200, Object.assign({ 'cache-control': 'private, no-store' }, cors));
}

export const routes12 = [['GET', /^\/api\/omicron\/bundle$/, bundle, { public: true }]];
