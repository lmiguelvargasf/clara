"use client";

import { useEffect, useState } from "react";

import {
  AUTH_STATE_CHANGED_EVENT,
  getStoredAuthToken,
  getStoredUserId,
  getStoredUserType,
  type RestUserType,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

type AuthSessionState = {
  isReady: boolean;
  userId: string | null;
  userType: RestUserType | null;
};

export function useAuthSession(): AuthSessionState {
  const [sessionState, setSessionState] = useState<AuthSessionState>({
    isReady: false,
    userId: null,
    userType: null,
  });

  useEffect(() => {
    let active = true;

    const syncSession = () => {
      const userId = getStoredUserId();
      const userType = getStoredUserType();
      const token = getStoredAuthToken();

      if (!token || !userId || userType) {
        if (!active) {
          return;
        }

        setSessionState({
          isReady: true,
          userId,
          userType,
        });
        return;
      }

      if (active) {
        setSessionState({
          isReady: false,
          userId,
          userType: null,
        });
      }

      restGetMe()
        .then((user) => {
          if (!active) {
            return;
          }

          storeAuthSession({
            token,
            userId: String(user.id),
            userType: user.user_type,
          });
        })
        .catch(() => {
          if (!active) {
            return;
          }

          setSessionState({
            isReady: true,
            userId: getStoredUserId(),
            userType: getStoredUserType(),
          });
        });
    };

    syncSession();
    window.addEventListener(AUTH_STATE_CHANGED_EVENT, syncSession);

    return () => {
      active = false;
      window.removeEventListener(AUTH_STATE_CHANGED_EVENT, syncSession);
    };
  }, []);

  return sessionState;
}
