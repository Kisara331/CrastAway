import { validId } from "./validation.js";

export function createUserVerifier({ url, key, fetchImpl = fetch }) {
  if (!url || !key)
    throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required.");
  const endpoint = new URL("/auth/v1/user", url);
  if (
    endpoint.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(endpoint.hostname)
  ) {
    throw new Error("SUPABASE_URL must use HTTPS.");
  }
  return async (token) => {
    const response = await fetchImpl(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if ([401, 403].includes(response.status)) return null;
    if (!response.ok) throw new Error("Authentication provider unavailable");
    const user = await response.json();
    return validId(user.id) && user.email_confirmed_at && !user.is_anonymous
      ? user
      : null;
  };
}

export function requireAuth(verifyUser) {
  return async (req, res, next) => {
    const match = /^Bearer ([^\s]+)$/i.exec(req.get("Authorization") || "");
    if (!match || match[1].length > 8192)
      return res.status(401).json({ error: "Please log in to continue." });
    try {
      const user = await verifyUser(match[1]);
      if (!user)
        return res
          .status(401)
          .json({ error: "Your session has expired. Please log in again." });
      req.userId = user.id;
      next();
    } catch {
      res
        .status(503)
        .json({
          error: "We could not verify your session. Please try again shortly.",
        });
    }
  };
}
