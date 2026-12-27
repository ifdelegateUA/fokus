// Реєстрація за одноразовим запрошенням. Публічна реєстрація в Supabase для цього не потрібна.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGIN = 'https://ifdelegateua.github.io';
const DOMAIN = '@ifdelegateua.github.io';
const headers = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'POST',
  'Content-Type': 'application/json',
};
const reply = (status: number, error = '') => new Response(JSON.stringify(error ? { error } : { ok: true }), { status, headers });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, 'method');
  try {
    const body = await req.json().catch(() => null);
    const { code, login, password } = body ?? {};
    if (typeof code !== 'string' || !/^[\w-]{20,64}$/.test(code)) return reply(403, 'invite');
    if (typeof login !== 'string' || !/^[a-z0-9][a-z0-9_-]{2,29}$/.test(login)) return reply(400, 'login');
    if (typeof password !== 'string' || password.length < 8 || new TextEncoder().encode(password).length > 72) return reply(400, 'password');

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');

    // Одним запитом перевіряємо й займаємо запрошення, щоб двоє не скористалися ним одночасно.
    const claim = await db.from('invites').update({ used_at: new Date().toISOString() })
      .eq('code_hash', hash).is('used_at', null).gt('expires_at', new Date().toISOString()).select('code_hash');
    if (claim.error) throw claim.error;
    if (!claim.data.length) return reply(403, 'invite');

    const made = await db.auth.admin.createUser({ email: login + DOMAIN, password, email_confirm: true });
    if (!made.error) return reply(200);

    // Акаунт не створено, тож запрошення знову вільне.
    const freed = await db.from('invites').update({ used_at: null }).eq('code_hash', hash);
    if (freed.error) console.error('release', freed.error.message);
    if (made.error.code === 'email_exists') return reply(409, 'taken');
    if (made.error.code === 'weak_password') return reply(400, 'password');
    throw made.error;
  } catch (e) {
    console.error('join', e instanceof Error ? e.message : (e as { message?: string })?.message);
    return reply(500, 'server');
  }
});
