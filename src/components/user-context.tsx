"use client";

import { createContext, useContext, type ReactNode } from "react";

export interface SessionUser {
  id: string;
  email: string | null;
}

export const UserContext = createContext<SessionUser | null>(null);

export function UserProvider({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  return <UserContext.Provider value={user}>{children}</UserContext.Provider>;
}

export function useUser(): SessionUser {
  const user = useContext(UserContext);
  if (!user) throw new Error("useUser 必须在 AppShell 内部使用");
  return user;
}
