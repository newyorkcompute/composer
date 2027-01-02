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

/** Whether a row passes a filter on one of its columns, or on `profiles.handle` and the like, in rows that belong to it. */
function rowPasses(row: Row, path: string[], filter: string): boolean {
  const value = row[path[0]];
  if (path.length === 1) return passes(value, filter);
  return [value].flat().some((inner) => rowPasses(inner as Row, path.slice(1), filter));
}

/**
 * Answers what the server asks of Supabase with these rows, filtered, sorted and cut as Supabase does. An update
 * changes them, a new row joins them and a deletion takes them out. Rows that belong to another are written inside it, as Supabase gives them.
 */
export function fakeTables(tables: Record<string, Row[]>) {
  vi.stubEnv("SUPABASE_URL", "https://database.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, request?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input));
    const method = request?.method ?? "GET";
    const table = tables[pathname.replace("/rest/v1/", "")];
    if (!table || !["GET", "HEAD", "PATCH", "POST", "DELETE"].includes(method)) throw new Error(`Unexpected ${method} ${pathname}`);

    if (method === "POST") {
      table.push(JSON.parse(String(request?.body)));
      return new Response(null, { status: 201 });
    }

    const select = searchParams.get("select") ?? "";
    const filters = [...searchParams]
      .filter(([name]) => !["select", "order", "limit"].includes(name))
      .map(([name, filter]) => ({ path: name.split("."), filter }))
      // Without `!inner`, a filter on rows inside a row leaves the row itself in.
      .filter(({ path }) => path.slice(0, -1).every((name) => new RegExp(`\\b${name}(!\\w+)*!inner\\(`).test(select)));
    let rows = table.filter((row) => filters.every(({ path, filter }) => rowPasses(row, path, filter)));

    if (method === "PATCH") for (const row of rows) Object.assign(row, JSON.parse(String(request?.body)));
    if (method === "DELETE") for (const row of rows) table.splice(table.indexOf(row), 1);
    if (method === "HEAD") return new Response(null, { headers: { "content-range": `*/${rows.length}` } });
    const order = searchParams.get("order");
    if (order) {
      const [column, direction] = order.split(".");
      const sign = direction === "desc" ? -1 : 1;
      rows = rows.toSorted((a, b) => sign * (String(a[column]) < String(b[column]) ? -1 : 1));
    }
    const limit = searchParams.get("limit");
    if (limit) rows = rows.slice(0, Number(limit));
    return Response.json(rows);
  });
}
