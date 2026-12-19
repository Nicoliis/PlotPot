/**
 * PlotPot — Supabase configuration
 *
 * 1. Create a free project at https://supabase.com
 * 2. Go to Project Settings → API
 * 3. Copy "Project URL" and "anon public" key into the values below
 * 4. Run supabase.sql in the SQL editor to create the tables and RLS policies
 */
const NICOTOLS_REMOTE = {
  supabaseUrl:  'https://kyosyytidfvikxtnhumc.supabase.co',   // e.g. https://xxxx.supabase.co
  supabaseKey:  'sb_publishable_aT-tuvYjm6SwOfcSZSjfUw_rTOCSIpg',
};

/* Nuevo (rama folio-ideas): entorno de pruebas local.
 * Served from localhost, the app talks to the Supabase that `npx supabase start`
 * runs in Docker (see NOVEDADES.md), so local testing never writes to the real
 * database. The key below is the CLI's fixed demo key for that local stack -
 * public by design, the same on every machine.
 * To hit the real database from localhost anyway:
 *   localStorage.setItem('pp:db', 'remote')   (and reload)
 */
const NICOTOLS_LOCAL = {
  supabaseUrl:  'http://127.0.0.1:54321',
  supabaseKey:  'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
};

const NICOTOLS_IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname)
  && (() => { try { return localStorage.getItem('pp:db') !== 'remote'; } catch { return true; } })();

const NICOTOLS_CONFIG = NICOTOLS_IS_LOCAL ? NICOTOLS_LOCAL : NICOTOLS_REMOTE;

window.NICOTOLS_CONFIG = NICOTOLS_CONFIG;
