(function () {
  const key = "folio.appearance";
  const system = window.matchMedia?.("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const chromeColor = document.querySelector('meta[name="theme-color"]');
  let preference = readPreference();
  let button;

  function readPreference() {
    try {
      const value = localStorage.getItem(key);
      if (value === "dark" || value === "light") return value;
    } catch {}
    return null;
  }

  function apply() {
    const theme = preference ?? (system?.matches ? "dark" : "light");
    const dark = theme === "dark";
    root.dataset.theme = theme;
    chromeColor.content = getComputedStyle(root)
      .getPropertyValue("--page-top")
      .trim();
    if (button) {
      button.setAttribute("aria-pressed", String(dark));
      button.title = dark ? "Switch to light mode" : "Switch to dark mode";
      button
        .querySelector("use")
        .setAttribute("href", dark ? "#ic-sun" : "#ic-moon");
    }
  }

  apply();
  system?.addEventListener("change", () => {
    if (!preference) apply();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) {
      preference = readPreference();
      apply();
    }
  });
  document.addEventListener("DOMContentLoaded", () => {
    button = document.getElementById("theme-toggle");
    apply();
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      preference = root.dataset.theme === "dark" ? "light" : "dark";
      apply();
      try {
        localStorage.setItem(key, preference);
      } catch {}
    });
  });
})();
