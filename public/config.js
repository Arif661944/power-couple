// Power Couple: sync settings
//
// Leave FIREBASE_CONFIG as null to run in DEMO MODE: everything works,
// but data is saved only on this one phone (no syncing with your partner).
//
// To sync between both phones, create a free Firebase project (see README.md)
// and paste the config object Firebase gives you, like this:
//
// window.FIREBASE_CONFIG = {
//   apiKey: "AIza...",
//   authDomain: "your-project.firebaseapp.com",
//   projectId: "your-project",
//   storageBucket: "your-project.appspot.com",
//   messagingSenderId: "1234567890",
//   appId: "1:1234567890:web:abc123"
// };

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDXITbUgepC-oawmNFHJGyTS8X6DW7GsUQ",
  authDomain: "coupleapp-ae6f2.firebaseapp.com",
  projectId: "coupleapp-ae6f2",
  storageBucket: "coupleapp-ae6f2.firebasestorage.app",
  messagingSenderId: "864847689769",
  appId: "1:864847689769:web:58448bdf57331e8c9ec438",
  measurementId: "G-LEGYPFGL2E"
};

// Web push key (public). Firebase console → Project settings → Cloud Messaging →
// Web Push certificates → Generate key pair → copy the "Key pair" value here.
window.FIREBASE_VAPID_KEY = 'BDtBQSrc4bhWJKnIxrlN4wpfMfPdoDRAK7Bm9mYjMPQ16_OG46JRSEWQdYJiDnI4ZALhDkz8amM4SZ1jIhA5Tgc';
