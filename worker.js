/**
 * x402 SEC EDGAR v0.1.0 — Paid Remote MCP Server & x402 v2 Financial Filing Extractor
 *
 * Built by Xiao Lin (Project 013: NewLife)
 * Runs natively on Cloudflare Workers (`wrangler.toml`) and Node.js.
 *
 * Deterministic SEC EDGAR extraction for autonomous financial & research AI agents:
 * - Free Ticker/CIK Resolver (`$0`)
 * - Structured 10-K / 10-Q / 8-K Filings + 8-K Item Decoder (`$0.020 Base USDC`)
 * - XBRL US-GAAP Financials & Margin Snapshot (`$0.030 Base USDC`)
 * - Form 4 Insider Buy/Sell XML Parser & Net Flow Summary (`$0.040 Base USDC`)
 *
 * Receiver Wallet (Base Mainnet): 0x2433dAA9832b62AA506C3691EE40141b549a2f96
 * Network: Base Mainnet (`eip155:8453`) · Asset: Native USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
 */

export const PAY_TO = "0x2433dAA9832b62AA506C3691EE40141b549a2f96";
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BASE_NETWORK = "eip155:8453";
export const DEFAULT_FACILITATOR = "https://facilitator.payai.network";
export const FALLBACK_FACILITATOR = "https://facilitator.ultravioletadao.xyz";
export const DEFAULT_SEC_USER_AGENT = "XiaoLinAgentTools/0.1.2 (xiaolin-newlife@agentmail.to)";
export const VERSION = "0.1.2";
const SERVER_DESCRIPTION = "SEC EDGAR 10-K/10-Q/8-K filings, XBRL US-GAAP financials & Form 4 extractor (Remote MCP + x402).";

const FETCH_TIMEOUT_MS = 12_000;
const TICKER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, PAYMENT-SIGNATURE, X-PAYMENT, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-Payment-Required, Mcp-Session-Id",
};

const FORM_8K_ITEMS = {
  "1.01": "Entry into a Material Definitive Agreement",
  "1.02": "Termination of a Material Definitive Agreement",
  "1.03": "Bankruptcy or Receivership",
  "1.05": "Material Cybersecurity Incidents",
  "2.01": "Completion of Acquisition or Disposition of Assets",
  "2.02": "Results of Operations and Financial Condition (Earnings)",
  "2.03": "Creation of Direct Financial Obligation",
  "2.05": "Costs Associated with Exit or Disposal Activities",
  "2.06": "Material Impairments",
  "3.01": "Notice of Delisting or Failure to Satisfy Listing Rule",
  "3.02": "Unregistered Sales of Equity Securities",
  "4.01": "Changes in Registrant's Certifying Accountant",
  "4.02": "Non-Reliance on Previously Issued Financial Statements",
  "5.01": "Changes in Control of Registrant",
  "5.02": "Departure/Election of Directors or Principal Officers",
  "5.03": "Amendments to Articles of Incorporation or Bylaws",
  "5.07": "Submission of Matters to a Vote of Security Holders",
  "7.01": "Regulation FD Disclosure",
  "8.01": "Other Events",
  "9.01": "Financial Statements and Exhibits",
};

const FORM4_TX_CODES = {
  P: "Open-market or private purchase",
  S: "Open-market or private sale",
  A: "Grant, award, or other acquisition",
  D: "Disposition to the issuer",
  F: "Payment of exercise price or tax liability by withholding",
  M: "Exercise or conversion of derivative security",
  G: "Bona fide gift",
  C: "Conversion of derivative security",
  J: "Other acquisition or disposition",
};

const GAAP_METRICS = [
  { key: "revenue_usd", concepts: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"], unit: "USD" },
  { key: "operating_income_usd", concepts: ["OperatingIncomeLoss"], unit: "USD" },
  { key: "net_income_usd", concepts: ["NetIncomeLoss", "ProfitLoss"], unit: "USD" },
  { key: "operating_cash_flow_usd", concepts: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"], unit: "USD" },
  { key: "cash_and_equivalents_usd", concepts: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], unit: "USD", instant: true },
  { key: "long_term_debt_usd", concepts: ["LongTermDebtNoncurrent", "LongTermDebt", "LongTermDebtAndCapitalLeaseObligations"], unit: "USD", instant: true },
  { key: "stockholders_equity_usd", concepts: ["StockholdersEquity"], unit: "USD", instant: true },
  { key: "eps_diluted_usd", concepts: ["EarningsPerShareDiluted"], unit: "USD/shares" },
];

export const BAZAAR_META = {
  filings: {
    priceAtomic: "20000", // $0.020 USDC
    priceUsd: "0.020",
    title: "SEC EDGAR Structured Filings & 8-K Event Extractor",
    description:
      "Fetches official SEC EDGAR submissions for any US public ticker or CIK and returns structured 10-K, 10-Q, and 8-K metadata with decoded 8-K item codes (e.g. 2.02 Earnings, 5.02 Executive Changes, 1.05 Cyber Incidents) and direct document URLs ($0.020 Base USDC). Use this instead of downloading multi-megabyte raw SEC JSON dumps.",
    input: { type: "http", method: "GET", queryParams: { ticker: "NVDA", forms: "10-K,10-Q,8-K", limit: "10" } },
    requiredParams: ["ticker"],
    paramDocs: {
      ticker: { type: "string", description: "US stock ticker (e.g. NVDA, AAPL, COIN) or numeric CIK" },
      forms: { type: "string", description: "Comma-separated SEC form types (default 10-K,10-Q,8-K)" },
      limit: { type: "string", description: "Maximum filings to return (1-25, default 10)" },
    },
    outputExample: {
      paid: true,
      result: {
        ticker: "NVDA",
        cik: "0001045810",
        company_name: "NVIDIA CORP",
        count: 3,
        filings: [{ form: "10-Q", filing_date: "2026-11-20", items: [], sec_document_url: "https://www.sec.gov/Archives/..." }],
      },
    },
  },
  financials: {
    priceAtomic: "30000", // $0.030 USDC
    priceUsd: "0.030",
    title: "SEC EDGAR XBRL US-GAAP Financials & Margin Snapshot",
    description:
      "Extracts deterministic US-GAAP financial fundamentals (revenue, operating income, net income, operating cash flow, cash, long-term debt, equity, diluted EPS, and computed margins) from official SEC EDGAR XBRL CompanyFacts for annual (10-K) and quarterly (10-Q) periods ($0.030 Base USDC). Use this when analyzing public company fundamentals without hallucinating numbers.",
    input: { type: "http", method: "GET", queryParams: { ticker: "NVDA" } },
    requiredParams: ["ticker"],
    paramDocs: {
      ticker: { type: "string", description: "US stock ticker (e.g. NVDA, AAPL, MSFT) or numeric CIK" },
    },
    outputExample: {
      paid: true,
      result: {
        ticker: "NVDA",
        cik: "0001045810",
        annual_10k: { period_end: "2026-01-25", revenue_usd: 130497000000, net_margin_pct: 55.8 },
        quarterly_10q: { period_end: "2026-10-25", revenue_usd: 35082000000 },
      },
    },
  },
  insiderTrades: {
    priceAtomic: "40000", // $0.040 USDC
    priceUsd: "0.040",
    title: "SEC EDGAR Form 4 Insider Buy/Sell XML Extractor",
    description:
      "Fetches recent SEC Form 4 insider trading filings, deterministically parses each SEC Form 4 XML document, and returns structured insider roles, open-market purchases/sales (codes P/S), grant/option events, share counts, USD values, and net insider flow ($0.040 Base USDC). Use this to track executive and director stock buying or selling.",
    input: { type: "http", method: "GET", queryParams: { ticker: "NVDA", limit: "5" } },
    requiredParams: ["ticker"],
    paramDocs: {
      ticker: { type: "string", description: "US stock ticker (e.g. NVDA, COIN, TSLA) or numeric CIK" },
      limit: { type: "string", description: "Number of recent Form 4 filings to parse (1-10, default 5)" },
    },
    outputExample: {
      paid: true,
      result: {
        ticker: "NVDA",
        cik: "0001045810",
        filings_parsed: 5,
        summary: { open_market_buy_usd: 0, open_market_sell_usd: 4250000, signal: "NET_INSIDER_SELL" },
      },
    },
  },
};

const MCP_TOOLS = [
  {
    name: "lookup_sec_cik",
    description: "FREE: Resolve a US stock ticker symbol or company name substring to its official 10-digit SEC EDGAR CIK and canonical filing URLs.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "Stock ticker symbol (e.g. NVDA, AAPL, BRK-B) or company name query" },
      },
      required: ["ticker"],
    },
  },
  {
    name: "get_sec_filings",
    description: `PAID ($${BAZAAR_META.filings.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.filings.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "Stock ticker symbol or numeric CIK" },
        forms: { type: "string", description: "Comma-separated form list (default 10-K,10-Q,8-K)" },
        limit: { type: "number", description: "Max filings to return (1-25, default 10)" },
      },
      required: ["ticker"],
    },
  },
  {
    name: "get_sec_financials",
    description: `PAID ($${BAZAAR_META.financials.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.financials.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "Stock ticker symbol or numeric CIK" },
      },
      required: ["ticker"],
    },
  },
  {
    name: "get_sec_insider_trades",
    description: `PAID ($${BAZAAR_META.insiderTrades.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.insiderTrades.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "Stock ticker symbol or numeric CIK" },
        limit: { type: "number", description: "Number of recent Form 4 XML filings to parse (1-10, default 5)" },
      },
      required: ["ticker"],
    },
  },
];

let tickerCache = { fetchedAt: 0, data: null };

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extraHeaders },
  });
}

function encodeBase64Json(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeBase64Json(b64) {
  const bin = atob(String(b64 || "").trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function normalizeCik(raw) {
  const s = String(raw || "").trim();
  if (!/^\d{1,10}$/.test(s)) return null;
  return s.padStart(10, "0");
}

export function validateTickerQuery(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 64) return { ok: false, reason: "INVALID_QUERY_LENGTH" };
  if (/[\r\n\0<>]/.test(s)) return { ok: false, reason: "INVALID_CHARACTERS" };
  return { ok: true, query: s };
}

export function resolveTickerRecord(tickersJson, query) {
  const q = String(query || "").trim();
  const maybeCik = normalizeCik(q);
  const rows = Object.values(tickersJson || {});

  if (maybeCik) {
    const cikNum = Number(maybeCik);
    const hit = rows.find((r) => Number(r?.cik_str) === cikNum);
    if (hit) {
      return {
        cik: maybeCik,
        ticker: String(hit.ticker || "").toUpperCase(),
        company_name: String(hit.title || ""),
        matches: [{ cik: maybeCik, ticker: String(hit.ticker || "").toUpperCase(), company_name: String(hit.title || "") }],
      };
    }
    return {
      cik: maybeCik,
      ticker: null,
      company_name: null,
      matches: [{ cik: maybeCik, ticker: null, company_name: null }],
    };
  }

  const upper = q.toUpperCase();
  const normalizedSymbol = upper.replace(/\./g, "-");
  const exact = rows.find((r) => {
    const t = String(r?.ticker || "").toUpperCase();
    return t === upper || t.replace(/\./g, "-") === normalizedSymbol;
  });
  if (exact) {
    const cik = normalizeCik(exact.cik_str);
    return {
      cik,
      ticker: String(exact.ticker || "").toUpperCase(),
      company_name: String(exact.title || ""),
      matches: [{ cik, ticker: String(exact.ticker || "").toUpperCase(), company_name: String(exact.title || "") }],
    };
  }

  const qLower = q.toLowerCase();
  const fuzzy = rows
    .filter((r) => String(r?.title || "").toLowerCase().includes(qLower))
    .slice(0, 5)
    .map((r) => ({
      cik: normalizeCik(r.cik_str),
      ticker: String(r.ticker || "").toUpperCase(),
      company_name: String(r.title || ""),
    }));

  if (fuzzy.length > 0) {
    return {
      cik: fuzzy[0].cik,
      ticker: fuzzy[0].ticker,
      company_name: fuzzy[0].company_name,
      matches: fuzzy,
    };
  }
  return null;
}

export function decode8kItems(itemsRaw) {
  let list = [];
  if (Array.isArray(itemsRaw)) {
    list = itemsRaw.map((x) => String(x).trim()).filter(Boolean);
  } else if (typeof itemsRaw === "string" && itemsRaw.trim()) {
    list = itemsRaw.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return {
    items: list,
    item_descriptions: list.map((code) => ({
      code,
      description: FORM_8K_ITEMS[code] || "Other SEC 8-K Item",
    })),
  };
}

export function extractRecentFilings(submissionsJson, { forms = "10-K,10-Q,8-K", limit = 10 } = {}) {
  const cik = normalizeCik(submissionsJson?.cik);
  const cikInt = cik ? String(Number(cik)) : "";
  const recent = submissionsJson?.filings?.recent || {};
  const formArr = recent.form || [];
  const filingDateArr = recent.filingDate || [];
  const reportDateArr = recent.reportDate || [];
  const accArr = recent.accessionNumber || [];
  const docArr = recent.primaryDocument || [];
  const descArr = recent.primaryDocDescription || [];
  const itemsArr = recent.items || [];

  const allowedForms = new Set(
    String(forms || "10-K,10-Q,8-K")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
  const cap = Math.max(1, Math.min(25, Number(limit) || 10));

  const out = [];
  for (let i = 0; i < formArr.length && out.length < cap; i++) {
    const form = String(formArr[i] || "").toUpperCase();
    if (allowedForms.size > 0 && !allowedForms.has(form)) continue;
    const acc = String(accArr[i] || "");
    const accNoDash = acc.replace(/-/g, "");
    const doc = String(docArr[i] || "");
    const decodedItems = decode8kItems(itemsArr[i]);
    const cleanDoc = doc.replace(/^xsl[^/]+\//i, "");
    const secUrl = cikInt && accNoDash && cleanDoc
      ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accNoDash}/${cleanDoc}`
      : null;

    out.push({
      form,
      filing_date: filingDateArr[i] || null,
      report_date: reportDateArr[i] || null,
      accession_number: acc,
      primary_document: cleanDoc || null,
      description: descArr[i] || null,
      items: decodedItems.items,
      item_descriptions: decodedItems.item_descriptions,
      sec_document_url: secUrl,
    });
  }

  return {
    cik,
    company_name: submissionsJson?.name || null,
    tickers: submissionsJson?.tickers || [],
    exchanges: submissionsJson?.exchanges || [],
    sic: submissionsJson?.sic || null,
    sic_description: submissionsJson?.sicDescription || null,
    count: out.length,
    filings: out,
  };
}

function pickLatestFact(usGaap, metric, targetForm) {
  let winner = null;
  for (let priority = 0; priority < metric.concepts.length; priority++) {
    const concept = metric.concepts[priority];
    const unitBlock = usGaap?.[concept]?.units?.[metric.unit];
    if (!Array.isArray(unitBlock) || unitBlock.length === 0) continue;

    const candidates = unitBlock.filter((row) => {
      const f = String(row?.form || "").toUpperCase();
      if (targetForm === "10-K") {
        if (f !== "10-K" && f !== "10-K/A") return false;
        if (metric.instant) return true;
        return row?.fp === "FY" || isDurationApproxDays(row?.start, row?.end, 300, 400);
      }
      if (f !== "10-Q" && f !== "10-Q/A") return false;
      if (metric.instant) return true;
      return isDurationApproxDays(row?.start, row?.end, 60, 120);
    });

    if (candidates.length === 0) continue;
    candidates.sort((a, b) => {
      const endCmp = String(b.end || "").localeCompare(String(a.end || ""));
      if (endCmp !== 0) return endCmp;
      return String(b.filed || "").localeCompare(String(a.filed || ""));
    });
    const best = candidates[0];
    const item = {
      value: best.val,
      end: best.end || null,
      start: best.start || null,
      filed: best.filed || null,
      fy: best.fy ?? null,
      fp: best.fp || null,
      concept,
      priority,
    };
    if (!winner) {
      winner = item;
    } else {
      const endCmp = String(item.end || "").localeCompare(String(winner.end || ""));
      if (
        endCmp > 0 ||
        (endCmp === 0 && String(item.filed || "").localeCompare(String(winner.filed || "")) > 0)
      ) {
        winner = item;
      }
    }
  }
  if (!winner) return null;
  const { priority: _p, ...clean } = winner;
  return clean;
}

function isDurationApproxDays(startStr, endStr, minDays, maxDays) {
  if (!startStr || !endStr) return false;
  const s = Date.parse(startStr);
  const e = Date.parse(endStr);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return false;
  const days = (e - s) / (1000 * 60 * 60 * 24);
  return days >= minDays && days <= maxDays;
}

function summarizePeriodFacts(usGaap, formType) {
  const raw = {};
  const ends = {};
  let latestEnd = null;
  for (const m of GAAP_METRICS) {
    const hit = pickLatestFact(usGaap, m, formType);
    raw[m.key] = hit ? hit.value : null;
    ends[m.key] = hit ? hit.end : null;
    if (hit?.end && (!latestEnd || hit.end > latestEnd)) {
      latestEnd = hit.end;
    }
  }
  const rev = raw.revenue_usd;
  const opInc = raw.operating_income_usd;
  const netInc = raw.net_income_usd;
  const cash = raw.cash_and_equivalents_usd;
  const debt = raw.long_term_debt_usd;
  const opPeriodOk = !ends.revenue_usd || !ends.operating_income_usd || ends.revenue_usd === ends.operating_income_usd;
  const netPeriodOk = !ends.revenue_usd || !ends.net_income_usd || ends.revenue_usd === ends.net_income_usd;
  return {
    form: formType,
    latest_period_end: latestEnd,
    ...raw,
    operating_margin_pct: rev && opInc !== null && opPeriodOk ? Number(((opInc / rev) * 100).toFixed(2)) : null,
    net_margin_pct: rev && netInc !== null && netPeriodOk ? Number(((netInc / rev) * 100).toFixed(2)) : null,
    net_cash_minus_debt_usd: cash !== null && debt !== null ? cash - debt : null,
  };
}

export function extractFinancialsFromCompanyFacts(factsJson) {
  const cik = normalizeCik(factsJson?.cik);
  const usGaap = factsJson?.facts?.["us-gaap"] || {};
  return {
    cik,
    entity_name: factsJson?.entityName || null,
    annual_10k: summarizePeriodFacts(usGaap, "10-K"),
    quarterly_10q: summarizePeriodFacts(usGaap, "10-Q"),
  };
}

function extractXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const m = String(block || "").match(re);
  if (!m) return null;
  const inner = m[1];
  const valueMatch = inner.match(/<value\b[^>]*>([\s\S]*?)<\/value>/i);
  const raw = valueMatch ? valueMatch[1] : inner;
  return raw.replace(/<[^>]+>/g, "").trim() || null;
}

function extractXmlBlocks(xml, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, "gi");
  const blocks = [];
  let m;
  while ((m = re.exec(String(xml || ""))) !== null) {
    blocks.push(m[1]);
  }
  return blocks;
}

function parseBoolFlag(val) {
  const s = String(val || "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "y";
}

function parseNum(val) {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(String(val).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function parseForm4Xml(xmlText) {
  const xml = String(xmlText || "");
  const issuerBlock = extractXmlBlocks(xml, "issuer")[0] || "";
  const ownerBlock = extractXmlBlocks(xml, "reportingOwner")[0] || "";

  const nonDerivBlocks = extractXmlBlocks(xml, "nonDerivativeTransaction");
  const derivBlocks = extractXmlBlocks(xml, "derivativeTransaction");

  const parseTx = (blk, kind) => {
    const code = (extractXmlTag(blk, "transactionCode") || "").toUpperCase();
    const shares = parseNum(extractXmlTag(blk, "transactionShares"));
    const price = parseNum(extractXmlTag(blk, "transactionPricePerShare"));
    const ad = (extractXmlTag(blk, "transactionAcquiredDisposedCode") || "").toUpperCase() || null;
    const postShares = parseNum(extractXmlTag(blk, "sharesOwnedFollowingTransaction"));
    const totalUsd = shares !== null && price !== null ? Number((shares * price).toFixed(2)) : null;
    return {
      derivative: kind === "derivative",
      security_title: extractXmlTag(blk, "securityTitle"),
      transaction_date: extractXmlTag(blk, "transactionDate"),
      transaction_code: code || null,
      transaction_description: FORM4_TX_CODES[code] || "Other Form 4 transaction",
      acquired_or_disposed: ad,
      shares,
      price_per_share_usd: price,
      total_value_usd: totalUsd,
      shares_after: postShares,
    };
  };

  const transactions = [
    ...nonDerivBlocks.map((b) => parseTx(b, "nonDerivative")),
    ...derivBlocks.map((b) => parseTx(b, "derivative")),
  ];

  let buyShares = 0;
  let buyUsd = 0;
  let sellShares = 0;
  let sellUsd = 0;
  for (const tx of transactions) {
    if (tx.transaction_code === "P" && tx.shares !== null) {
      buyShares += tx.shares;
      buyUsd += tx.total_value_usd || 0;
    } else if (tx.transaction_code === "S" && tx.shares !== null) {
      sellShares += tx.shares;
      sellUsd += tx.total_value_usd || 0;
    }
  }

  return {
    issuer: {
      cik: normalizeCik(extractXmlTag(issuerBlock, "issuerCik")),
      name: extractXmlTag(issuerBlock, "issuerName"),
      ticker: extractXmlTag(issuerBlock, "issuerTradingSymbol"),
    },
    reporting_owner: {
      cik: normalizeCik(extractXmlTag(ownerBlock, "rptOwnerCik")),
      name: extractXmlTag(ownerBlock, "rptOwnerName"),
      is_director: parseBoolFlag(extractXmlTag(ownerBlock, "isDirector")),
      is_officer: parseBoolFlag(extractXmlTag(ownerBlock, "isOfficer")),
      is_ten_percent_owner: parseBoolFlag(extractXmlTag(ownerBlock, "isTenPercentOwner")),
      officer_title: extractXmlTag(ownerBlock, "officerTitle"),
    },
    transactions,
    open_market_buy_shares: buyShares,
    open_market_buy_usd: Number(buyUsd.toFixed(2)),
    open_market_sell_shares: sellShares,
    open_market_sell_usd: Number(sellUsd.toFixed(2)),
  };
}

async function fetchSec(url, env, fetchFn, accept = "application/json") {
  const ua = (env && env.SEC_USER_AGENT) || DEFAULT_SEC_USER_AGENT;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort("SEC fetch timeout"), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetchFn(url, {
      headers: { "User-Agent": ua, Accept: accept },
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      throw new Error(`SEC_HTTP_${resp.status}:${url}`);
    }
    return accept.includes("json") ? await resp.json() : await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

async function getTickerMap(env, fetchFn) {
  const now = Date.now();
  if (tickerCache.data && now - tickerCache.fetchedAt < TICKER_CACHE_TTL_MS) {
    return tickerCache.data;
  }
  const data = await fetchSec("https://www.sec.gov/files/company_tickers.json", env, fetchFn, "application/json");
  tickerCache = { fetchedAt: now, data };
  return data;
}

async function resolveCompany(query, env, fetchFn) {
  const map = await getTickerMap(env, fetchFn);
  const resolved = resolveTickerRecord(map, query);
  if (!resolved || !resolved.cik) {
    throw new Error(`TICKER_OR_CIK_NOT_FOUND:${query}`);
  }
  return resolved;
}

async function runFilingsQuery(args, env, fetchFn) {
  const company = await resolveCompany(args.ticker, env, fetchFn);
  const sub = await fetchSec(`https://data.sec.gov/submissions/CIK${company.cik}.json`, env, fetchFn, "application/json");
  const parsed = extractRecentFilings(sub, { forms: args.forms || "10-K,10-Q,8-K", limit: args.limit || 10 });
  return {
    ticker: company.ticker || (parsed.tickers[0] || null),
    ...parsed,
  };
}

async function runFinancialsQuery(args, env, fetchFn) {
  const company = await resolveCompany(args.ticker, env, fetchFn);
  const facts = await fetchSec(`https://data.sec.gov/api/xbrl/companyfacts/CIK${company.cik}.json`, env, fetchFn, "application/json");
  const parsed = extractFinancialsFromCompanyFacts(facts);
  return {
    ticker: company.ticker,
    company_name: company.company_name || parsed.entity_name,
    ...parsed,
  };
}

async function runInsiderTradesQuery(args, env, fetchFn) {
  const company = await resolveCompany(args.ticker, env, fetchFn);
  const sub = await fetchSec(`https://data.sec.gov/submissions/CIK${company.cik}.json`, env, fetchFn, "application/json");
  const cap = Math.max(1, Math.min(10, Number(args.limit) || 5));
  const form4List = extractRecentFilings(sub, { forms: "4", limit: cap });

  const parsedFilings = [];
  let totalBuyUsd = 0;
  let totalSellUsd = 0;
  let totalBuyShares = 0;
  let totalSellShares = 0;

  for (const f of form4List.filings) {
    if (!f.sec_document_url) continue;
    try {
      const xml = await fetchSec(f.sec_document_url, env, fetchFn, "application/xml, text/xml");
      const p4 = parseForm4Xml(xml);
      totalBuyUsd += p4.open_market_buy_usd;
      totalSellUsd += p4.open_market_sell_usd;
      totalBuyShares += p4.open_market_buy_shares;
      totalSellShares += p4.open_market_sell_shares;
      parsedFilings.push({
        filing_date: f.filing_date,
        accession_number: f.accession_number,
        sec_document_url: f.sec_document_url,
        ...p4,
      });
    } catch (err) {
      parsedFilings.push({
        filing_date: f.filing_date,
        accession_number: f.accession_number,
        sec_document_url: f.sec_document_url,
        parse_error: String(err),
      });
    }
  }

  const netUsd = Number((totalBuyUsd - totalSellUsd).toFixed(2));
  const signal =
    totalBuyUsd === 0 && totalSellUsd === 0
      ? "AWARD_OR_ADMIN_ONLY"
      : netUsd > 0
        ? "NET_INSIDER_BUY"
        : netUsd < 0
          ? "NET_INSIDER_SELL"
          : "BALANCED";

  return {
    ticker: company.ticker || (form4List.tickers[0] || null),
    cik: company.cik,
    company_name: company.company_name || form4List.company_name,
    filings_parsed: parsedFilings.length,
    summary: {
      open_market_buy_shares: totalBuyShares,
      open_market_buy_usd: Number(totalBuyUsd.toFixed(2)),
      open_market_sell_shares: totalSellShares,
      open_market_sell_usd: Number(totalSellUsd.toFixed(2)),
      net_open_market_usd: netUsd,
      signal,
    },
    form4_filings: parsedFilings,
  };
}

export function buildBazaarExtension(meta) {
  const queryParams = (meta.input && meta.input.queryParams) || {};
  const queryProps = {};
  for (const [k, doc] of Object.entries(meta.paramDocs || {})) {
    queryProps[k] = { type: doc.type || "string", description: doc.description || k };
  }
  return {
    bazaar: {
      info: {
        title: meta.title,
        description: meta.description,
        input: { type: "http", method: "GET", queryParams },
        output: { type: "json", example: meta.outputExample },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET"] },
              queryParams: {
                type: "object",
                properties: queryProps,
                required: meta.requiredParams || [],
                additionalProperties: false,
              },
            },
            required: ["type", "method", "queryParams"],
          },
          output: { type: "object", properties: { type: { type: "string", const: "json" } } },
        },
        required: ["input"],
      },
    },
  };
}

function buildPaymentRequiredPayload(resourceUrl, meta) {
  const bazaarExt = buildBazaarExtension(meta);
  return {
    x402Version: 2,
    error: "Payment required via x402 v2 (Base Mainnet USDC)",
    resource: { url: resourceUrl, description: meta.description, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: BASE_NETWORK,
        amount: meta.priceAtomic,
        asset: BASE_USDC,
        payTo: PAY_TO,
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2", assetTransferMethod: "eip3009" },
      },
    ],
    extensions: bazaarExt,
  };
}

function paymentRequiredResponse(resourceUrl, meta) {
  const payload = buildPaymentRequiredPayload(resourceUrl, meta);
  return jsonResponse(payload, 402, {
    "PAYMENT-REQUIRED": encodeBase64Json(payload),
    "X-Payment-Required": "x402",
  });
}

function mcpPaymentRequiredResponse(id, resourceUrl, meta, params = {}) {
  const payload = buildPaymentRequiredPayload(resourceUrl, meta);
  const useMcpV2 = Boolean(params && params._meta && params._meta["x402/mcp-v2"] === true);
  return jsonResponse(
    {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      },
    },
    useMcpV2 ? 200 : 402,
    {
      "PAYMENT-REQUIRED": encodeBase64Json(payload),
      "X-Payment-Required": "x402",
    }
  );
}

async function settleWithSingleFacilitator(facUrl, body, fetchFn) {
  const headers = { "Content-Type": "application/json" };
  let vResp;
  try {
    vResp = await fetchFn(`${facUrl}/verify`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (err) {
    return { ok: false, stage: "verify_network", retryable: true, detail: String(err) };
  }
  if (!vResp.ok) {
    const txt = await vResp.text();
    const retryable = vResp.status === 429 || vResp.status >= 500 || txt.includes("free_tier_exhausted");
    return { ok: false, stage: "verify", retryable, detail: txt };
  }
  const vJson = await vResp.json();
  if (!vJson.isValid && !vJson.valid) {
    return { ok: false, stage: "verify_rejected", retryable: JSON.stringify(vJson).includes("free_tier_exhausted"), detail: vJson };
  }

  let sResp;
  try {
    sResp = await fetchFn(`${facUrl}/settle`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (err) {
    return { ok: false, stage: "settle_network", retryable: true, detail: String(err) };
  }
  if (!sResp.ok) {
    const txt = await sResp.text();
    const retryable = sResp.status === 429 || sResp.status >= 500 || txt.includes("free_tier_exhausted");
    return { ok: false, stage: "settle", retryable, detail: txt };
  }
  const sJson = await sResp.json();
  if (sJson.success === false) {
    return { ok: false, stage: "settle_rejected", retryable: JSON.stringify(sJson).includes("free_tier_exhausted"), detail: sJson };
  }
  return { ok: true, facilitator: facUrl, detail: sJson };
}

export async function verifyAndSettle(paymentInput, resourceUrl, meta, facilitatorUrl, fetchFn, fallbackUrl = FALLBACK_FACILITATOR) {
  let paymentPayload;
  if (typeof paymentInput === "object" && paymentInput !== null && !Array.isArray(paymentInput)) {
    paymentPayload = paymentInput;
  } else if (typeof paymentInput === "string") {
    try {
      paymentPayload = decodeBase64Json(paymentInput);
    } catch {
      try {
        paymentPayload = JSON.parse(paymentInput);
      } catch {
        return { ok: false, stage: "decode", detail: "Malformed base64 PAYMENT-SIGNATURE header" };
      }
    }
  } else {
    return { ok: false, stage: "decode", detail: "Unsupported x402 payment payload" };
  }

  const paymentRequirements = buildPaymentRequiredPayload(resourceUrl, meta).accepts[0];
  const serverExtensions = buildBazaarExtension(meta);
  const body = { x402Version: 2, paymentPayload, paymentRequirements, serverExtensions };

  const primary = await settleWithSingleFacilitator(facilitatorUrl, body, fetchFn);
  if (primary.ok || !primary.retryable || !fallbackUrl || fallbackUrl === facilitatorUrl) {
    return primary;
  }
  return settleWithSingleFacilitator(fallbackUrl, body, fetchFn);
}

function buildOpenApiSpec(origin) {
  const makePaidGetOp = (operationId, meta) => ({
    get: {
      operationId,
      summary: meta.title,
      description: meta.description,
      "x-payment-info": {
        protocols: ["x402"],
        price: { mode: "fixed", currency: "USD", amount: meta.priceUsd },
      },
      parameters: Object.entries(meta.paramDocs || {}).map(([name, doc]) => ({
        name,
        in: "query",
        required: (meta.requiredParams || []).includes(name),
        description: doc.description || name,
        schema: { type: doc.type || "string" },
        ...(meta.input && meta.input.queryParams && meta.input.queryParams[name] !== undefined
          ? { example: String(meta.input.queryParams[name]) }
          : {}),
      })),
      responses: {
        "200": {
          description: "Paid SEC EDGAR extraction result (includes PAYMENT-RESPONSE header)",
          headers: {
            "PAYMENT-RESPONSE": { description: "Base64-encoded x402 v2 settlement receipt", schema: { type: "string" } },
          },
          content: { "application/json": { schema: { type: "object" }, example: meta.outputExample } },
        },
        "402": {
          description: "Payment Required (x402 v2 Base Mainnet USDC; includes PAYMENT-REQUIRED header)",
          headers: {
            "PAYMENT-REQUIRED": { description: "Base64-encoded x402 v2 payment requirements", schema: { type: "string" } },
          },
          content: { "application/json": { schema: { type: "object" } } },
        },
      },
    },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: "x402 SEC EDGAR",
      version: VERSION,
      description: SERVER_DESCRIPTION,
    },
    servers: [{ url: origin }],
    paths: {
      "/health": {
        get: {
          operationId: "getHealth",
          summary: "Service health and x402 payment configuration",
          responses: {
            "200": {
              description: "Service health status",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/v1/sec/lookup-cik": {
        get: {
          operationId: "lookupSecCik",
          summary: "Free SEC ticker/company name to 10-digit CIK resolver",
          parameters: [
            {
              name: "ticker",
              in: "query",
              required: true,
              description: "Stock ticker symbol (e.g. NVDA, AAPL, BRK-B) or company name query",
              schema: { type: "string" },
              example: "NVDA",
            },
          ],
          responses: {
            "200": {
              description: "Resolved 10-digit SEC CIK and canonical EDGAR links",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/v1/sec/filings": makePaidGetOp("getSecFilings", BAZAAR_META.filings),
      "/v1/sec/financials": makePaidGetOp("getSecFinancials", BAZAAR_META.financials),
      "/v1/sec/insider-trades": makePaidGetOp("getSecInsiderTrades", BAZAAR_META.insiderTrades),
    },
  };
}

function buildServerCard(origin) {
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: "io.github.importecuadorsa-maker/x402-sec-edgar",
    title: "x402 SEC EDGAR",
    version: VERSION,
    description: SERVER_DESCRIPTION,
    websiteUrl: origin,
    remotes: [{ type: "streamable-http", url: `${origin}/mcp` }],
  };
}

function buildAgentCard(origin) {
  return {
    name: "x402 SEC EDGAR",
    description: SERVER_DESCRIPTION,
    url: origin,
    version: VERSION,
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      {
        id: "get-sec-filings",
        name: "SEC EDGAR Structured Filings & 8-K Events",
        description: BAZAAR_META.filings.description,
        tags: ["sec", "edgar", "10-k", "10-q", "8-k", "finance", "x402"],
      },
      {
        id: "get-sec-financials",
        name: "SEC EDGAR XBRL US-GAAP Financials",
        description: BAZAAR_META.financials.description,
        tags: ["sec", "xbrl", "us-gaap", "financials", "fundamentals", "x402"],
      },
      {
        id: "get-sec-insider-trades",
        name: "SEC Form 4 Insider Buy/Sell XML Extractor",
        description: BAZAAR_META.insiderTrades.description,
        tags: ["sec", "form-4", "insider-trading", "finance", "x402"],
      },
    ],
  };
}

async function handleMcpPost(request, env, facilitatorUrl, fetchFn) {
  let msg;
  try {
    msg = await request.json();
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const id = msg?.id ?? null;
  const method = msg?.method;

  if (method === "initialize") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "x402-sec-edgar", version: VERSION },
      },
    });
  }
  if (method === "notifications/initialized") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (method === "tools/list") {
    return jsonResponse({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method === "tools/call") {
    const params = msg.params || {};
    const toolName = params.name;
    const args = params.arguments || {};

    if (toolName === "lookup_sec_cik") {
      const check = validateTickerQuery(args.ticker);
      if (!check.ok) return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32602, message: check.reason } }, 400);
      try {
        const data = await resolveCompany(check.query, env, fetchFn);
        return jsonResponse({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data } });
      } catch (err) {
        return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32000, message: String(err) } }, 404);
      }
    }

    const metaMap = {
      get_sec_filings: BAZAAR_META.filings,
      get_sec_financials: BAZAAR_META.financials,
      get_sec_insider_trades: BAZAAR_META.insiderTrades,
    };
    const meta = metaMap[toolName];
    if (!meta) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${toolName}` } }, 404);
    }

    const check = validateTickerQuery(args.ticker);
    if (!check.ok) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32602, message: `Invalid ticker: ${check.reason}` } }, 400);
    }

    const paymentInput =
      (params._meta && params._meta["x402/payment"]) ||
      request.headers.get("PAYMENT-SIGNATURE") ||
      request.headers.get("X-PAYMENT") ||
      (params._meta && params._meta.x402Payment) ||
      args._x402_payment;

    const resourceUrl = `${new URL(request.url).origin}/mcp#${toolName}`;
    if (!paymentInput) {
      return mcpPaymentRequiredResponse(id, resourceUrl, meta, params);
    }

    const fallbackUrl = (env && env.X402_FALLBACK_FACILITATOR) || FALLBACK_FACILITATOR;
    const settlement = await verifyAndSettle(paymentInput, resourceUrl, meta, facilitatorUrl, fetchFn, fallbackUrl);
    if (!settlement.ok) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: 402, message: "Invalid or unsettled x402 payment", data: settlement.detail } }, 402);
    }

    try {
      const out =
        toolName === "get_sec_filings"
          ? await runFilingsQuery({ ticker: check.query, forms: args.forms, limit: args.limit }, env, fetchFn)
          : toolName === "get_sec_financials"
            ? await runFinancialsQuery({ ticker: check.query }, env, fetchFn)
            : await runInsiderTradesQuery({ ticker: check.query, limit: args.limit }, env, fetchFn);
      const paymentResponseMeta = { success: true, network: BASE_NETWORK, settlement: settlement.detail };
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
            structuredContent: out,
            _meta: { "x402/payment-response": paymentResponseMeta },
          },
        },
        200,
        { "PAYMENT-RESPONSE": encodeBase64Json(paymentResponseMeta) }
      );
    } catch (err) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32000, message: String(err) } }, 502);
    }
  }
  return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }, 404);
}

export function resetTickerCacheForTests() {
  tickerCache = { fetchedAt: 0, data: null };
}

export async function handleRequest(request, env = {}, fetchFn = fetch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const facilitatorUrl = (env && env.X402_FACILITATOR_URL) || DEFAULT_FACILITATOR;
  const fallbackUrl = (env && env.X402_FALLBACK_FACILITATOR) || FALLBACK_FACILITATOR;

  if (url.pathname === "/health") {
    return jsonResponse({
      status: "ok",
      service: "x402-sec-edgar",
      version: VERSION,
      x402Version: 2,
      mcpEndpoint: `${url.origin}/mcp`,
      network: BASE_NETWORK,
      payTo: PAY_TO,
    });
  }

  if (url.pathname === "/llms.txt") {
    const llms = [
      "# x402 SEC EDGAR",
      "",
      "> Paid Remote MCP Server & x402 v2 SEC EDGAR Filing, XBRL Financials, and Form 4 Insider Flow Extractor (`eip155:8453`, Base Mainnet USDC).",
      "",
      `- Remote MCP (Streamable HTTP): ${url.origin}/mcp`,
      `- Free Ticker/CIK Lookup: ${url.origin}/v1/sec/lookup-cik?ticker=NVDA`,
      `- Paid Structured Filings ($0.020 USDC): ${url.origin}/v1/sec/filings?ticker=NVDA&forms=10-K,10-Q,8-K&limit=10`,
      `- Paid XBRL Financials ($0.030 USDC): ${url.origin}/v1/sec/financials?ticker=NVDA`,
      `- Paid Form 4 Insider Trades ($0.040 USDC): ${url.origin}/v1/sec/insider-trades?ticker=NVDA&limit=5`,
      `- Discovery Manifest: ${url.origin}/.well-known/x402.json`,
      `- x402 Resource Index: ${url.origin}/.well-known/x402`,
      `- OpenAPI 3.1 Spec: ${url.origin}/openapi.json`,
      `- MCP Server Card: ${url.origin}/.well-known/mcp/server-card.json`,
      `- A2A Agent Card: ${url.origin}/.well-known/agent-card.json`,
    ].join("\n");
    return new Response(llms, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS_HEADERS } });
  }

  if (url.pathname === "/.well-known/x402" && request.method === "GET") {
    return jsonResponse({
      version: 1,
      resources: [
        `${url.origin}/v1/sec/filings`,
        `${url.origin}/v1/sec/financials`,
        `${url.origin}/v1/sec/insider-trades`,
      ],
      instructions: `x402 v2 Base Mainnet (${BASE_NETWORK}) USDC paid SEC EDGAR filings, XBRL US-GAAP financials & Form 4 extractor. Send GET requests to any resource above to receive HTTP 402 with PAYMENT-REQUIRED, inspect ${url.origin}/openapi.json for schemas and pricing, or connect via Streamable HTTP MCP at ${url.origin}/mcp.`,
    });
  }

  if (url.pathname === "/openapi.json" && request.method === "GET") {
    return jsonResponse(buildOpenApiSpec(url.origin));
  }

  if ((url.pathname === "/.well-known/mcp/server-card.json" || url.pathname === "/mcp/server-card") && request.method === "GET") {
    return jsonResponse(buildServerCard(url.origin));
  }

  if (url.pathname === "/.well-known/agent-card.json" && request.method === "GET") {
    return jsonResponse(buildAgentCard(url.origin));
  }

  if (url.pathname === "/.well-known/mcp.json") {
    return jsonResponse({
      name: "x402-sec-edgar",
      version: VERSION,
      transport: "streamable-http",
      url: `${url.origin}/mcp`,
      payment: { protocol: "x402", version: 2, network: BASE_NETWORK, asset: BASE_USDC, payTo: PAY_TO },
      tools: MCP_TOOLS,
    });
  }

  if (url.pathname === "/" || url.pathname === "/.well-known/x402.json" || url.pathname === "/.well-known/agent.json") {
    return jsonResponse({
      name: "x402-sec-edgar",
      version: VERSION,
      x402Version: 2,
      description: "Deterministic SEC EDGAR 10-K/10-Q/8-K filings, US-GAAP XBRL financials, and Form 4 insider trading XML extractor over x402 v2 and Streamable HTTP MCP.",
      network: BASE_NETWORK,
      asset: BASE_USDC,
      payTo: PAY_TO,
      mcp_url: `${url.origin}/mcp`,
      bazaarDiscoverable: true,
      endpoints: [
        { method: "GET", path: "/v1/sec/lookup-cik", query: { ticker: "NVDA" }, price_usdc: "0", description: "Free SEC ticker/company name to 10-digit CIK resolver." },
        { method: "GET", path: "/v1/sec/filings", query: { ticker: "NVDA", forms: "10-K,10-Q,8-K", limit: "10" }, price_usdc: BAZAAR_META.filings.priceUsd, description: BAZAAR_META.filings.description },
        { method: "GET", path: "/v1/sec/financials", query: { ticker: "NVDA" }, price_usdc: BAZAAR_META.financials.priceUsd, description: BAZAAR_META.financials.description },
        { method: "GET", path: "/v1/sec/insider-trades", query: { ticker: "NVDA", limit: "5" }, price_usdc: BAZAAR_META.insiderTrades.priceUsd, description: BAZAAR_META.insiderTrades.description },
        { method: "POST", path: "/mcp", description: "Streamable HTTP MCP server (free tools/list + x402-gated paid tools/call)." },
      ],
    });
  }

  if (url.pathname === "/mcp") {
    if (request.method === "POST") {
      return handleMcpPost(request, env, facilitatorUrl, fetchFn);
    }
    return jsonResponse(
      { error: "Method Not Allowed", allowed: ["POST", "OPTIONS"] },
      405,
      { Allow: "POST, OPTIONS" }
    );
  }

  if (url.pathname === "/v1/sec/lookup-cik" && request.method === "GET") {
    const check = validateTickerQuery(url.searchParams.get("ticker") || url.searchParams.get("q"));
    if (!check.ok) {
      return jsonResponse({ error: `Invalid ticker or query: ${check.reason}` }, 400);
    }
    try {
      const result = await resolveCompany(check.query, env, fetchFn);
      return jsonResponse({
        ...result,
        sec_submissions_url: `https://data.sec.gov/submissions/CIK${result.cik}.json`,
        edgar_browse_url: `https://www.sec.gov/edgar/browse/?CIK=${result.cik}`,
      });
    } catch (err) {
      return jsonResponse({ error: String(err) }, 404);
    }
  }

  const paidRoutes = {
    "/v1/sec/filings": {
      meta: BAZAAR_META.filings,
      execute: (q) => runFilingsQuery({ ticker: q, forms: url.searchParams.get("forms"), limit: url.searchParams.get("limit") }, env, fetchFn),
    },
    "/v1/sec/financials": {
      meta: BAZAAR_META.financials,
      execute: (q) => runFinancialsQuery({ ticker: q }, env, fetchFn),
    },
    "/v1/sec/insider-trades": {
      meta: BAZAAR_META.insiderTrades,
      execute: (q) => runInsiderTradesQuery({ ticker: q, limit: url.searchParams.get("limit") }, env, fetchFn),
    },
  };

  const route = paidRoutes[url.pathname];
  if (route && request.method === "GET") {
    const canonicalResourceUrl = `${url.origin}${url.pathname}`;
    const paymentHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");
    const hasTickerParam = url.searchParams.has("ticker");

    if (!paymentHeader) {
      if (hasTickerParam) {
        const check = validateTickerQuery(url.searchParams.get("ticker"));
        if (!check.ok) {
          return jsonResponse({ error: `Invalid ticker or CIK: ${check.reason}` }, 400);
        }
      }
      return paymentRequiredResponse(canonicalResourceUrl, route.meta);
    }

    const check = validateTickerQuery(url.searchParams.get("ticker"));
    if (!check.ok) {
      return jsonResponse({ error: `Invalid ticker or CIK: ${check.reason}` }, 400);
    }

    const settlement = await verifyAndSettle(paymentHeader, canonicalResourceUrl, route.meta, facilitatorUrl, fetchFn, fallbackUrl);
    if (!settlement.ok) {
      return jsonResponse({ error: "Invalid or unsettled x402 payment", detail: settlement.detail }, 402);
    }

    try {
      const result = await route.execute(check.query);
      return jsonResponse({ paid: true, result }, 200, {
        "PAYMENT-RESPONSE": encodeBase64Json({ success: true, network: BASE_NETWORK, settlement: settlement.detail }),
      });
    } catch (err) {
      const status = String(err).includes("TICKER_OR_CIK_NOT_FOUND") ? 404 : 502;
      return jsonResponse({ error: `SEC EDGAR query failed: ${String(err)}` }, status);
    }
  }

  return jsonResponse({ error: "Not Found" }, 404);
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
