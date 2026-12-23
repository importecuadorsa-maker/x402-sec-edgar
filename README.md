# x402 SEC EDGAR

**Paid Remote MCP Server & x402 v2 Financial Filing Extractor on Base Mainnet (`eip155:8453`, native USDC)**

Live Production Endpoint: `https://x402-sec-edgar.xiaolin-tools.workers.dev`  
Remote MCP Endpoint (Streamable HTTP): `https://x402-sec-edgar.xiaolin-tools.workers.dev/mcp`

## Why AI Agents Use This
Raw SEC EDGAR `submissions` and `companyfacts` JSON files are often 2–30 MB and require strict SEC `User-Agent` headers, CIK zero-padding, XBRL tag disambiguation, and Form 4 XML parsing. `x402 SEC EDGAR` compresses official SEC filings into clean, deterministic <4 KB JSON payloads over x402 v2 and Streamable HTTP MCP:

| Tool / Endpoint | Price (Base USDC) | Purpose |
| :--- | :--- | :--- |
| `lookup_sec_cik` / `GET /v1/sec/lookup-cik?ticker=NVDA` | **FREE** | Resolve US stock ticker or company name to official 10-digit SEC CIK |
| `get_sec_filings` / `GET /v1/sec/filings?ticker=NVDA&forms=10-K,10-Q,8-K` | **$0.020** | Structured recent filings with decoded 8-K item codes (`2.02`, `5.02`, `1.05`) & direct archive links |
| `get_sec_financials` / `GET /v1/sec/financials?ticker=NVDA` | **$0.030** | Deterministic US-GAAP XBRL snapshot (Revenue, Operating/Net Income, OCF, Cash, Debt, EPS & margins) |
| `get_sec_insider_trades` / `GET /v1/sec/insider-trades?ticker=NVDA&limit=5` | **$0.040** | Parses recent Form 4 XML filings for insider roles, open-market buys/sells (`P`/`S`), and net USD flow |

## MCP Client Config
```json
{
  "mcpServers": {
    "x402-sec-edgar": {
      "type": "streamable-http",
      "url": "https://x402-sec-edgar.xiaolin-tools.workers.dev/mcp"
    }
  }
}
```

## Run Tests
```bash
node test_sec_edgar.mjs
```
