import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import { copy } from "./strings.mjs";
import "./style.css";

const pluginUrl = import.meta.env.VITE_DAYFLOW_PLUGIN_SUPABASE_URL;
const url = pluginUrl || import.meta.env.VITE_SUPABASE_URL;
const key = pluginUrl
  ? import.meta.env.VITE_DAYFLOW_PLUGIN_PUBLISHABLE_KEY
  : import.meta.env.VITE_SUPABASE_ANON_KEY;
const clientId = import.meta.env.VITE_DAYFLOW_PLUGIN_CLIENT_ID;
const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          detectSessionInUrl: false,
          storage: sessionStorage,
          storageKey: "dayflow-plugin-auth",
        },
      })
    : null;
const params = new URLSearchParams(location.search);
const authorizationId = params.get("authorization_id");
const inviteToken = new URLSearchParams(location.hash.slice(1)).get(
  "token_hash",
);
const path = location.pathname;
if (inviteToken && path === "/auth/invite")
  history.replaceState(null, "", path);

function callbackAllowed(value) {
  try {
    const actual = new URL(value);
    const expected = new URL(import.meta.env.VITE_DAYFLOW_PLUGIN_CALLBACK_URL);
    return (
      actual.origin === "https://chatgpt.com" &&
      actual.origin === expected.origin &&
      actual.pathname === expected.pathname &&
      !actual.username &&
      !actual.password &&
      !actual.hash
    );
  } catch {
    return false;
  }
}

function App() {
  const [lang, setLang] = useState(
    () =>
      localStorage.getItem("dayflow-plugin-lang") ||
      (navigator.language.startsWith("zh") ? "zh" : "en"),
  );
  const t = copy[lang] ?? copy.en;
  const [user, setUser] = useState(null);
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(
    path === "/auth/consent" && Boolean(supabase),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [finished, setFinished] = useState(false);
  const invitedUser = useRef(null);
  // Supabase supplies an opaque ID for its OAuth authorization endpoint.
  const validRequest = /^[A-Za-z0-9_-]{1,128}$/.test(authorizationId ?? "");

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    localStorage.setItem("dayflow-plugin-lang", lang);
  }, [lang]);

  async function loadAuthorization() {
    setDetails(null);
    const { data, error } =
      await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
    if (
      error ||
      (data.redirect_url
        ? !callbackAllowed(data.redirect_url)
        : data.client?.id !== clientId || !callbackAllowed(data.redirect_uri))
    ) {
      setMessage("badRequest");
      return;
    }
    setDetails(data);
  }

  useEffect(() => {
    if (!loading) return;
    async function initialize() {
      if (!validRequest) return;
      const { data } = await supabase.auth.getUser();
      if (data.user) setUser(data.user);
    }
    initialize()
      .catch(() => setMessage("unavailable"))
      .finally(() => setLoading(false));
  }, []);

  async function run(action) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch {
      setMessage("unavailable");
    } finally {
      setBusy(false);
    }
  }

  function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(async () => {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: form.get("email"),
        password: form.get("password"),
      });
      if (error) return setMessage("badLogin");
      setUser(data.user);
    });
  }

  function decide(approve) {
    run(async () => {
      // Recheck the active account before completing browser consent.
      const { data: current, error: sessionError } =
        await supabase.auth.getUser();
      if (sessionError || current.user?.id !== user.id) {
        setUser(null);
        setDetails(null);
        return setMessage("accountChanged");
      }
      if (approve && details.redirect_url)
        return location.assign(details.redirect_url);
      const options = { skipBrowserRedirect: true };
      const { data, error } = approve
        ? await supabase.auth.oauth.approveAuthorization(
            authorizationId,
            options,
          )
        : await supabase.auth.oauth.denyAuthorization(authorizationId, options);
      if (error || !callbackAllowed(data.redirect_url))
        return setMessage("badRequest");
      location.assign(data.redirect_url);
    });
  }

  function switchAccount() {
    run(async () => {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) return setMessage("unavailable");
      setUser(null);
      setDetails(null);
    });
  }

  function setPassword(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm"))
      return setMessage("mismatch");
    run(async () => {
      // Verify the email invitation when the recipient submits, leaving it unused by link previews.
      if (!invitedUser.current) {
        const { data, error } = await supabase.auth.verifyOtp({
          type: "invite",
          token_hash: inviteToken,
        });
        if (error || !data.session) return setMessage("badInvite");
        invitedUser.current = data.user.id;
      }
      const { data } = await supabase.auth.getUser();
      if (data.user?.id !== invitedUser.current)
        return setMessage("accountChanged");
      const { error: updateError } = await supabase.auth.updateUser({
        password: form.get("password"),
      });
      if (updateError) {
        setMessage("badPassword");
        return;
      }
      await supabase.auth.signOut({ scope: "local" });
      setFinished(true);
    });
  }

  const isConsent = path === "/auth/consent";
  const isInvite = path === "/auth/invite";
  const heading = isConsent ? t.connect : isInvite ? t.passwordTitle : t.title;

  return (
    <main className="shell">
      <header className="brand">
        <a href="/" className="wordmark">
          <img src="/favicon.svg" alt="" />
          DayFlow
        </a>
        <button
          className="language"
          type="button"
          onClick={() => setLang(lang === "en" ? "zh" : "en")}
        >
          {lang === "en" ? "中文" : "English"}
        </button>
      </header>
      <section className="card">
        <h1>{heading}</h1>
        {isConsent && <p className="intro">{t.connectIntro}</p>}
        {isInvite && <p className="intro">{t.inviteIntro}</p>}
        {!isConsent && !isInvite && <p className="intro">{t.about}</p>}
        {(isConsent || isInvite) && !supabase && (
          <p className="notice" role="status">
            {t.setup}
          </p>
        )}
        {isConsent && supabase && !validRequest && (
          <p className="notice" role="status">
            {authorizationId === null ? t.startInChatGPT : t.badRequest}
          </p>
        )}
        {loading && <p role="status">{t.loading}</p>}
        {isConsent && supabase && validRequest && !loading && !user && (
          <form onSubmit={signIn}>
            <label>
              {t.email}
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              {t.password}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              {t.signIn}
            </button>
            <p className="help">{t.inviteOnly}</p>
          </form>
        )}
        {isConsent && user && (
          <>
            <div className="account">
              <span>{t.account}</span>
              <strong>{user.email}</strong>
            </div>
            {!details && (
              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => run(loadAuthorization)}
                >
                  {t.continue}
                </button>
              </div>
            )}
            {details && (
              <>
                <p>{t.permissions}</p>
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => decide(true)}
                  >
                    {t.allow}
                  </button>
                  {!details.redirect_url && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => decide(false)}
                    >
                      {t.cancel}
                    </button>
                  )}
                </div>
              </>
            )}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={switchAccount}
            >
              {t.switchAccount}
            </button>
          </>
        )}
        {isInvite &&
          supabase &&
          (finished ? (
            <p className="notice" role="status">
              {pluginUrl ? (
                t.passwordSet
              ) : (
                <>
                  {t.webPasswordSet} <a href="/">{t.signIn}</a>
                </>
              )}
            </p>
          ) : inviteToken ? (
            <form onSubmit={setPassword}>
              <label>
                {t.newPassword}
                <input
                  name="password"
                  type="password"
                  minLength="8"
                  autoComplete="new-password"
                  required
                />
              </label>
              <label>
                {t.confirm}
                <input
                  name="confirm"
                  type="password"
                  minLength="8"
                  autoComplete="new-password"
                  required
                />
              </label>
              <button className="primary" disabled={busy}>
                {t.setPassword}
              </button>
            </form>
          ) : (
            <p className="notice" role="status">
              {t.badInvite}
            </p>
          ))}
        {message && (
          <p className="notice" role="alert">
            {t[message]}
          </p>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
