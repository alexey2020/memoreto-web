import { useState } from "react";
import { clock } from "./core/actions";
import { CodeInput } from "./CodeInput";
import { t } from "./core/lang";
import { formatCode, MAX_HINT, MIN_PASSWORD, newCode, readCode } from "./core/crypto";
import { accessCode, eraseAll, getSnapshot, hasPassword, passwordHint, setPasswordHint, type Snapshot } from "./core/store";
import { tasksCats } from "./core/words";
import { changeCode, enableSync, hintFor, joinSync, leaveSync, removeCopy, syncNow } from "./core/sync";

/** Что лежит на этом устройстве, словами */
const contents = (s: Snapshot) => [...tasksCats(s.tasks.length, s.cats.length), t.counts.notes(s.notes.length), ...(s.goals.length ? [t.counts.goals(s.goals.length)] : [])];

type Ask = "change" | "leave" | "remove" | "erase";
const asks = (on: boolean): Record<Ask, { text: string; yes: string; run: () => Promise<void>; ok: string }> => ({
  change: { text: t.sync.changeText, yes: t.sync.change, run: changeCode, ok: t.sync.changed },
  leave: { text: t.sync.leaveText, yes: t.sync.leaveYes, run: leaveSync, ok: t.sync.left },
  remove: { text: t.sync.removeText, yes: t.sync.removeYes, run: removeCopy, ok: t.sync.removed },
  erase: { text: on ? t.sync.eraseSync : t.sync.eraseAlone, yes: t.sync.eraseYes, run: eraseAll, ok: t.sync.erased },
});

export function SyncSection({ s }: { s: Snapshot }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [join, setJoin] = useState(false);
  const [first, setFirst] = useState(false);
  const [picked, setAsk] = useState<Ask | null>(null);
  const on = !!s.sync?.on;
  // Синхронизацию могли отключить с другого устройства: без неё остаётся только «Стереть всё»
  const ask = on || picked === "erase" ? picked : null;
  const ASK = asks(on);

  const choose = (x: Ask) => { setAsk(x); setMsg(""); };

  const act = async (fn: () => Promise<void>, ok: string, wait: string) => {
    setBusy(true);
    setMsg(wait);
    try {
      await fn();
      setMsg(ok);
      setJoin(false);
      setFirst(false);
      setAsk(null);
    } catch (e) {
      setMsg(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };

  return (
    <section>
      <h2>{t.sync.title}</h2>
      {on ? (
        <>
          <p role="status" className={!s.moving && s.sync!.state === "error" ? "error" : undefined}>
            {s.moving ? (s.moving.left ? t.sync.sending(s.moving.left) : t.sync.moving)
              : s.sync!.state === "ok" ? t.sync.ok(clock(s.sync!.at || Date.now()))
              : s.sync!.state === "offline" ? t.sync.offline
              : t.sync.error(s.sync!.error)}
          </p>
          {!s.moving && s.sync!.state !== "ok" && <button className="btn" onClick={() => void syncNow()}>{t.sync.again}</button>}
          <p>{t.sync.here(contents(s).join(", "))}</p>
          <p className="hint">{t.sync.others}</p>
          <CodeBox shown={shown} setShown={setShown} hint={hasPassword() ? t.sync.codeHintPassword : t.sync.codeHint} />
          <PasswordBox busy={busy} act={(fn, ok) => void act(fn, ok, t.common.wait).then(() => setShown(true))} />
        </>
      ) : join ? (
        <Join busy={busy} onCode={(code, password) => void act(async () => { await joinSync(code, password); setShown(false); }, t.sync.joined, t.sync.joining)} onClose={() => { setJoin(false); setMsg(""); }} />
      ) : (
        <>
          {s.sync?.error && !s.sync.lost && <p className="error" role="alert">{s.sync.error}</p>}
          <p className="hint">{t.sync.about}</p>
          {first ? (
            <>
              <p data-busy><b>{t.sync.first}</b></p>
              <p>{t.sync.firstText}</p>
              <div className="chips">
                <button className="btn main" disabled={busy} onClick={() => void act(enableSync, t.sync.created, t.sync.creating).then(() => setShown(true))}>{t.sync.createNew}</button>
                <button className="btn" disabled={busy} onClick={() => { setFirst(false); setJoin(true); setMsg(""); }}>{t.sync.haveCode}</button>
                <button className="btn" disabled={busy} onClick={() => { setFirst(false); setMsg(""); }}>{t.common.cancel}</button>
              </div>
            </>
          ) : (
            <div className="chips">
              <button className="btn main" onClick={() => { setFirst(true); setMsg(""); }}>{t.sync.create}</button>
              <button className="btn" onClick={() => { setJoin(true); setMsg(""); }}>{t.sync.enter}</button>
            </div>
          )}
        </>
      )}
      {msg && <p role="status">{msg}</p>}
      <details>
        <summary>{t.common.more}</summary>
        {ask ? (
          <>
            <p data-busy>{ASK[ask].text}{ask === "change" && hasPassword() && t.sync.changePassword}{ask === "remove" && s.ring && t.sync.removeRing}</p>
            <div className="chips">
              <button className={ask === "erase" ? "btn danger" : "btn main"} disabled={busy} onClick={() => void act(ASK[ask].run, ASK[ask].ok, t.common.wait).then(() => ask === "change" && setShown(true))}>{ASK[ask].yes}</button>
              <button className="btn" disabled={busy} onClick={() => setAsk(null)}>{t.common.cancel}</button>
            </div>
          </>
        ) : (
          <>
            {on && (
              <>
                <p>{t.sync.lost}</p>
                <button className="btn" onClick={() => choose("change")}>{t.sync.change}</button>
              </>
            )}
            <div className="chips">
              {on && <button className="btn" onClick={() => choose("leave")}>{t.sync.leave}</button>}
              {on && <button className="btn" onClick={() => choose("remove")}>{t.sync.remove}</button>}
              <button className="btn danger" onClick={() => choose("erase")}>{t.sync.erase}</button>
            </div>
          </>
        )}
      </details>
    </section>
  );
}

/**
 * Пароль к коду. Задать, сменить и убрать его — значит сменить код: остальные устройства подключают заново.
 * Новый код заготовлен заранее: форма отдаёт браузеру код как имя и пароль как пароль, и он предложит их сохранить
 */
function PasswordBox({ busy, act }: { busy: boolean; act: (fn: () => Promise<void>, ok: string) => void }) {
  const [open, setOpen] = useState<"set" | "remove" | "hint" | null>(null);
  const [hint, setHint] = useState("");
  const [next, setNext] = useState("");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  /** Глаз один на оба поля: видно, в той ли раскладке набрали */
  const [seen, setSeen] = useState(false);
  const [why, setWhy] = useState("");
  const on = hasPassword();
  const start = (x: "set" | "remove") => { setOpen(x); setNext(newCode()); setPw(""); setAgain(""); setSeen(false); setHint(""); setWhy(""); };
  const now = passwordHint();
  const hintField = (
    <>
      <input type="text" name="hint" autoComplete="off" maxLength={MAX_HINT} aria-label={t.sync.hint} placeholder={t.sync.hint} value={hint} onChange={(e) => setHint(e.target.value)} />
      <p className="hint">{t.sync.hintText}</p>
    </>
  );
  if (!open) return (
    <>
      {on && <p>{t.sync.passwordOn}{now && ` ${t.lock.hint(now)}`}</p>}
      <div className="chips">
        <button className="btn" onClick={() => start("set")}>{on ? t.sync.passwordChange : t.sync.passwordAdd}</button>
        {on && <button className="btn" onClick={() => { setHint(now); setOpen("hint"); }}>{now ? t.sync.hintChange : t.sync.hintAdd}</button>}
        {on && <button className="btn" onClick={() => start("remove")}>{t.sync.passwordRemove}</button>}
      </div>
    </>
  );
  if (open === "hint") return (
    <form className="restore" data-busy onSubmit={(e) => { e.preventDefault(); void setPasswordHint(hint.trim()).then(() => setOpen(null)); }}>
      {hintField}
      <div className="chips">
        <button className="btn main" disabled={busy || hint.trim() === now}>{t.sync.hintSave}</button>
        <button type="button" className="btn" onClick={() => setOpen(null)}>{t.common.cancel}</button>
      </div>
    </form>
  );
  if (open === "remove") return (
    <div className="restore" data-busy>
      <p>{t.sync.passwordRemoveText}</p>
      <div className="chips">
        <button className="btn main" disabled={busy} onClick={() => act(async () => { await changeCode("", next); setOpen(null); }, t.sync.passwordGone)}>{t.sync.passwordRemove}</button>
        <button className="btn" disabled={busy} onClick={() => setOpen(null)}>{t.common.cancel}</button>
      </div>
    </div>
  );
  const submit = () => {
    if (pw.length < MIN_PASSWORD) return setWhy(t.sync.passwordShort(MIN_PASSWORD));
    if (pw !== again) return setWhy(t.sync.passwordDiffer);
    if (hint.toLowerCase().includes(pw.toLowerCase())) return setWhy(t.sync.hintIsPassword);
    setWhy("");
    // Браузер предлагает сохранить пароль, только если поле — пароль
    setSeen(false);
    act(async () => {
      await changeCode(pw, next, hint.trim());
      // Chrome сохраняет по просьбе; Safari и Firefox сами заметят исчезнувшую форму с паролем
      const W = window as unknown as { PasswordCredential?: new (x: { id: string; password: string; name: string }) => Credential };
      if (W.PasswordCredential && navigator.credentials?.store) await navigator.credentials.store(new W.PasswordCredential({ id: formatCode(next), password: pw, name: keepName() })).catch(() => {});
      setOpen(null);
    }, t.sync.passwordDone);
  };
  const [first, second] = on ? [t.sync.passwordNew, t.sync.passwordNewAgain] : [t.sync.password, t.sync.passwordAgain];
  const field = { className: "pw", type: seen ? "text" : "password", autoComplete: "new-password", autoCapitalize: "none", autoCorrect: "off", spellCheck: false };
  return (
    <form className="restore password" data-busy onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p>{t.sync.passwordText}</p>
      <input className="unseen" type="text" name="username" autoComplete="username" value={formatCode(next)} readOnly tabIndex={-1} aria-hidden="true" />
      <div className="pw-line">
        <input {...field} name="new-password" aria-label={first} placeholder={first} value={pw} onChange={(e) => setPw(e.target.value)} />
        <Eye shown={seen} setShown={setSeen} label={seen ? t.sync.passwordHide : t.sync.passwordShow} />
      </div>
      <input {...field} aria-label={second} placeholder={second} value={again} onChange={(e) => setAgain(e.target.value)} />
      {hintField}
      {why && <p className="error" role="alert">{why}</p>}
      <div className="chips">
        <button className="btn main" disabled={busy || !pw}>{on ? t.sync.passwordChange : t.sync.passwordAdd}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => setOpen(null)}>{t.common.cancel}</button>
      </div>
    </form>
  );
}

const Eye = ({ shown, setShown, label }: { shown: boolean; setShown: (x: boolean) => void; label: string }) => (
  <button type="button" className="eye" onClick={() => setShown(!shown)} aria-label={label} title={label} aria-pressed={shown}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
      {shown && <path d="M4 4l16 16" />}
    </svg>
  </button>
);

/** Код показываем только по нажатию: экран могут увидеть посторонние */
export function CodeBox({ shown, setShown, hint }: { shown: boolean; setShown: (x: boolean) => void; hint: string }) {
  const code = accessCode();
  // Скрытый код той же длины и с теми же дефисами: шрифт моноширинный, ничего не сдвигается
  return (
    <>
      <div className="code-line">
        <p className="code">{shown ? code : code.replace(/[^-]/g, "•")}</p>
        <Eye shown={shown} setShown={setShown} label={shown ? t.sync.hide : t.sync.show} />
      </div>
      <p className="hint">{hint}</p>
      <div className="chips">
        <Copy text={code} label={t.sync.copyCode} />
        <Keep />
      </div>
    </>
  );
}

/** Под этим именем код лежит в паролях браузера; одно имя — одна запись, новый код заменяет старый */
const keepName = () => ["Memoreto", getSnapshot().place].filter(Boolean).join(" · ");

/** «Сохранить в менеджере паролей»: отдаём код браузеру как пароль от Memoreto, а спросит человека уже он.
 * Chrome умеет это прямо; Safari и Firefox замечают отправленную форму с паролем, которая потом исчезла — её и показываем им */
export function Keep() {
  const [round, setRound] = useState(0);
  // Узнать, есть ли код в паролях уже, сайт не может: браузер на повтор молчит. Поэтому после нажатия просто подсказываем
  const [asked, setAsked] = useState(false);
  const save = async () => {
    setAsked(true);
    const W = window as unknown as { PasswordCredential?: new (x: { id: string; password: string; name: string }) => Credential };
    if (W.PasswordCredential && navigator.credentials?.store) {
      try { await navigator.credentials.store(new W.PasswordCredential({ id: keepName(), password: accessCode(), name: keepName() })); return; } catch { /* тогда как в Safari */ }
    }
    // Форма исчезает и сразу появляется снова: для браузера это «вход состоялся»
    setTimeout(() => setRound((x) => x + 1), 0);
  };
  return (
    <form key={round} className="keep" action="#" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input className="unseen" type="text" name="username" autoComplete="username" value={keepName()} readOnly tabIndex={-1} aria-hidden="true" />
      <input className="unseen" type="password" name="password" autoComplete="new-password" value={accessCode()} readOnly tabIndex={-1} aria-hidden="true" />
      <button className={asked ? "btn asked" : "btn"}>{t.sync.keep}</button>
      {asked && <small className="hint keep-hint">{t.sync.kept}</small>}
    </form>
  );
}

export function Copy({ text, label = t.common.copy, className = "btn" }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return <button className={className} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); })}>{done ? t.common.copied : label}</button>;
}

/** «Не помню пароль» при подключении: подсказку сервер отдаёт по одному коду */
function Forgot({ typed }: { typed: string }) {
  const [text, setText] = useState("");
  const look = async () => {
    if (!typed.trim()) return setText(t.sync.hintNoCode);
    setText(t.common.wait);
    try {
      const hint = await hintFor(typed);
      setText(hint ? t.lock.hint(hint) : t.sync.hintNone);
    } catch (e) {
      setText(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
  };
  return (
    <details onToggle={(e) => { if (e.currentTarget.open) void look(); }}>
      <summary>{t.lock.forgot}</summary>
      <p role="status">{text}</p>
      <p className="hint">{t.sync.hintElse}</p>
    </details>
  );
}

export function Join({ busy, hint = t.sync.joinHint, onCode, onClose }: { busy: boolean; hint?: string; onCode: (code: string, password: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [pw, setPw] = useState("");
  // Код, сохранённый без пароля, браузер подставит в поле пароля: переносим его на место
  if (!readCode(typed) && readCode(pw)) {
    setTyped(formatCode(readCode(pw)!));
    setPw("");
  }
  /** Здесь уже что-то есть: сначала говорим, что списки сложатся */
  const [own, setOwn] = useState("");
  const go = () => {
    const code = readCode(typed);
    // В коде ошибка — о ней скажет подключение; вернулись к своему же коду — складывать нечего
    const here = code && code !== readCode(accessCode()) ? contents(getSnapshot()).filter((x) => !x.startsWith("0 ")).join(", ") : "";
    if (here) setOwn(here); else onCode(typed, pw);
  };
  if (own) return (
    <div className="restore" data-busy>
      <p><b>{t.sync.joinOwn(own)}</b></p>
      <p>{t.sync.joinAdds}</p>
      <div className="chips"><button className="btn main" disabled={busy} onClick={() => { setOwn(""); onCode(typed, pw); }}>{t.sync.join}</button><button className="btn" disabled={busy} onClick={onClose}>{t.common.cancel}</button></div>
    </div>
  );
  return (
    <form className="restore" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <p className="hint">{hint}</p>
      <CodeInput value={typed} onChange={setTyped} label={t.sync.joinLabel} fill="username" />
      <input type="password" name="password" autoComplete="current-password" aria-label={t.sync.passwordJoin} placeholder={t.sync.passwordJoin} value={pw} onChange={(e) => setPw(e.target.value)} />
      <Forgot key={typed} typed={typed} />
      <div className="chips"><button className="btn main" disabled={busy || !typed.trim()}>{t.sync.join}</button><button type="button" className="btn" disabled={busy} onClick={onClose}>{t.common.cancel}</button></div>
    </form>
  );
}
