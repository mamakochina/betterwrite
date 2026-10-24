// Sign-in with Clerk on every page (2026-10-24; the server side is clerk-auth.js). It runs first in each page's head.
// 1. It asks the server whether sign-in is on (/api/auth/config: Clerk's public key, never the secret one). When it
//    is off (no Clerk keys: my laptop, the tests) nothing else happens.
// 2. It loads Clerk's sign-in box from Clerk's servers. While a page is open, Clerk keeps the sign-in fresh.
// 3. A button or link with data-auth="sign-in" or "sign-up" (the landing page) opens Clerk's box. When the visitor is
//    already signed in, those hide and the elements with data-auth-open ("Open BetterWrite") show. If the box cannot
//    load, the element with data-auth-note says so.
// 4. window.bwAuth.signOut() and .openAccount() are for the account menu (profile-menu.js).
// 5. The sign-in pass in the cookie lasts about a minute and Clerk renews it, but a tab that slept can send an old one.
//    When an /api/ call answers "signed out" (401 with X-Auth: signed-out), this gets a fresh pass from Clerk and asks
//    once more; still signed out means the sign-in has ended, so it goes back to the start page.
(function () {
  const nativeFetch = window.fetch.bind(window);
  // The two parts of Clerk's sign-in box, from Clerk's own servers (their no-build-tool way: see the Clerk docs).
  const UI_SCRIPT = "/npm/@clerk/ui@1/dist/ui.browser.js";
  const SDK_SCRIPT = "/npm/@clerk/clerk-js@6/dist/clerk.browser.js";

  function loadScript(src, attributes) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.crossOrigin = "anonymous";
      for (const [name, value] of Object.entries(attributes || {})) script.setAttribute(name, value);
      script.onload = resolve;
      script.onerror = () => reject(new Error("Could not load " + src));
      document.head.append(script);
    });
  }

  // Clerk's box in the app's colours and fonts (read from style.css, so dark mode follows too).
  function appearance() {
    const css = getComputedStyle(document.documentElement);
    const token = (name) => css.getPropertyValue(name).trim();
    return {
      variables: {
        colorPrimary: token("--pen"),
        colorPrimaryForeground: token("--pen-on"),
        colorBackground: token("--sheet"),
        colorForeground: token("--ink"),
        colorMutedForeground: token("--pencil"),
        colorInput: token("--sheet"),
        colorInputForeground: token("--ink"),
        colorNeutral: token("--ink"),
        colorBorder: token("--rule"),
        fontFamily: token("--ui"),
        borderRadius: "12px",
      },
    };
  }

  // Resolves to Clerk, ready, when sign-in is on; to null when it is off or could not load.
  const ready = (async () => {
    let config;
    try {
      config = await (await nativeFetch("/api/auth/config")).json();
    } catch {
      return null;
    }
    if (!config || !config.on) return null;
    try {
      const base = "https://" + config.frontendApi;
      await loadScript(base + UI_SCRIPT);
      await loadScript(base + SDK_SCRIPT, { "data-clerk-publishable-key": config.publishableKey });
      const clerk = typeof window.Clerk === "function" ? new window.Clerk(config.publishableKey) : window.Clerk;
      await clerk.load({
        ui: { ClerkUI: window.__internal_ClerkUICtor },
        appearance: appearance(),
        afterSignOutUrl: "/",
        signInForceRedirectUrl: "/",
        signUpForceRedirectUrl: "/",
      });
      return clerk;
    } catch (error) {
      console.warn("The sign-in box could not load:", error.message);
      document.querySelectorAll("[data-auth-note]").forEach((note) => {
        note.textContent = "The sign-in box could not load. Check your internet connection, then reload the page.";
        note.hidden = false;
      });
      return "failed";
    }
  })();

  const clerkWhenReady = () => ready.then((clerk) => (clerk && clerk !== "failed" ? clerk : null));
  let signInOff = false; // known once the server has answered
  ready.then((clerk) => (signInOff = clerk === null));

  // The landing page's buttons. Without sign-in (off), their links simply open the app.
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-auth]");
    if (!button || signInOff) return; // off: follow the link
    event.preventDefault(); // must happen now, before any waiting
    ready.then((clerk) => {
      if (clerk === null) location.assign(button.getAttribute("href") || "/"); // it turned out to be off
      else if (clerk === "failed") return; // the note under the buttons says so
      else if (button.dataset.auth === "sign-up") clerk.openSignUp();
      else clerk.openSignIn();
    });
  });

  // Signed in already: "Open BetterWrite" instead of the sign-in buttons.
  clerkWhenReady().then((clerk) => {
    if (!clerk || !clerk.isSignedIn) return;
    document.querySelectorAll("[data-auth]").forEach((element) => (element.hidden = true));
    document.querySelectorAll("[data-auth-open]").forEach((element) => (element.hidden = false));
  });

  window.bwAuth = {
    ready: clerkWhenReady,
    async signOut() {
      const clerk = await clerkWhenReady();
      if (clerk) await clerk.signOut({ redirectUrl: "/" });
      else location.assign("/");
    },
    async openAccount() {
      const clerk = await clerkWhenReady();
      if (clerk) clerk.openUserProfile();
    },
  };

  const signedOut = (response) => response.status === 401 && response.headers.get("X-Auth") === "signed-out";

  window.fetch = async function (input, init) {
    const response = await nativeFetch(input, init);
    if (!signedOut(response)) return response;
    const clerk = await clerkWhenReady();
    const token = clerk && clerk.session ? await clerk.session.getToken().catch(() => null) : null;
    if (!token) {
      location.assign("/");
      return response;
    }
    const headers = new Headers(init && init.headers);
    headers.set("Authorization", "Bearer " + token);
    const again = await nativeFetch(input, { ...init, headers });
    if (signedOut(again)) location.assign("/");
    return again;
  };
})();
