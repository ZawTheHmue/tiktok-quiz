(() => {
  const firebaseConfig = {
    apiKey: "AIzaSyC1DDT48IySP6EjKgw790BYK_aOATYSe2g",
    authDomain: "project-72abc263-05cc-46bf-849.firebaseapp.com",
    databaseURL: "https://project-72abc263-05cc-46bf-849-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "project-72abc263-05cc-46bf-849",
    storageBucket: "project-72abc263-05cc-46bf-849.firebasestorage.app",
    messagingSenderId: "887626141671",
    appId: "1:887626141671:web:8a4b8ccd442ea03bd4b742",
    measurementId: "G-HQM3DX36SP"
  };

  let db = null;

  if (typeof firebase !== "undefined" && firebase.apps) {
    const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
    db = app.database();
  }

  window.FIREBASE_QUIZ_CONFIG = firebaseConfig;
  window.FIREBASE_QUIZ_DB = db;
})();
