"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "./config";
import { UserDoc } from "@/lib/firebase/schema";

interface AuthContextType {
  user: User | null;
  role: "admin" | "user" | null;
  tier: string | null;
  loading: boolean;
  userDoc: UserDoc | null;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  tier: null,
  loading: true,
  userDoc: null,
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<"admin" | "user" | null>(null);
  const [tier, setTier] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);

  useEffect(() => {
    let unsubscribeUserDoc: (() => void) | null = null;
    let loadTimeout: ReturnType<typeof setTimeout> | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubscribeUserDoc) {
        unsubscribeUserDoc();
        unsubscribeUserDoc = null;
      }
      if (loadTimeout) {
        clearTimeout(loadTimeout);
        loadTimeout = null;
      }

      if (firebaseUser) {
        // 1. Set user IMMEDIATELY
        setUser(firebaseUser);

        // Fallback so initial loading never hangs if Firestore is unreachable
        loadTimeout = setTimeout(() => {
          setRole((prev) => prev || "user");
          setTier((prev) => prev || "free");
          setLoading(false);
        }, 8000);

        // 2. Real-time listener on users/{uid} so plan upgrades reflect immediately without refreshing
        unsubscribeUserDoc = onSnapshot(
          doc(db, "users", firebaseUser.uid),
          (docSnap) => {
            if (loadTimeout) {
              clearTimeout(loadTimeout);
              loadTimeout = null;
            }
            if (docSnap.exists()) {
              const data = docSnap.data();
              setRole((data.role as "admin" | "user") || "user");
              setTier(data.subscription_tier || "free");
              setUserDoc(data as UserDoc);
            } else {
              setRole("user");
              setTier("free");
              setUserDoc(null);
            }
            setLoading(false);
          },
          (error) => {
            if (loadTimeout) {
              clearTimeout(loadTimeout);
              loadTimeout = null;
            }
            console.warn("User document listener warning:", error);
            setRole((prev) => prev || "user");
            setTier((prev) => prev || "free");
            setLoading(false);
          }
        );
      } else {
        // No user — clear everything and stop loading
        setUser(null);
        setRole(null);
        setTier("free");
        setUserDoc(null);
        document.cookie = "userRole=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeUserDoc) unsubscribeUserDoc();
      if (loadTimeout) clearTimeout(loadTimeout);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, role, tier, loading, userDoc }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
