import { vi } from "vitest";

type Row = Record<string, unknown>;

const same = (value: unknown, text: string) => String(value) === text;

/** Whether a value passes one of Supabase's filters, such as `eq.ana` or `not.in.(a,b)`. */
function passes(value: unknown, filter: string): boolean {
  const [operator, ...rest] = filter.split(".");
  const operand = rest.join(".");
  switch (operator) {
    case "not":
      // As in SQL, an empty value passes only `is`.
      return !passes(value, operand) && (value !== null || operand.startsWith("is."));
    case "eq":
      return same(value, operand);
    case "neq":
      return value !== null && !same(value, operand);
    case "is":
      return same(value, operand);
    case "in":
      return operand.slice(1, -1).split(",").some((option) => same(value, option));
    default:
      throw new Error(`The stand-in for Supabase doesn't know the filter ${filter}.`);
  }
}

/** Answers what the server reads from Supabase with these rows, filtered, sorted and cut as Supabase does. */
export function fakeTables(tables: Record<string, Row[]>) {
  vi.stubEnv("SUPABASE_URL", "https://database.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, request?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input));
    const table = tables[pathname.replace("/rest/v1/", "")];
    if (!table || (request?.method ?? "GET") !== "GET") throw new Error(`Unexpected ${request?.method} ${pathname}`);
    const { select: _, order, limit, ...filters } = Object.fromEntries(searchParams);
    let rows = table.filter((row) => Object.entries(filters).every(([column, filter]) => passes(row[column], filter)));
    if (order) {
      const [column, direction] = order.split(".");
      const sign = direction === "desc" ? -1 : 1;
      rows = rows.toSorted((a, b) => sign * (String(a[column]) < String(b[column]) ? -1 : 1));
    }
    if (limit) rows = rows.slice(0, Number(limit));
    return Response.json(rows);
  });
}
