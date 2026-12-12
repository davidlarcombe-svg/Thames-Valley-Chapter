# Thames Valley Chapter ride app

A small web app for a motorcycle club. The club manager posts rides, riders tap **I'm going**, and ride captains check riders in on the day. Riders keep their bikes and number plates in their own garage. Attendance is saved.

It is plain HTML, CSS and JavaScript (no build step), with Supabase for sign-in and the database, hosted on Netlify.

## Try it now (demo mode)

With `public/config.js` left blank the app runs in **demo mode**: sample rides and riders, saved only in that browser. Use the demo controls at the bottom of the Garage tab to look at the app as a rider, ride captain or club manager. Nothing leaves the device.

Run it locally with any static server, for example `cd public && python3 -m http.server 8000`.

## Go live with real sign-in

1. **Supabase project.** Create one at supabase.com.
2. **Database.** Open SQL Editor, paste all of `supabase/schema.sql` and run it. It creates the tables and the access rules (who can see and change what).
3. **Sign-in.** Authentication → URL Configuration: set *Site URL* to the live address and add it (and `http://localhost:8000`) under *Redirect URLs*.
4. **Email code.** Authentication → Email Templates → *Magic Link*: make sure the body also shows `{{ .Token }}` so riders can type a 6-digit code as well as tap the link. Supabase's built-in email sender is limited to a few messages an hour, so connect a proper SMTP sender (Resend, Brevo, etc.) before real use.
5. **Keys.** Project Settings → API. Put the project URL and the *anon / publishable* key in `public/config.js`. That key is meant to be public; the database rules protect the data. Never put the `service_role` key anywhere in this repo.
6. **Make yourself manager.** Open the live site, sign up with your email, then run this in the SQL Editor:

   ```sql
   update public.profiles set role = 'manager', approved = true
   where id = (select id from auth.users where email = 'you@example.com');
   ```

   Do this **before** inviting anyone. After that, new sign-ups wait on the *Members* screen until the manager approves them and can promote people to ride captain.

## Who can do what

| | Rider | Ride captain | Club manager |
|---|---|---|---|
| See published rides, say "I'm going" | yes | yes | yes |
| Manage own bikes and details | yes | yes | yes |
| Check riders in, add walk-ups, close the register | no | yes | yes |
| See riders' phone and emergency contact | own only | yes | yes |
| Post, edit, cancel rides; approve members; set roles | no | no | yes |

These rules are enforced in the database (row level security), not just hidden in the screens.

## Deploy

Netlify publishes the `public` folder (see `netlify.toml`); there is no build command. Connect this repo in Netlify (Add new project → Import from Git) and every push to `main` goes live.

## Files

- `public/` the site: `index.html`, `styles.css`, `config.js`, `js/` (screens in `views.js`, routing in `app.js`, data in `store-demo.js` and `store-supabase.js`), `vendor/supabase.js` (supabase-js, vendored so the site has no runtime CDN dependency)
- `supabase/schema.sql` database tables, rules and helper functions
