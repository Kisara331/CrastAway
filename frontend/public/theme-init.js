// Runs before styles/React so the first paint uses the saved preference.
(function () {
  let preference = "system";
  try {
    const saved = localStorage.getItem("crastaway-theme");
    if (["light", "dark", "system"].includes(saved)) preference = saved;
  } catch {}
  const dark =
    preference === "dark" ||
    (preference === "system" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
