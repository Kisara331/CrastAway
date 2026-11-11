import { createContext, useContext, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

type AuthState = {
  session: Session | null;
  loading: boolean;
  recovery: boolean;
  error: string;
};
const markerKey = "crastaway.recovery-session";
const listeners = new Set<() => void>();
let memoryMarker: string | null = null;
let state: AuthState = {
  session: null,
  loading: !!supabase,
  recovery: false,
  error: "",
};

// Read only the non-secret session identifier. Supabase owns token storage.
function sessionId(session: Session | null): string | null {
  if (!session) return null;
  try {
    const payload = session.access_token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const id = JSON.parse(atob(payload)).session_id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

function readMarker() {
  try {
    return localStorage.getItem(markerKey);
  } catch {
    return memoryMarker;
  }
}

function mark(id: string | null) {
  memoryMarker = id;
  try {
    if (id) localStorage.setItem(markerKey, id);
    else localStorage.removeItem(markerKey);
  } catch {
    /* Supabase also uses in-memory sessions if storage is unavailable. */
  }
}

function publish(next: AuthState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Subscribe before React mounts: SDK initialization consumes the callback URL
// and emits PASSWORD_RECOVERY once. INITIAL_SESSION alone proves no such flow.
if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    const id = sessionId(session);
    if (event === "PASSWORD_RECOVERY") mark(id);
    if (event === "SIGNED_OUT" && readMarker() === sessionId(state.session))
      mark(null);
    publish({
      session,
      loading: false,
      error: "",
      recovery:
        !!session &&
        (event === "PASSWORD_RECOVERY" || (!!id && id === readMarker())),
    });
  });
  supabase.auth
    .getSession()
    .then(({ error }) => {
      if (error && !state.session)
        publish({
          ...state,
          loading: false,
          error: "Your session could not be restored. Please log in again.",
        });
    })
    .catch(() => {
      if (!state.session)
        publish({
          ...state,
          loading: false,
          error: "We could not connect. Please refresh and try again.",
        });
    });
  window.addEventListener("storage", (event) => {
    if (
      event.key === markerKey &&
      event.newValue &&
      event.newValue === sessionId(state.session)
    )
      publish({ ...state, recovery: true });
  });
}

const AuthContext = createContext<AuthState>(state);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, () => state);
  return (
    <AuthContext.Provider value={snapshot}>{children}</AuthContext.Provider>
  );
}
