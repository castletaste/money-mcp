import { parseArgs } from "node:util";
import { createConnection } from "./db/connection.js";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import { ServiceError } from "./services/errors.js";
import {
  healthCheck,
  setCurrency,
  listTags,
  createTag,
  deleteTag,
  listCategories,
  createCategory,
  deleteCategory,
  addTransaction,
  listTransactions,
  deleteTransaction,
  getSummary,
  setBudget,
  getBudgetStatus,
  deleteBudget,
} from "./services/index.js";
import type { Database } from "./db/connection.js";

// --- Formatting helpers ---

function formatTable(
  headers: string[],
  rows: string[][],
): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");
  const fmt = (row: string[]) =>
    row.map((c, i) => (c ?? "").padEnd(widths[i])).join(" | ");
  return [fmt(headers), sep, ...rows.map(fmt)].join("\n");
}

function die(msg: string): never {
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(1);
}

// --- Commands ---

async function cmdHealth(db: Database) {
  const r = await healthCheck(db);
  console.log(`Status:            ${r.status}`);
  console.log(`Schema version:    ${r.schema_version ?? "N/A"}`);
  console.log(`Default currency:  ${r.default_currency ?? "N/A"}`);
  console.log(`Transactions:      ${r.transaction_count}`);
  console.log(`Categories:        ${r.category_count}`);
}

async function cmdCurrency(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const code = positionals[0];
  if (!code) die("Usage: mcp-money-cli currency <CODE>");
  const r = await setCurrency(db, { currency: code });
  console.log(`Default currency set to ${r.currency}`);
}

async function cmdTags(db: Database) {
  const rows = await listTags(db);
  if (rows.length === 0) {
    console.log("No tags found.");
    return;
  }
  console.log(
    formatTable(
      ["ID", "Name", "Created"],
      rows.map((t) => [t.id, t.name, t.createdAt.toISOString()]),
    ),
  );
}

async function cmdTagNew(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const name = positionals[0];
  if (!name) die("Usage: mcp-money-cli tag:new <name>");
  const r = await createTag(db, { name });
  console.log(`Created tag "${r.name}" (${r.id})`);
}

async function cmdTagDelete(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const id = positionals[0];
  if (!id) die("Usage: mcp-money-cli tag:delete <id>");
  const r = await deleteTag(db, { id });
  console.log(r.message);
}

async function cmdCategories(db: Database) {
  const groups = await listCategories(db);
  for (const g of groups) {
    console.log(`\n${g.type.toUpperCase()}:`);
    console.log(
      formatTable(
        ["ID", "Name", "Parent"],
        g.categories.map((c) => [
          c.id,
          c.name,
          c.parentName ?? "-",
        ]),
      ),
    );
  }
}

async function cmdCategoryNew(db: Database, args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      name: { type: "string" },
      type: { type: "string" },
      parent: { type: "string" },
    },
    strict: false,
  });
  if (!values.name || !values.type) die("Usage: mcp-money-cli category:new --name <name> --type <expense|income> [--parent <id>]");
  const r = await createCategory(db, {
    name: values.name,
    type: values.type as "expense" | "income",
    parent_id: values.parent,
  });
  console.log(`Created category "${r.name}" (${r.id}) type=${r.type}`);
}

async function cmdCategoryDelete(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const id = positionals[0];
  if (!id) die("Usage: mcp-money-cli category:delete <id>");
  const r = await deleteCategory(db, { id });
  console.log(r.message);
}

async function cmdAdd(db: Database, args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    options: {
      type: { type: "string" },
      currency: { type: "string" },
      category: { type: "string" },
      description: { type: "string", short: "d" },
      date: { type: "string" },
      tag: { type: "string", multiple: true },
    },
    allowPositionals: true,
    strict: false,
  });
  const amount = Number(positionals[0]);
  if (!positionals[0] || isNaN(amount) || amount <= 0)
    die("Usage: mcp-money-cli add <amount> [--type expense|income] [--currency USD] [--category <id>] [-d <desc>] [--date <iso>] [--tag <tag>...]");

  const r = await addTransaction(db, {
    amount,
    type: values.type as "expense" | "income" | undefined,
    currency: values.currency,
    category_id: values.category,
    description: values.description,
    date: values.date,
    tags: values.tag,
  });

  const sign = r.amount.startsWith("-") ? "" : "+";
  console.log(`${sign}${r.amount} ${r.currency}  ${r.description ?? ""}  ${r.date.toISOString().slice(0, 10)}`);
  console.log(`ID: ${r.id}`);
  if (r.tags.length > 0)
    console.log(`Tags: ${r.tags.map((t) => t.name).join(", ")}`);
}

async function cmdList(db: Database, args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      category: { type: "string" },
      tag: { type: "string" },
      currency: { type: "string" },
      limit: { type: "string" },
      offset: { type: "string" },
    },
    strict: false,
  });

  const result = await listTransactions(db, {
    date_from: values.from,
    date_to: values.to,
    category_id: values.category,
    tag: values.tag,
    currency: values.currency,
    limit: values.limit ? Number(values.limit) : undefined,
    offset: values.offset ? Number(values.offset) : undefined,
  });

  if (result.length === 0) {
    console.log("No transactions found.");
    return;
  }

  console.log(
    formatTable(
      ["Date", "Amount", "Cur", "Description", "Category", "Tags"],
      result.map((t) => [
        t.date.toISOString().slice(0, 10),
        t.amount,
        t.currency,
        t.description ?? "",
        t.categoryName ?? "-",
        t.tags.map((tg) => tg.name).join(","),
      ]),
    ),
  );
  console.log(`\n${result.length} transaction(s)`);
}

async function cmdDelete(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const id = positionals[0];
  if (!id) die("Usage: mcp-money-cli delete <id>");
  const r = await deleteTransaction(db, { id });
  console.log(r.message);
}

async function cmdSummary(db: Database, args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      category: { type: "string" },
    },
    strict: false,
  });
  if (!values.from || !values.to)
    die("Usage: mcp-money-cli summary --from <date> --to <date> [--category <id>]");

  const r = await getSummary(db, {
    date_from: values.from,
    date_to: values.to,
    category_id: values.category,
  });

  console.log(`Period: ${r.period.from} to ${r.period.to}\n`);

  if (r.totals.length > 0) {
    console.log("Totals:");
    for (const t of r.totals) {
      console.log(`  ${t.currency}: income ${t.income}, expenses ${t.expenses}, net ${t.net} (${t.count} tx)`);
    }
  }

  if (r.categoryBreakdown.length > 0) {
    console.log("\nBy category:");
    console.log(
      formatTable(
        ["Category", "Type", "Currency", "Total", "Count", "Average"],
        r.categoryBreakdown.map((c) => [
          c.categoryName ?? "(uncategorized)",
          c.categoryType ?? "-",
          c.currency,
          c.total,
          String(c.count),
          c.average,
        ]),
      ),
    );
  }
}

async function cmdBudgetSet(db: Database, args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      category: { type: "string" },
      amount: { type: "string" },
      month: { type: "string" },
    },
    strict: false,
  });
  if (!values.category || !values.amount || !values.month)
    die("Usage: mcp-money-cli budget set --category <id> --amount <num> --month <YYYY-MM-DD>");

  const r = await setBudget(db, {
    category_id: values.category,
    amount: Number(values.amount),
    start_date: values.month,
  });
  console.log(`Budget ${r._action}: ${r.amount} for ${r.startDate} (${r.id})`);
}

async function cmdBudgetStatus(db: Database, args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      month: { type: "string" },
      category: { type: "string" },
    },
    strict: false,
  });

  const r = await getBudgetStatus(db, {
    month: values.month,
    category_id: values.category,
  });

  console.log(`Budget status for ${r.month}\n`);

  if (r.budgets.length === 0) {
    console.log(r.message ?? "No budgets found.");
    return;
  }

  for (const b of r.budgets) {
    console.log(`${b.categoryName} — budget: ${b.budgetAmount}`);
    if (b.currencies.length === 0) {
      console.log("  No spending");
    }
    for (const c of b.currencies) {
      const flag = c.overBudget ? " OVER!" : "";
      console.log(`  ${c.currency}: spent ${c.spent}, remaining ${c.remaining} (${c.percentUsed}%)${flag}`);
    }
  }
}

async function cmdBudgetDelete(db: Database, args: string[]) {
  const { positionals } = parseArgs({ args, allowPositionals: true, strict: false });
  const id = positionals[0];
  if (!id) die("Usage: mcp-money-cli budget delete <id>");
  const r = await deleteBudget(db, { id });
  console.log(r.message);
}

// --- Usage ---

function printUsage() {
  console.log(`mcp-money-cli — Personal finance CLI

Usage: mcp-money-cli <command> [options]

Commands:
  health                     Check database status
  currency <CODE>            Set default currency
  tags                       List all tags
  tag:new <name>             Create a tag
  tag:delete <id>            Delete a tag
  categories                 List all categories
  category:new               Create a category (--name, --type, [--parent])
  category:delete <id>       Delete a category
  add <amount>               Add a transaction (--type, --currency, --category, -d, --date, --tag)
  list                       List transactions (--from, --to, --category, --tag, --currency, --limit, --offset)
  delete <id>                Delete a transaction
  summary                    Financial summary (--from, --to, [--category])
  budget set                 Set budget (--category, --amount, --month)
  budget status              Budget status ([--month], [--category])
  budget delete <id>         Delete a budget`);
}

// --- Main ---

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const subArgs = args.slice(1);

  if (!command || command === "--help" || command === "-h") {
    printUsage();
    process.exit(0);
  }

  // Handle "budget" subcommands
  let cmd = command;
  let cmdArgs = subArgs;
  if (command === "budget") {
    const sub = subArgs[0];
    if (sub === "set" || sub === "status" || sub === "delete") {
      cmd = `budget:${sub}`;
      cmdArgs = subArgs.slice(1);
    } else {
      die(`Unknown budget subcommand: ${sub ?? "(none)"}. Use: set, status, delete`);
    }
  }

  const { db, sql } = createConnection();

  try {
    await migrate(sql);
    await seed(sql);

    switch (cmd) {
      case "health":
        await cmdHealth(db);
        break;
      case "currency":
        await cmdCurrency(db, cmdArgs);
        break;
      case "tags":
        await cmdTags(db);
        break;
      case "tag:new":
        await cmdTagNew(db, cmdArgs);
        break;
      case "tag:delete":
        await cmdTagDelete(db, cmdArgs);
        break;
      case "categories":
        await cmdCategories(db);
        break;
      case "category:new":
        await cmdCategoryNew(db, cmdArgs);
        break;
      case "category:delete":
        await cmdCategoryDelete(db, cmdArgs);
        break;
      case "add":
        await cmdAdd(db, cmdArgs);
        break;
      case "list":
        await cmdList(db, cmdArgs);
        break;
      case "delete":
        await cmdDelete(db, cmdArgs);
        break;
      case "summary":
        await cmdSummary(db, cmdArgs);
        break;
      case "budget:set":
        await cmdBudgetSet(db, cmdArgs);
        break;
      case "budget:status":
        await cmdBudgetStatus(db, cmdArgs);
        break;
      case "budget:delete":
        await cmdBudgetDelete(db, cmdArgs);
        break;
      default:
        die(`Unknown command: ${cmd}. Run with --help for usage.`);
    }
  } catch (err) {
    if (err instanceof ServiceError) {
      die(err.message);
    }
    throw err;
  } finally {
    await sql.end();
  }
}

main();
