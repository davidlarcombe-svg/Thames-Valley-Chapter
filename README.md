# Thames Valley Chapter ride app

A small web app for a motorcycle club. The club manager posts rides, riders tap **I'm going**, and road captains check everyone in on the day: riders, pillions and guests, with odometer readings. That register, not the sign-up list, is the record of who actually rode. The manager can see rides and miles per person and download the lot as a CSV.

It is plain HTML, CSS and JavaScript (no build step), with Supabase for sign-in and the database, hosted on Netlify.

## Try it now (demo mode)

With `public/config.js` left blank the app runs in **demo mode**: sample rides and riders, saved only in that browser. Use the demo controls at the bottom of the Garage tab to look at the app as a rider, road captain or club manager. Nothing leaves the device.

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

   Do this **before** inviting anyone.
7. **Import the member list.** Export your members from Membermojo as a CSV (it needs a unique *member number*, name and email; mobile, HOG number and HOG expiry are optional) and upload it under Garage → Import members. Run it again whenever the list changes.

## How people join (and why it protects member data)

Nobody can search or browse names to register. A new person signs in with their email, then enters their **member number**. The app links them only if the number *and* the email both match the imported list, and it only ever answers "matched" or "not matched". It never shows anyone's name, number or membership. After 8 wrong attempts in an hour it locks that person out for the hour. Anyone who doesn't match waits for the manager to approve them by hand (useful for people not on the list yet).

Road captains see a rider's **name, mobile number and HOG number and expiry**. Emergency contacts are held separately and only the rider and the club manager can see them.

## Road crew only (no rider accounts)

Rider log-ins are built but switched off on the live site (`RIDER_FEATURES: false` in `public/config.js`). To preview everything in demo mode add `?full=1` to the address (`?full=0` turns it off). To go live: create the Supabase project, run `supabase/schema.sql`, put the URL and publishable key in `config.js`, set `RIDER_FEATURES: true`, then import the Membermojo CSV from **Members** in the manager's area.

**What the rider phase adds:** members sign in by email code and say going / can't make it for rides up to 12 months ahead; keep bikes with a photo and dated odometer readings (a 4-monthly round is collected for the club manager); road captains see who said they're going, tick people off, add members from the imported list, add guests and pillions, and see emergency contacts for anyone checked in; finishing a ride locks the register and stores the miles. The manager gets ride summaries, an Excel export (Rides, Attendance, Incidents sheets), the odometer round report, CSV imports of members (Membermojo columns) and rides, and sets levels: Member, Committee, Road captain, Committee + Road captain. Committee can only add or remove Road captain.

**Head road captain:** a level set by the club manager. They are road crew and also get Ride summaries: finished rides show as **New** until they (or the manager) tap **Mark as reviewed**, and they can download any rides to Excel (tick rides, tick the last 6, tick the new ones, or download one ride from its page). An email to the head road captain when a ride is finished is planned once Supabase is set up.

Riders do not have to sign in. A road captain taps **Add rider**, types two letters of a name or a member number, and picks the person from the imported Membermojo list. The list shows name, member number and HOG number/expiry only (no mobile or email). The mobile appears on the rider card once the person is checked in to that ride. Check-ins are stored against the member number, so reports stay accurate. If the same person later signs up for an account, they are matched by member number and never counted twice. Guests who are not on the list are added by name.

## Who can do what

| | Rider | Road captain | Club manager |
|---|---|---|---|
| See published rides, say "I'm going" (with a pillion if wanted) | yes | yes | yes |
| Manage own bikes, regular passenger and details | yes | yes | yes |
| Check riders, pillions and guests in; enter odometer readings; close the register | no | yes | yes |
| See a rider's mobile, HOG number and expiry | own only | yes | yes |
| See a rider's emergency contact | own only | no | yes |
| Post, edit, cancel rides; approve members; set roles | no | no | yes |
| Import the member list; attendance report and CSV downloads | no | no | yes |

These rules are enforced in the database (row level security), not just hidden in the screens.

## Deploy

Netlify publishes the `public` folder (see `netlify.toml`); there is no build command. Connect this repo in Netlify (Add new project → Import from Git) and every push to `main` goes live.

## Files

- `public/` the site: `index.html`, `styles.css`, `config.js`, `js/` (screens in `views.js`, routing in `app.js`, data in `store-demo.js` and `store-supabase.js`), `vendor/supabase.js` (supabase-js, vendored so the site has no runtime CDN dependency)
- `supabase/schema.sql` database tables, rules and helper functions
- `public/js/csv.js` reads the Membermojo CSV and writes the report CSVs
