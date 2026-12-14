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
3. ✅ Done: the key is in `public/config.js` as `FIREBASE_VAPID_KEY`.

**b) A service account (lets the server read your space and send pushes)**
1. Firebase console → ⚙ **Project settings** → **Service accounts** → **Generate new private key** → a `.json` file downloads. **Keep it private, don't send it to anyone (including Claude).**
2. Open the file in a text editor.
3. Netlify → your site → **Site configuration → Environment variables → Add a variable**, add two:
   - `FIREBASE_CLIENT_EMAIL` = the `client_email` value (looks like `firebase-adminsdk-…@coupleapp-ae6f2.iam.gserviceaccount.com`)
   - `FIREBASE_PRIVATE_KEY` = the whole `private_key` value, from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----\n`
4. Netlify → **Deploys** → **Trigger deploy → Deploy site** (so the functions pick up the variables).

**Then on each iPhone:** open the app from the home screen icon → Settings → **Turn on notifications on this phone** → Allow.
- Reminders: 10:00 check-in, 21:00 if nothing logged today, Sunday 19:00 weekly review.
- Partner alerts: when the other one logs a quest, a slip or a treat, leaves a line, adds a quest or unlocks an achievement.

**Automatic steps:** Settings → *Automatic steps* shows the exact iPhone Shortcut to build (Find Health Samples → Calculate Statistics → Get Contents of URL), with your personal URL and code filled in.

**Widget:** iPhone doesn't allow widgets for web apps, so install the free **Scriptable** app, then Settings → *Home screen widget* → **Copy widget script**, paste it into a new Scriptable script, and add a Scriptable widget to the home screen. The app icon also shows a badge number for what's left of today's minimum.

---

## How the game works (sources: "How the points work" in Settings)
- **Home:** the versus panel (this week's scores), your rank, and all your quests. Tap a quest when it's done.
- **Quests:** Body, Mind, Self-care (brush teeth, skincare, make the bed), Home (clean, dishes, laundry, cook). Each has a daily limit.
- **Check-in:** tap yesterday's screen time and hours slept, plus two yes/no taps. Up to +25.
- **Slips:** tap sugar, takeout, drinks etc. when they happened unplanned. Planning them in the shop is about half the price.
- **Versus:** weekly scores reset Monday; the winner gets +20.
- **Ranks E→S:** higher quest points, bigger treats, stricter screen allowance. **Achievements** pay XP once.
- **Weekly review:** WEEK tab → Review.
- The only thing you can change is adding quests (Settings → Add a quest).

## Files
- `public/`: the app (`index.html`, `styles.css`, `app.js`, `logic.js` = game rules, `store.js` = data/sync, `config.js` = Firebase settings, `sw.js` = offline + push)
- `netlify/functions/`: `notify` (partner alerts), `reminders` (hourly), `steps` (iPhone Shortcut), `summary` (widget)
- `netlify.toml`, `package.json`: tell Netlify to publish `public/` and run the functions
