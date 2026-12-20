/**
 * Точка входа. Stats виден только другим программам этого же аккаунта Cloudflare (бот, команда /stats и админка),
 * из интернета к нему не обратиться.
 */
import { WorkerEntrypoint } from "cloudflare:workers";
import app, { visits, type Env } from "./index";
import type { Counts, History } from "./visits";

export { Bell, Link, Ration, Space, Visits } from "./index";
export class Stats extends WorkerEntrypoint<Env> {
  async counts(): Promise<Counts> {
    return (await visits(this.env).fetch(new Request("https://visits/"))).json();
  }
  /** Для админки: суммы по дням. praiseLimit — от убранных нейропохвал, поле ждёт админка бота */
  async history(): Promise<History & { praiseLimit: number }> {
    return { ...((await (await visits(this.env).fetch(new Request("https://visits/history"))).json()) as History), praiseLimit: 0 };
  }
}
export default app;
