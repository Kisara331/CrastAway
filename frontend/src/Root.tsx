import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import AuthPage from "./auth/AuthPage";
import { lazy, Suspense, useEffect } from "react";
const App = lazy(() => import("./App"));

function Pages() {
  const { session, loading } = useAuth();
  const location = useLocation();
  useEffect(() => {
    const titles: Record<string, string> = {
      "/dashboard": "Dashboard",
      "/assignments": "Assignments",
      "/planner": "AI Study Planner",
      "/calendar": "Calendar",
      "/classes": "My Classes",
      "/settings": "Account Settings",
      "/login": "Welcome back",
      "/signup": "Create your account",
      "/forgot-password": "Reset your password",
      "/reset-password": "Choose a new password",
    };
    document.title =
      (titles[location.pathname] || "Your study space") + " | CrastAway";
  }, [location.pathname]);
  // Recovery links must never fall through to the normal dashboard.
  const recovery =
    new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
  if (recovery && location.pathname !== "/reset-password")
    return <Navigate to={`/reset-password${location.hash}`} replace />;
  if (loading)
    return (
      <main className="session-loading" role="status">
        Opening CrastAway…
      </main>
    );
  return (
    <Routes>
      <Route path="/login" element={<AuthPage key="login" mode="login" />} />
      <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
      <Route
        path="/forgot-password"
        element={<AuthPage key="forgot" mode="forgot" />}
      />
      <Route
        path="/reset-password"
        element={<AuthPage key="reset" mode="reset" />}
      />
      {[
        "/dashboard",
        "/assignments",
        "/classes",
        "/calendar",
        "/planner",
        "/settings",
      ].map((path) => (
        <Route
          key={path}
          path={path}
          element={
            session ? (
              <Suspense
                fallback={
                  <main className="session-loading" role="status">
                    Opening CrastAway…
                  </main>
                }
              >
                <App key={session.user.id} />
              </Suspense>
            ) : (
              <Navigate to={`/login${location.hash}`} replace />
            )
          }
        />
      ))}
      <Route
        path="*"
        element={<Navigate to={session ? "/dashboard" : "/login"} replace />}
      />
    </Routes>
  );
}
export default function Root() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Pages />
      </AuthProvider>
    </BrowserRouter>
  );
}
