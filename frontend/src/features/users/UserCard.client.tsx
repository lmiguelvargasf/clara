"use client";

import { useEffect, useState } from "react";
import { ErrorMessage } from "@/components/ui";
import { restGetUserById } from "@/lib/restClient";

type UserEntry = {
  email: string;
  firstName: string | null;
  lastName: string | null;
};

export default function UserCard({ userId }: { userId: string }) {
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [user, setUser] = useState<UserEntry | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage(null);
    setNotFound(false);

    restGetUserById(userId)
      .then((response) => {
        if (!active) return;
        setUser({
          email: response.email,
          firstName: response.first_name,
          lastName: response.last_name,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : "Request failed.";
        if (message.toLowerCase().includes("not found")) {
          setNotFound(true);
          return;
        }
        setErrorMessage(message);
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  if (loading) {
    return <p>Loading user...</p>;
  }

  if (errorMessage) {
    return <ErrorMessage message={errorMessage} />;
  }

  if (notFound || !user) {
    return <p>User with ID {userId} is not created or could not be found.</p>;
  }

  return (
    <div className="flex flex-row items-baseline gap-2 text-left text-sm">
      <p className="text-slate-700 dark:text-slate-300">
        Logged in as{" "}
        <span className="font-medium text-black dark:text-white">
          {user.email}
        </span>{" "}
        {user.firstName &&
          user.lastName &&
          `(${user.firstName} ${user.lastName})`}
      </p>
    </div>
  );
}
