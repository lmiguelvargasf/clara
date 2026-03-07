"use client";

import { useEffect, useState } from "react";

import {
  AUTH_STATE_CHANGED_EVENT,
  getStoredUserId,
  getStoredUserType,
  type RestUserType,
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
    const syncSession = () => {
      setSessionState({
        isReady: true,
        userId: getStoredUserId(),
        userType: getStoredUserType(),
      });
    };

    syncSession();
    window.addEventListener(AUTH_STATE_CHANGED_EVENT, syncSession);

    return () => {
      window.removeEventListener(AUTH_STATE_CHANGED_EVENT, syncSession);
    };
  }, []);

  return sessionState;
}
