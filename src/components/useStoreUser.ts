"use client";

import { api } from "@convex/_generated/api";
import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useState } from "react";

/**
 * Convex knows the Clerk token as soon as the user signs in, but our own
 * users row (role, Trusted Lender) is created by `users.store`. Pages wait
 * for both before asking for data.
 */
export function useStoreUser() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store({})
      .then(() => {
        if (!cancelled) setStored(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      setStored(false);
    };
  }, [isAuthenticated, store]);

  return {
    isLoading: isLoading || (isAuthenticated && !stored),
    isAuthenticated: isAuthenticated && stored,
  };
}
