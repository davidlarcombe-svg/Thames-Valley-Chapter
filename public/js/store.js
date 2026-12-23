// Chooses the data store: real Supabase when config.js has keys, otherwise the demo store.
import { createDemoStore } from './store-demo.js';
import { DEMO_FORCED } from './shared.js';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

export async function createStore() {
  const cfg = window.APP_CONFIG || {};
  if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !DEMO_FORCED) {
    await loadScript('vendor/supabase.js');
    const { createSupabaseStore } = await import('./store-supabase.js');
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
    return createSupabaseStore(sb);
  }
  return createDemoStore();
}
