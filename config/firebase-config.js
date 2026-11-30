(() => {
  // Replace these values with your actual Firebase Realtime Database project config
  const firebaseConfig = {
    apiKey: "YOUR_FIREBASE_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
  };

  let db = null;

  if (typeof firebase !== "undefined" && firebase.apps) {
    const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
    db = app.database();
  }

  window.FIREBASE_QUIZ_CONFIG = firebaseConfig;
  window.FIREBASE_QUIZ_DB = db;
})();
