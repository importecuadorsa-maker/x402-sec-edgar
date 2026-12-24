import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BASE_NETWORK,
  BASE_USDC,
  PAY_TO,
  VERSION,
  decode8kItems,
  extractFinancialsFromCompanyFacts,
  extractRecentFilings,
  handleRequest,
  normalizeCik,
  parseForm4Xml,
  resetTickerCacheForTests,
  resolveTickerRecord,
} from "./worker.js";

const MOCK_TICKERS = {
  "0": { cik_str: 1045810, ticker: "NVDA", title: "NVIDIA CORP" },
  "1": { cik_str: 1067983, ticker: "BRK-B", title: "BERKSHIRE HATHAWAY INC" },
};

const MOCK_SUBMISSIONS = {
  cik: "1045810",
  name: "NVIDIA CORP",
  tickers: ["NVDA"],
  exchanges: ["Nasdaq"],
  sic: "3674",
  sicDescription: "Semiconductors & Related Devices",
  filings: {
    recent: {
      form: ["8-K", "4", "10-Q", "4"],
      filingDate: ["2026-12-01", "2026-11-28", "2026-11-20", "2026-11-15"],
      reportDate: ["2026-12-01", "2026-11-26", "2026-10-25", "2026-11-13"],
      accessionNumber: ["0001045810-26-000101", "0001045810-26-000099", "0001045810-26-000090", "0001045810-26-000080"],
      primaryDocument: ["nvda-8k.htm", "xslF345X05/form4_sell.xml", "nvda-10q.htm", "form4_buy.xml"],
      primaryDocDescription: ["8-K", "FORM 4", "10-Q", "FORM 4"],
      items: [["2.02", "9.01"], [], [], []],
    },
  },
};

const MOCK_FACTS = {
  cik: 1045810,
  entityName: "NVIDIA CORP",
  facts: {
    "us-gaap": {
      Revenues: {
        units: {
          USD: [
            { form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 100000 },
            { form: "10-Q", fy: 2027, fp: "Q3", start: "2026-07-27", end: "2026-10-25", filed: "2026-11-20", val: 40000 },
          ],
        },
      },
      OperatingIncomeLoss: {
        units: {
          USD: [
            { form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 60000 },
            { form: "10-Q", fy: 2027, fp: "Q3", start: "2026-07-27", end: "2026-10-25", filed: "2026-11-20", val: 25000 },
          ],
        },
      },
      NetIncomeLoss: {
        units: {
          USD: [
            { form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 50000 },
            { form: "10-Q", fy: 2027, fp: "Q3", start: "2026-07-27", end: "2026-10-25", filed: "2026-11-20", val: 21000 },
          ],
        },
      },
      CashAndCashEquivalentsAtCarryingValue: {
        units: { USD: [{ form: "10-K", end: "2026-01-25", filed: "2026-02-25", val: 30000 }] },
      },
      LongTermDebtNoncurrent: {
        units: { USD: [{ form: "10-K", end: "2026-01-25", filed: "2026-02-25", val: 8000 }] },
      },
    },
  },
};

const FORM4_SELL_XML = `<?xml version="1.0"?>
<ownershipDocument>
  <issuer><issuerCik>0001045810</issuerCik><issuerName>NVIDIA CORP</issuerName><issuerTradingSymbol>NVDA</issuerTradingSymbol></issuer>
  <reportingOwner>
    <reportingOwnerId><rptOwnerCik>0001111111</rptOwnerCik><rptOwnerName>Huang Jen Hsun</rptOwnerName></reportingOwnerId>
    <reportingOwnerRelationship><isDirector>1</isDirector><isOfficer>1</isOfficer><isTenPercentOwner>0</isTenPercentOwner><officerTitle>President and CEO</officerTitle></reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>
      <securityTitle><value>Common Stock</value></securityTitle>
      <transactionDate><value>2026-11-26</value></transactionDate>
      <transactionCoding><transactionCode>S</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>1000</value></transactionShares>
        <transactionPricePerShare><value>140.50</value></transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>D</value></transactionAcquiredDisposedCode>
      </transactionAmounts>
      <postTransactionAmounts><sharesOwnedFollowingTransaction><value>75000000</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
    </nonDerivativeTransaction>
  </nonDerivativeTable>
</ownershipDocument>`;

const FORM4_BUY_XML = `<?xml version="1.0"?>
<ownershipDocument>
  <issuer><issuerCik>0001045810</issuerCik><issuerName>NVIDIA CORP</issuerName><issuerTradingSymbol>NVDA</issuerTradingSymbol></issuer>
  <reportingOwner>
    <reportingOwnerId><rptOwnerCik>0002222222</rptOwnerCik><rptOwnerName>Director Jane Doe</rptOwnerName></reportingOwnerId>
    <reportingOwnerRelationship><isDirector>1</isDirector><isOfficer>0</isOfficer><isTenPercentOwner>0</isTenPercentOwner></reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>
      <securityTitle><value>Common Stock</value></securityTitle>
      <transactionDate><value>2026-11-13</value></transactionDate>
      <transactionCoding><transactionCode>P</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>200</value></transactionShares>
        <transactionPricePerShare><value>135.00</value></transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode>
      </transactionAmounts>
      <postTransactionAmounts><sharesOwnedFollowingTransaction><value>5200</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
    </nonDerivativeTransaction>
  </nonDerivativeTable>
</ownershipDocument>`;

function createMockFetch() {
  return async (url) => {
    const u = String(url);
    if (u.endsWith("/company_tickers.json")) {
      return new Response(JSON.stringify(MOCK_TICKERS), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.endsWith("/CIK0001045810.json") && u.includes("/submissions/")) {
      return new Response(JSON.stringify(MOCK_SUBMISSIONS), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.endsWith("/CIK0001045810.json") && u.includes("/companyfacts/")) {
      return new Response(JSON.stringify(MOCK_FACTS), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.endsWith("/form4_sell.xml")) {
      return new Response(FORM4_SELL_XML, { status: 200, headers: { "Content-Type": "application/xml" } });
    }
    if (u.endsWith("/form4_buy.xml")) {
      return new Response(FORM4_BUY_XML, { status: 200, headers: { "Content-Type": "application/xml" } });
    }
    if (u.endsWith("/verify")) {
      return new Response(JSON.stringify({ isValid: true }), { status: 200 });
    }
    if (u.endsWith("/settle")) {
      return new Response(JSON.stringify({ success: true, transaction: "0xmockedsec01" }), { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  };
}

// 1. Ticker & CIK normalization + dot/dash handling
assert.equal(normalizeCik("1045810"), "0001045810");
assert.equal(normalizeCik("abc"), null);
const brk = resolveTickerRecord(MOCK_TICKERS, "BRK.B");
assert.equal(brk.cik, "0001067983");
assert.equal(brk.ticker, "BRK-B");

// 2. 8-K item decoding and filing extraction (strips xsl prefix on Form 4)
const decoded = decode8kItems(["2.02", "9.01"]);
assert.match(decoded.item_descriptions[0].description, /Earnings/);
const filingsOut = extractRecentFilings(MOCK_SUBMISSIONS, { forms: "8-K,10-Q", limit: 5 });
assert.equal(filingsOut.count, 2);
assert.equal(filingsOut.filings[0].form, "8-K");
assert.equal(filingsOut.filings[0].item_descriptions[0].code, "2.02");

// 3. XBRL financials extraction and margin computation
const finOut = extractFinancialsFromCompanyFacts(MOCK_FACTS);
assert.equal(finOut.annual_10k.revenue_usd, 100000);
assert.equal(finOut.annual_10k.operating_margin_pct, 60);
assert.equal(finOut.annual_10k.net_margin_pct, 50);
assert.equal(finOut.annual_10k.net_cash_minus_debt_usd, 22000);
assert.equal(finOut.quarterly_10q.revenue_usd, 40000);

// 4. Form 4 XML parser math
const p4 = parseForm4Xml(FORM4_SELL_XML);
assert.equal(p4.reporting_owner.name, "Huang Jen Hsun");
assert.equal(p4.reporting_owner.is_officer, true);
assert.equal(p4.open_market_sell_shares, 1000);
assert.equal(p4.open_market_sell_usd, 140500);

// 5. Health & free lookup-cik endpoint
resetTickerCacheForTests();
const mockFetch = createMockFetch();
const rHealth = await handleRequest(new Request("https://sec.example/health"), {}, mockFetch);
assert.equal(rHealth.status, 200);
const hJson = await rHealth.json();
assert.equal(hJson.service, "x402-sec-edgar");
assert.equal(hJson.payTo, PAY_TO);

const rLookup = await handleRequest(new Request("https://sec.example/v1/sec/lookup-cik?ticker=nvda"), {}, mockFetch);
assert.equal(rLookup.status, 200);
const lJson = await rLookup.json();
assert.equal(lJson.cik, "0001045810");
assert.equal(lJson.ticker, "NVDA");

// 6. Unpaid 402 + strict x402 v2 + PayAI Bazaar Draft 2020-12 schema
const r402 = await handleRequest(new Request("https://sec.example/v1/sec/insider-trades?ticker=NVDA"), {}, mockFetch);
assert.equal(r402.status, 402);
const b64Hdr = r402.headers.get("PAYMENT-REQUIRED");
assert.ok(b64Hdr);
const prJson = JSON.parse(Buffer.from(b64Hdr, "base64").toString("utf8"));
assert.equal(prJson.x402Version, 2);
assert.equal(prJson.accepts[0].network, BASE_NETWORK);
assert.equal(prJson.accepts[0].asset, BASE_USDC);
assert.equal(prJson.accepts[0].amount, "40000");
assert.equal(prJson.accepts[0].maxAmountRequired, undefined);
assert.equal(prJson.extensions.bazaar.schema.$schema, "https://json-schema.org/draft/2020-12/schema");

// 7. Paid insider-trades end-to-end with mocked facilitator & Form 4 XML
const fakeSig = Buffer.from(JSON.stringify({ x402Version: 2, payload: { signature: "0xabc" } })).toString("base64");
const rPaid = await handleRequest(
  new Request("https://sec.example/v1/sec/insider-trades?ticker=NVDA&limit=5", {
    headers: { "PAYMENT-SIGNATURE": fakeSig },
  }),
  {},
  mockFetch
);
assert.equal(rPaid.status, 200);
assert.ok(rPaid.headers.get("PAYMENT-RESPONSE"));
const paidJson = await rPaid.json();
assert.equal(paidJson.paid, true);
assert.equal(paidJson.result.filings_parsed, 2);
assert.equal(paidJson.result.summary.open_market_buy_usd, 27000);
assert.equal(paidJson.result.summary.open_market_sell_usd, 140500);
assert.equal(paidJson.result.summary.net_open_market_usd, -113500);
assert.equal(paidJson.result.summary.signal, "NET_INSIDER_SELL");

// 8. Streamable HTTP MCP initialize, tools/list, unpaid 402, and paid tools/call
const rMcpInit = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  }),
  {},
  mockFetch
);
assert.equal(rMcpInit.status, 200);

const rMcpList = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  }),
  {},
  mockFetch
);
const listJson = await rMcpList.json();
assert.equal(listJson.result.tools.length, 4);

const rMcpPaid = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": fakeSig },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_sec_financials", arguments: { ticker: "NVDA" } },
    }),
  }),
  {},
  mockFetch
);
assert.equal(rMcpPaid.status, 200);
const mcpFinJson = await rMcpPaid.json();
assert.equal(mcpFinJson.result.structuredContent.annual_10k.revenue_usd, 100000);

// 9. Bad input rejected with 400; bare URL returns 402 for x402scan origin discovery
for (const barePath of ["/v1/sec/filings", "/v1/sec/financials", "/v1/sec/insider-trades"]) {
  const rBare = await handleRequest(new Request(`https://sec.example${barePath}`), {}, mockFetch);
  assert.equal(rBare.status, 402);
  assert.ok(rBare.headers.get("PAYMENT-REQUIRED"));
}
const rPaidMissingTicker = await handleRequest(
  new Request("https://sec.example/v1/sec/filings", { headers: { "PAYMENT-SIGNATURE": fakeSig } }),
  {},
  mockFetch
);
assert.equal(rPaidMissingTicker.status, 400);
const rBad = await handleRequest(new Request("https://sec.example/v1/sec/filings?ticker="), {}, mockFetch);
assert.equal(rBad.status, 400);

// 10. Registry manifests (server.json <= 100 chars + websiteUrl, glama.json) & CORS headers
const serverJson = JSON.parse(readFileSync(new URL("./server.json", import.meta.url), "utf8"));
assert.equal(serverJson.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
assert.ok(serverJson.description.length <= 100);
assert.equal(serverJson.websiteUrl, "https://x402-sec-edgar.xiaolin-tools.workers.dev");
assert.equal(serverJson.version, VERSION);

const glamaJson = JSON.parse(readFileSync(new URL("./glama.json", import.meta.url), "utf8"));
assert.equal(glamaJson.$schema, "https://glama.ai/mcp/schemas/server.json");
assert.ok(glamaJson.maintainers.includes("importecuadorsa-maker"));

assert.ok(rHealth.headers.get("Access-Control-Allow-Headers").includes("Mcp-Protocol-Version"));
assert.ok(rHealth.headers.get("Access-Control-Expose-Headers").includes("Mcp-Session-Id"));

// 11. New discovery endpoints: /.well-known/x402, /openapi.json, SEP-2127 server card, A2A agent card & 405 on GET/DELETE /mcp
const rWkX402 = await handleRequest(new Request("https://sec.example/.well-known/x402"), {}, mockFetch);
assert.equal(rWkX402.status, 200);
const wkX402 = await rWkX402.json();
assert.equal(wkX402.version, 1);
assert.deepEqual(wkX402.resources, [
  "https://sec.example/v1/sec/filings",
  "https://sec.example/v1/sec/financials",
  "https://sec.example/v1/sec/insider-trades",
]);
assert.ok(wkX402.instructions.length > 10);

const rOpenApi = await handleRequest(new Request("https://sec.example/openapi.json"), {}, mockFetch);
assert.equal(rOpenApi.status, 200);
const openapi = await rOpenApi.json();
assert.equal(openapi.openapi, "3.1.0");
assert.equal(openapi.paths["/v1/sec/filings"].get["x-payment-info"].price.amount, "0.020");
assert.equal(openapi.paths["/v1/sec/financials"].get["x-payment-info"].price.amount, "0.030");
assert.equal(openapi.paths["/v1/sec/insider-trades"].get["x-payment-info"].price.amount, "0.040");
assert.ok(openapi.paths["/v1/sec/filings"].get.responses["402"]);
assert.ok(openapi.paths["/v1/sec/lookup-cik"].get.responses["200"]);

for (const cardPath of ["/.well-known/mcp/server-card.json", "/mcp/server-card"]) {
  const rCard = await handleRequest(new Request(`https://sec.example${cardPath}`), {}, mockFetch);
  assert.equal(rCard.status, 200);
  const card = await rCard.json();
  assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
  assert.ok(card.description.length <= 100);
  assert.equal(card.remotes[0].type, "streamable-http");
  assert.equal(card.remotes[0].url, "https://sec.example/mcp");
  assert.equal("tools" in card, false);
}

const rAgentCard = await handleRequest(new Request("https://sec.example/.well-known/agent-card.json"), {}, mockFetch);
assert.equal(rAgentCard.status, 200);
const agentCard = await rAgentCard.json();
assert.equal(agentCard.url, "https://sec.example");
assert.deepEqual(agentCard.capabilities, { streaming: false, pushNotifications: false });
assert.ok(agentCard.skills.length >= 3);

for (const m of ["GET", "DELETE"]) {
  const r405 = await handleRequest(new Request("https://sec.example/mcp", { method: m }), {}, mockFetch);
  assert.equal(r405.status, 405);
  assert.equal(r405.headers.get("Allow"), "POST, OPTIONS");
}

// 12. Tool annotations & @x402/mcp unpaid envelope (402 default & 200 when x402/mcp-v2=true)
for (const t of listJson.result.tools) {
  assert.equal(t.annotations.readOnlyHint, true);
  assert.equal(t.annotations.openWorldHint, true);
}

const rMcpUnpaid = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_sec_financials", arguments: { ticker: "NVDA" } },
    }),
  }),
  {},
  mockFetch
);
assert.equal(rMcpUnpaid.status, 402);
assert.ok(rMcpUnpaid.headers.get("PAYMENT-REQUIRED"));
const unpaidBody = await rMcpUnpaid.json();
assert.equal(unpaidBody.id, 4);
assert.equal(unpaidBody.result.isError, true);
assert.equal(unpaidBody.result.structuredContent.x402Version, 2);

const rMcpUnpaidV2 = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "get_sec_financials", arguments: { ticker: "NVDA" }, _meta: { "x402/mcp-v2": true } },
    }),
  }),
  {},
  mockFetch
);
assert.equal(rMcpUnpaidV2.status, 200);
assert.ok(rMcpUnpaidV2.headers.get("PAYMENT-REQUIRED"));
const unpaidV2Body = await rMcpUnpaidV2.json();
assert.equal(unpaidV2Body.result.isError, true);
assert.equal(unpaidV2Body.result.structuredContent.x402Version, 2);

// 13. Native @x402/mcp JS object in params._meta["x402/payment"] + result._meta["x402/payment-response"]
assert.equal(mcpFinJson.result._meta["x402/payment-response"].success, true);
assert.equal(mcpFinJson.result._meta["x402/payment-response"].network, BASE_NETWORK);

const rMcpPaidMetaObj = await handleRequest(
  new Request("https://sec.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "get_sec_financials",
        arguments: { ticker: "NVDA" },
        _meta: { "x402/payment": { x402Version: 2, payload: { signature: "0xmetaobj" } } },
      },
    }),
  }),
  {},
  mockFetch
);
assert.equal(rMcpPaidMetaObj.status, 200);
assert.ok(rMcpPaidMetaObj.headers.get("PAYMENT-RESPONSE"));
const mcpMetaFinJson = await rMcpPaidMetaObj.json();
assert.equal(mcpMetaFinJson.result.structuredContent.annual_10k.revenue_usd, 100000);
assert.equal(mcpMetaFinJson.result._meta["x402/payment-response"].success, true);
assert.equal(mcpMetaFinJson.result._meta["x402/payment-response"].settlement.transaction, "0xmockedsec01");

// 14. Cross-concept XBRL tag switch regression (e.g. NVDA switching between RevenueFromContract... & Revenues)
const SWITCHED_TAG_FACTS = {
  cik: 1045810,
  entityName: "NVIDIA CORP",
  facts: {
    "us-gaap": {
      RevenueFromContractWithCustomerExcludingAssessedTax: {
        units: {
          USD: [{ form: "10-K", fy: 2023, fp: "FY", start: "2022-01-31", end: "2023-01-29", filed: "2023-02-24", val: 26914000000 }],
        },
      },
      Revenues: {
        units: {
          USD: [{ form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 215938000000 }],
        },
      },
      OperatingIncomeLoss: {
        units: {
          USD: [{ form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 130387000000 }],
        },
      },
      NetIncomeLoss: {
        units: {
          USD: [{ form: "10-K", fy: 2026, fp: "FY", start: "2025-01-27", end: "2026-01-25", filed: "2026-02-25", val: 120067000000 }],
        },
      },
    },
  },
};
const switchedOut = extractFinancialsFromCompanyFacts(SWITCHED_TAG_FACTS);
assert.equal(switchedOut.annual_10k.revenue_usd, 215938000000);
assert.equal(switchedOut.annual_10k.operating_margin_pct, 60.38);
assert.equal(switchedOut.annual_10k.net_margin_pct, 55.6);

console.log("ALL 14 x402-sec-edgar TESTS PASSED");
