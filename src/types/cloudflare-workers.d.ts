/** 回数制限の Durable Object で使う分だけの型（全部入りの型は `npm run cf:typegen` で作れるが、1万行を超えるので置かない） */
declare module "cloudflare:workers" {
  type SqlStorage = { exec(query: string, ...bindings: (string | number)[]): { toArray(): Record<string, unknown>[] } };
  export class DurableObject {
    constructor(ctx: unknown, env: unknown);
    protected ctx: { storage: { sql: SqlStorage } };
  }
}
