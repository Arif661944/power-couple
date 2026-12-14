# Power Couple: setup guide

A points app for two: earn points for habits, spend them on treats.
Player 1 gets the **Training Arc** look (dark manga), Player 2 gets **The Apothecary** look.
Both phones share the same points.

It's a web app you add to your iPhone home screen. No App Store, no Mac, no fee.

---

## 1. Turn on syncing (Firebase, free, ~10 min)

Without this the app runs in **demo mode**: it works, but data stays on one phone.

1. Go to https://console.firebase.google.com and sign in with a Google account.
2. **Create a project** (any name, e.g. `power-couple`). You can turn Google Analytics off.
3. On the project home page, click the **web icon `</>`** to add a web app. Give it a name, skip hosting, click **Register app**.
4. ✅ **Done.** Your project is `coupleapp-ae6f2`, and its config is already filled into `config.js` in the latest `power-couple.zip`:
   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "AIzaSyDXITbUgepC-oawmNFHJGyTS8X6DW7GsUQ",
     authDomain: "coupleapp-ae6f2.firebaseapp.com",
     projectId: "coupleapp-ae6f2",
     storageBucket: "coupleapp-ae6f2.firebasestorage.app",
     messagingSenderId: "864847689769",
     appId: "1:864847689769:web:58448bdf57331e8c9ec438",
     measurementId: "G-LEGYPFGL2E"
   };
   ```
   (A Firebase web config isn't a password. It only identifies the project; the security rules in step 7 protect the data.)
5. Left menu → **Build → Authentication** → Get started → **Sign-in method** → enable **Anonymous** → Save.
6. Left menu → **Build → Firestore Database** → Create database → choose a location (e.g. `eur3` / europe-west) → start in **production mode**.
7. In Firestore, open the **Rules** tab, replace everything with this, and click **Publish**:
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{db}/documents {
       match /couples/{code} {
         allow read, write: if request.auth != null && code.size() >= 12;
         match /entries/{entry} {
           allow read, write: if request.auth != null && code.size() >= 12;
         }
       }
     }
   }
   ```
   Your data is protected by your private 16-character pairing code. Only share it with each other.

## 2. Put it online (Netlify + GitHub) ✅ done

The code lives in the GitHub repo `Arif661944/power-couple` and Netlify publishes it at
https://teal-pithivier-b984e8.netlify.app. Every push to `main` redeploys automatically
(`netlify.toml` tells Netlify to publish `public/` and run the functions).
Site visibility must be **Public** (Project configuration → General → Visitor access).

## 3. Install on both iPhones

1. Open the link in **Safari** (not Chrome).
2. Tap **Share** → **Add to Home Screen** → Add.
3. Open it **from the home screen icon** (this matters: the home-screen app has its own storage).

## 4. Pair up

- **You:** pick Player 1 → enter names → **Create a new space** → go to SETUP → **Copy pairing code** → send it to her.
- **Her:** pick Player 2 → enter names → paste the code → **Join with code**.

Done. Her workouts show up on your rival panel, your logs show up on her prescription.

---

## 5. Notifications, automatic steps & widget (one-time server setup)

The app runs small server functions on Netlify (in `netlify/functions/`). They need two things:

**a) A web push key (for notifications)**
1. Firebase console → ⚙ **Project settings** → **Cloud Messaging** tab.
2. Under **Web Push certificates** click **Generate key pair**.
3. Copy the long key and send it to Claude (it's public, not a secret). It goes into `public/config.js` as `FIREBASE_VAPID_KEY`.

**b) A service account (lets the server read your space and send pushes)**
1. Firebase console → ⚙ **Project settings** → **Service accounts** → **Generate new private key** → a `.json` file downloads. **Keep it private, don't send it to anyone (including Claude).**
2. Open the file in a text editor.
3. Netlify → your site → **Site configuration → Environment variables → Add a variable**, add two:
   - `FIREBASE_CLIENT_EMAIL` = the `client_email` value (looks like `firebase-adminsdk-…@coupleapp-ae6f2.iam.gserviceaccount.com`)
   - `FIREBASE_PRIVATE_KEY` = the whole `private_key` value, from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----\n`
4. Netlify → **Deploys** → **Trigger deploy → Deploy site** (so the functions pick up the variables).

**Then on each iPhone:** open the app from the home screen icon → Settings → **Turn on notifications on this phone** → Allow.
- Reminders: 10:00 check-in, 11:00 "yesterday's check-in closes at noon", 21:00 Daily Minimum, Sunday 19:00 review & plans.
- Partner alerts: when the other one logs a quest, a slip, a planned treat, adds to the pot, leaves a line or unlocks an achievement.

**Automatic steps:** Settings → *Automatic steps* shows the exact iPhone Shortcut to build (Find Health Samples → Calculate Statistics → Get Contents of URL), with your personal URL and code filled in.

**Widget:** iPhone doesn't allow widgets for web apps, so install the free **Scriptable** app, then Settings → *Home screen widget* → **Copy widget script**, paste it into a new Scriptable script, and add a Scriptable widget to the home screen. The app icon also shows a badge number for what's left of today's minimum.

---

## How the game works (full version with sources: Rulebook screen in the app)
- **Weekly stake:** every Monday you each get 70 pts (10/day). Miss your **Daily Minimum** and you lose that day's 10.
- **Daily Minimum:** weekdays = check-in + one body quest (cardio, strength or 7k steps). Weekends = check-in only. Missed a check-in? Fill in yesterday until 12:00.
- **Exercise in minutes:** 30 moderate min = 20 pts, vigorous counts double (max 40/session). Strength = 20 for a 20+ min session. Hitting the weekly active goal (150 min, rising with rank) = +25.
- **Check-in:** screen time vs allowance (shrinks with rank), sleep 7–9h, phone out of bed, bed on time.
- **If-then plans:** up to 5 a week ("If it's 7:30 on a weekday, then I run"). Each kept plan +5.
- **Shop & slips:** planned treats cost about half of a slip, weekend prices are lower, weekly limits, slips past the limit cost double.
- **Together:** weekly winner +20; both hit the minimum 5+ days = +30 each; a new **couple challenge** every week puts +80 in the shared **visit pot** (you can add points too, and claim the reward when it's full).
- **Sunday review:** WEEK tab → Review: both of your stats, a day chart, and suggestions (one tap to apply).
- **Ranks E→S:** rest tokens, bigger treats, ×1.1/×1.2 quests, and goals get gradually harder (can be turned off).
- **Achievements:** 20 badges, each pays XP once. The habit counter aims for 66 days.

Every number is editable in Settings.

## Files
- `public/`: the app (`index.html`, `styles.css`, `app.js`, `logic.js` = game rules, `store.js` = data/sync, `config.js` = Firebase settings, `sw.js` = offline + push)
- `netlify/functions/`: `notify` (partner alerts), `reminders` (hourly), `steps` (iPhone Shortcut), `summary` (widget)
- `netlify.toml`, `package.json`: tell Netlify to publish `public/` and run the functions
