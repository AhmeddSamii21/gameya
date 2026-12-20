// These config values are public app identifiers, not secrets.
// The Firestore security rules are what protect the data.
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBpZ7TV_0nETVoliwBRjrBaPmT2JLHk7lg",
  authDomain: "gameya-cc066.firebaseapp.com",
  projectId: "gameya-cc066",
  storageBucket: "gameya-cc066.firebasestorage.app",
  messagingSenderId: "304971188665",
  appId: "1:304971188665:web:fd678cec84da2c75d90e68",
};

const app = initializeApp(firebaseConfig);

export { app };
export const db = getFirestore(app);
export const auth = getAuth(app);
