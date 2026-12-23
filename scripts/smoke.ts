import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { chromium } from "playwright";

const connectionString = process.env.DATABASE_URL;
assert.ok(connectionString, "DATABASE_URL is required");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  const rows = await prisma.$queryRaw<{ value: number }[]>`SELECT 1::int AS value`;
  assert.equal(rows[0]?.value, 1);
  console.log("PostgreSQL / Prisma: OK");
} finally {
  await prisma.$disconnect();
}

const server = createServer((_request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end('<!doctype html><html><title>max26 smoke</title><h1 data-testid="status">Ready</h1></html>');
});
server.listen(0, "127.0.0.1");
try {
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${address.port}`);
    assert.equal(await page.getByTestId("status").textContent(), "Ready");
    console.log(`Chromium ${browser.version()}: OK`);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
