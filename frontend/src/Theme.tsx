import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
export type ThemePreference = "light" | "dark" | "system";
export function validPreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}
export function resolveTheme(preference: ThemePreference, systemDark: boolean) {
  return preference === "system" ? (systemDark ? "dark" : "light") : preference;
}
const key = "crastaway-theme";
function readPreference() {
  try {
    return validPreference(localStorage.getItem(key));
  } catch {
    return "system" as const;
  }
}
const ThemeContext = createContext<{
  preference: ThemePreference;
  resolved: "light" | "dark";
  setPreference: (value: ThemePreference) => void;
}>({ preference: "system", resolved: "light", setPreference: () => {} });
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setValue] = useState(readPreference);
  const [systemDark, setSystemDark] = useState(
    () => matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const resolved = resolveTheme(preference, systemDark);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const change = () => setSystemDark(media.matches);
    const storage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) setValue(readPreference());
    };
    change();
    media.addEventListener("change", change);
    window.addEventListener("storage", storage);
    return () => {
      media.removeEventListener("change", change);
      window.removeEventListener("storage", storage);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", resolved === "dark" ? "#111318" : "#174f48");
  }, [resolved]);
  function setPreference(value: ThemePreference) {
    setValue(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Still works for this visit when storage is unavailable. */
    }
  }
  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}
export function ThemeToggle() {
  const { resolved, setPreference } = useContext(ThemeContext);
  return (
    <button
      type="button"
      className="secondary theme-toggle"
      aria-label="Dark mode"
      aria-pressed={resolved === "dark"}
      onClick={() => setPreference(resolved === "dark" ? "light" : "dark")}
    >
      <span aria-hidden="true">{resolved === "dark" ? "☾" : "☀"}</span> Dark
      mode
    </button>
  );
}
export function ThemeSettings() {
  const { preference, setPreference } = useContext(ThemeContext);
  return (
    <section className="panel mt-5">
      <h2>Appearance</h2>
      <label className="mt-4">
        Theme
        <select
          value={preference}
          onChange={(e) => setPreference(validPreference(e.target.value))}
          aria-describedby="theme-help"
        >
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
      </label>
      <p id="theme-help" className="mt-3 text-sm text-stone-600">
        System follows your device’s appearance. Your choice is saved in this
        browser and applies to sign-in pages too.
      </p>
    </section>
  );
}
