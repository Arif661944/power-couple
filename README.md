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

## 2. Put it online (Netlify Drop, free, ~2 min)

1. Go to https://app.netlify.com/drop
2. Drag the whole `power-couple` folder onto the page.
3. You get a link like `https://something-random.netlify.app`. Make a free account to keep it (and rename it in Site settings if you like).

To update later, open your site in Netlify → **Deploys** → drag the folder again. (After an update, bump `VERSION` in `sw.js` so phones fetch the new files.)

## 3. Install on both iPhones

1. Open the link in **Safari** (not Chrome).
2. Tap **Share** → **Add to Home Screen** → Add.
3. Open it **from the home screen icon** (this matters: the home-screen app has its own storage).

## 4. Pair up

- **You:** pick Player 1 → enter names → **Create a new space** → go to SETUP → **Copy pairing code** → send it to her.
- **Her:** pick Player 2 → enter names → paste the code → **Join with code**.

Done. Her workouts show up on your rival panel, your logs show up on her prescription.

---

## How the game works (full version with sources: Rulebook screen in the app)
- **Weekly stake:** every Monday you each get 70 pts (10/day). Miss your **Daily Minimum** and you lose that day's 10.
- **Daily Minimum:** weekdays = morning check-in + one body quest (workout, strength or 7k steps). Weekends = check-in only.
- **Quests (earn):** Body / Mind / Life, each capped per day so they can't be spammed.
- **Morning check-in:** yesterday's screen time vs allowance (2h weekdays, 3h weekends; under = up to +10, over = −2 per 10 min, max −40), sleep 7–9h +5, phone out of bed +5, bed on time +5.
- **Shop (plan treats):** planned treats cost about half of a slip, weekend prices are lower, every treat has a weekly limit, drinks can only be planned Fri–Sun.
- **Slips (penalties):** log sugar, takeout, unplanned gaming etc. after the fact. They cost double once you're over the weekly limit.
- **Together:** higher weekly score +20; both hit the minimum 5+ days = +30 each.
- **Ranks E→S:** rest tokens, tier-2/3 treats, ×1.1/×1.2 quest multipliers. The habit counter aims for 66 days.

Every number is editable in Settings.

## Files
- `index.html`, `styles.css`, `app.js`: the app
- `store.js`: data + sync (demo mode or Firebase)
- `config.js`: **your Firebase settings go here**
- `sw.js`, `manifest.webmanifest`, icons: make it installable / offline
