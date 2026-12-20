import { useState } from "react";
import { CodeInput } from "./CodeInput";
import { applyImport, fetchFromBot, ImportError, planImport, type Plan } from "./core/botimport";
import { t } from "./core/lang";
import { dateText, tasksCats } from "./core/words";
import { used } from "./core/usage";
import { flushed, getSnapshot, type Snapshot } from "./core/store";

const LEN = 12;
const counts = (p: Plan) => [...tasksCats(p.tasks, p.cats), t.counts.shop(p.shop)].filter((x) => !x.startsWith("0 ")).join(", ");

/** Импорт из бота. Виден только по адресу #import, пока веб-версия не открыта для всех. */
export function BotImport({ s }: { s: Snapshot }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [msg, setMsg] = useState("");

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setMsg("");
    try {
      await job();
    } catch (e) {
      console.error(e);
      setMsg(e instanceof ImportError ? e.message : "Не получилось скопировать. Попробуйте ещё раз с новым кодом.");
    }
    setBusy(false);
  };
  const look = () => run(async () => {
    const p = await planImport(await fetchFromBot(code));
    setCode("");
    if (p.changes.length) setPlan(p);
    else setMsg("Всё из бота здесь уже есть.");
  });
  const apply = () => run(async () => {
    await applyImport(plan!);
    await flushed();
    used("import");
    // Не записалось — об этом уже сказано вверху страницы
    if (!getSnapshot().error) setMsg(`Скопировано: ${counts(plan!)}. В боте они тоже остались.`);
    setPlan(null);
  });

  return (
    <section>
      <h2>Импорт дел из бота</h2>
      {plan ? (
        <>
          <p>Будет добавлено: {counts(plan)}.</p>
          {plan.late.length > 0 && <p>Просроченные, будут в своих днях: {plan.late.map((x) => `${x.title} (${dateText(x.day)})`).join(", ")}.</p>}
          {plan.skipped > 0 && <p className="hint">Уже есть здесь или удалено: {plan.skipped}. Это не добавится.</p>}
          {plan.nag > 0 && <p className="hint">Настойчивый режим не скопируется, дел с ним: {plan.nag}. Включите его в карточке дела галочкой «Напоминать каждые 5 минут».</p>}
          {plan.paused.length > 0 && <p className="hint">Выключены в боте и не скопируются: {plan.paused.join(", ")}.</p>}
          <div className="chips" data-busy>
            <button className="btn main" disabled={busy} onClick={() => void apply()}>Скопировать</button>
            <button className="btn" disabled={busy} onClick={() => setPlan(null)}>Отмена</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void look(); }}>
          <p className="hint">Напишите боту /web и введите код из ответа. Это копия: в боте всё останется как есть, и напоминания будут приходить оттуда тоже.</p>
          {!s.sync?.on && <p className="hint">Синхронизация здесь выключена: дела появятся только на этом устройстве.</p>}
          <CodeInput value={code} onChange={setCode} label="Код из бота" length={LEN} />
          <button className="btn main" disabled={busy || code.replaceAll("-", "").length !== LEN}>Показать, что скопируется</button>
        </form>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
