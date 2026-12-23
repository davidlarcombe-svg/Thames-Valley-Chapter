// Club settings. The Supabase anon (publishable) key is designed to be public: access is
// controlled by the database rules, not by hiding this key. Leave both blank for demo mode.
window.APP_CONFIG = {
  CLUB_NAME: 'Thames Valley Chapter',
  SUPABASE_URL: 'https://bhurfbzdwezhmpdxxzol.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_tHXZsUqPS51rOe4om558rA_m_QYEsOb',
  // Rider log-ins (attend yes/no, bikes and photos, odometer readings, member levels). Off = road crew only. See js/shared.js.
  RIDER_FEATURES: true,
};
