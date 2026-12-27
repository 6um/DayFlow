import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cloud } from "./api";
import { translator } from "./lang";

export const accessEnabled =
  !!cloud && import.meta.env.VITE_DAYFLOW_ACCESS_REQUESTS === "true";

type Queue = {
  owner: boolean;
  remaining: number;
  requests: { id: string; email: string; note: string; created_at: string }[];
};

async function access(user?: string, body?: object, signal?: AbortSignal) {
  const headers = new Headers();
  if (user) {
    const session = (await cloud!.auth.getSession()).data.session;
    if (session?.user.id !== user) throw Error();
    headers.set("Authorization", "Bearer " + session.access_token);
  }
  if (body) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/access", {
    method: body ? "POST" : "GET",
    headers,
    signal,
    redirect: "error",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}

export function Apply({ lang }: { lang: string }) {
  const t = translator(lang);
  const [status, setStatus] = useState("");
  const busy = status === "sending";
  return (
    <details className="apply">
      <summary>{t("apply")}</summary>
      {status === "submitted" ? (
        <p role="status">{t(status)}</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            setStatus("sending");
            try {
              await access(undefined, Object.fromEntries(fields));
              setStatus("submitted");
            } catch (error) {
              setStatus(
                error instanceof Error && error.message === "rate"
                  ? "applyRate"
                  : error instanceof Error && error.message === "limit"
                    ? "applyFull"
                    : "applyFailed",
              );
            }
          }}
        >
          <p>{t("applyHint")}</p>
          <label>
            {t("inviteEmail")}
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              maxLength={254}
              disabled={busy}
            />
          </label>
          <label>
            {t("applyNote")}
            <input name="note" maxLength={300} disabled={busy} />
          </label>
          <button className="primary" disabled={busy}>
            {t(busy ? "sending" : "submitApplication")}
          </button>
          {status && !busy && <p role="alert">{t(status)}</p>}
        </form>
      )}
    </details>
  );
}

type Invitation = { email: string; link: string };

function InviteLink({
  lang,
  invite,
  finish,
}: {
  lang: string;
  invite: Invitation;
  finish: () => void;
}) {
  const t = translator(lang);
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(invite.link);
      setMessage("inviteCopied");
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage("copyInviteManually");
    }
  }
  return (
    <article>
      <strong dir="ltr">{invite.email}</strong>
      <p>{t("invitePrivate")}</p>
      <label>
        {t("inviteLink")}
        <input
          ref={input}
          dir="ltr"
          type="text"
          readOnly
          autoComplete="off"
          spellCheck={false}
          value={invite.link}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <p role="status">{message && t(message)}</p>
      <div className="actions">
        <button className="primary" onClick={copy}>
          {t("copyInvite")}
        </button>
        <button onClick={finish}>{t("inviteSaved")}</button>
      </div>
    </article>
  );
}

// Keep the panel mounted when the button moves between desktop and mobile.
export function useReview(lang: string, user: string) {
  const t = translator(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [queue, setQueue] = useState<Queue>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [version, reload] = useState(0);
  const [invite, setInvite] = useState<Invitation>();
  const [creating, setCreating] = useState(false);
  const protectedLink = creating || !!invite;
  useEffect(() => {
    if (!protectedLink) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [protectedLink]);
  useEffect(() => {
    if (!accessEnabled || !user) return;
    const controller = new AbortController();
    setBusy(true);
    access(user, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setQueue(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice("reviewFailed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [user, version]);
  useEffect(() => {
    if (!accessEnabled || !user || busy || queue?.owner === false) return;
    function refresh() {
      if (!dialog.current?.open) reload((v) => v + 1);
    }
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [busy, queue, user]);
  if (!queue?.owner) return null;
  async function decide(
    id: string,
    email: string,
    action: "approve" | "reject",
  ) {
    if (
      !window.confirm(
        t(action === "approve" ? "confirmInvite" : "confirmReject") +
          "\n" +
          email,
      )
    )
      return;
    setBusy(true);
    try {
      setCreating(action === "approve");
      const result = await access(user, { id, action });
      if (action === "approve") {
        if (typeof result.token_hash !== "string" || !result.token_hash)
          throw Error("invite");
        setInvite({
          email,
          link:
            location.origin +
            "/auth/invite#token_hash=" +
            encodeURIComponent(result.token_hash),
        });
        return;
      }
      setNotice("rejected");
    } catch (error) {
      setNotice(
        error instanceof Error && error.message === "invite"
          ? "inviteFailed"
          : "reviewFailed",
      );
    } finally {
      setCreating(false);
    }
    reload((v) => v + 1);
  }
  return {
    button: (
      <button
        disabled={busy}
        onClick={() => {
          setNotice("");
          reload((v) => v + 1);
          dialog.current?.showModal();
        }}
      >
        {t("applications")} ({queue.requests.length})
      </button>
    ),
    panel: createPortal(
      <dialog
        className="accessReview"
        ref={dialog}
        aria-label={t("applications")}
        onCancel={(e) => {
          if (protectedLink) e.preventDefault();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="dialoghead">
          <h2>{t("applications")}</h2>
          <button
            disabled={protectedLink}
            onClick={() => dialog.current?.close()}
          >
            {t("closeReview")}
          </button>
        </div>
        {invite ? (
          <InviteLink
            lang={lang}
            invite={invite}
            finish={() => {
              setInvite(undefined);
              setNotice("");
              reload((v) => v + 1);
            }}
          />
        ) : (
          <>
            <div className="dialoghead">
              <span>
                {t("remainingInvites")} {queue.remaining}
              </span>
              <button
                disabled={busy}
                onClick={() => {
                  setNotice("");
                  reload((v) => v + 1);
                }}
              >
                {t("reloadRequests")}
              </button>
            </div>
            <p role="status">
              {busy
                ? t("loading")
                : notice
                  ? t(notice)
                  : !queue.requests.length
                    ? t("noApplications")
                    : ""}
            </p>
            {queue.requests.map(({ id, email, note, created_at }) => (
              <article key={id}>
                <strong dir="ltr">{email}</strong>
                <small>{new Date(created_at).toLocaleString(lang)}</small>
                {note && <p dir="auto">{note}</p>}
                <div className="actions">
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => decide(id, email, "reject")}
                  >
                    {t("reject")}
                  </button>
                  <button
                    className="primary"
                    disabled={busy || queue.remaining <= 0}
                    onClick={() => decide(id, email, "approve")}
                  >
                    {t("approve")}
                  </button>
                </div>
              </article>
            ))}
          </>
        )}
      </dialog>,
      document.body,
    ),
  };
}
