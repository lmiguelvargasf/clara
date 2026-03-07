"use client";

import { useEffect, useState } from "react";

import { restGetMyProfilePicture } from "@/lib/restClient";

type ProfilePictureState = {
  errorMessage: string | null;
  imageUrl: string | null;
  loading: boolean;
};

export function useProfilePicture({
  enabled,
  refreshKey,
}: {
  enabled: boolean;
  refreshKey: number;
}): ProfilePictureState {
  const [state, setState] = useState<ProfilePictureState>({
    errorMessage: null,
    imageUrl: null,
    loading: false,
  });

  useEffect(() => {
    if (!enabled) {
      setState({
        errorMessage: null,
        imageUrl: null,
        loading: false,
      });
      return;
    }

    let active = true;
    let objectUrl: string | null = null;
    setState((current) => ({
      errorMessage: null,
      imageUrl: refreshKey > 0 ? null : current.imageUrl,
      loading: true,
    }));

    restGetMyProfilePicture()
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setState({
          errorMessage: null,
          imageUrl: objectUrl,
          loading: false,
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        const message = error instanceof Error ? error.message : null;
        if (message === "Profile picture not found.") {
          setState({
            errorMessage: null,
            imageUrl: null,
            loading: false,
          });
          return;
        }
        setState({
          errorMessage: "Unable to load profile photo.",
          imageUrl: null,
          loading: false,
        });
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [enabled, refreshKey]);

  return state;
}
