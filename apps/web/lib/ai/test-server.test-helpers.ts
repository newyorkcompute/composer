import { createTestDatabase, queryAs, signUp } from "@composer/database/test-database";

type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

/** The real tables and functions, called the way `serverClient().rpc` does. */
export class TestLedger {
  private constructor(readonly db: TestDatabase) {}

  static async create() {
    return new TestLedger(await createTestDatabase());
  }

  readonly rpc = async (name: string, params: Record<string, unknown>) => {
    const names = Object.keys(params);
    const places = names.map((param, index) => `${param} => $${index + 1}`).join(", ");
    try {
      const [row] = await queryAs<{ result: unknown }>(
        this.db,
        "service_role",
        `select public.${name}(${places}) as result`,
        Object.values(params),
      );
      return { data: row.result, error: null };
    } catch (error) {
      return { data: null, error };
    }
  };

  /** Starts over with one account, and returns its id. */
  async reset({ credits, source = "top_up" }: { credits: number; source?: string }) {
    await this.db.exec(`
      delete from auth.users;
      delete from public.ai_requests;
      delete from public.ai_spending_days;
      delete from public.ai_spending_alerts;
      delete from public.ai_limits;
      insert into public.ai_limits default values;
    `);
    const account = await signUp(this.db, "ana@example.com");
    if (credits > 0) {
      const { error } = await this.rpc("add_credits", {
        p_account: account,
        p_source: source,
        p_credits: credits,
        p_reference: `test:${account}`,
        p_expires_at: null,
      });
      if (error) throw error;
    }
    return account;
  }

  async requests() {
    const { rows } = await this.db.query<{
      kind: string;
      model: string;
      status: string;
      network: string;
      cost_micros: number;
      charged_micros: number;
    }>("select kind, model, status, network, cost_micros, charged_micros from public.ai_requests order by created_at");
    return rows;
  }
}
