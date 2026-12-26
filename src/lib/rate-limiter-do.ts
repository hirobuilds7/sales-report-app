/**
 * 回数を数える Durable Object（Workers だけ・worker.ts から出す）
 * ------------------------------------------------------------------
 * 名前 "all" の1つだけを使う＝どの isolate・どの拠点から来ても、同じ1か所で順番に席を取る。
 * take() の中に await が無いので、途中に別の要求が割り込まない。
 */
import { DurableObject } from "cloudflare:workers";
import { takeSeats, type Seat } from "./seats";

export class RateLimiter extends DurableObject {
  private sql = this.ctx.storage.sql;

  constructor(...args: ConstructorParameters<typeof DurableObject>) {
    super(...args);
    this.sql.exec("CREATE TABLE IF NOT EXISTS seats (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)");
  }

  take(seats: Seat[]): number {
    const full = takeSeats(
      {
        get: (key) => Number(this.sql.exec("SELECT count FROM seats WHERE key = ?", key).toArray()[0]?.count ?? 0),
        set: (key, count, resetAt) =>
          void this.sql.exec("INSERT INTO seats VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count", key, count, resetAt),
      },
      seats,
    );
    // 終わった枠（IP アドレスを含む）は、次に席を取った時に消す
    if (full < 0) this.sql.exec("DELETE FROM seats WHERE reset_at <= ?", Date.now());
    return full;
  }
}
