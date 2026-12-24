// Club settings. The Supabase anon (publishable) key is designed to be public: access is
// controlled by the database rules, not by hiding this key. Leave both blank for demo mode.
window.APP_CONFIG = {
  CLUB_NAME: 'Thames Valley Chapter',
  SUPABASE_URL: 'https://koxaqpqxjgyenvmjwgdt.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_MhbvDbdxnI7Xwpab0ZymMw_U2x-huBL',
  // Rider log-ins (attend yes/no, bikes and photos, odometer readings, member levels). Off = road crew only. See js/shared.js.
  RIDER_FEATURES: true,
  // Turn on once the sign-in email includes a code (needs the club's own email sender in Supabase).
  SIGNIN_CODE: false,
  // Turn on once the email sender (Resend) and the send function are set up.
  EMAIL_READY: false,
};
