// Club settings. The Supabase anon (publishable) key is designed to be public: access is
// controlled by the database rules, not by hiding this key. Leave both blank for demo mode.
window.APP_CONFIG = {
  CLUB_NAME: 'Thames Valley Chapter',
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  // Rider log-ins (attend yes/no, bikes and photos, odometer readings, member levels). Off = road crew only. See js/shared.js.
  RIDER_FEATURES: false,
};
