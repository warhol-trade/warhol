// In front of the fork: gas price questions get mainnet's answer (0.05 gwei, no tip); everything else passes through.
import http from "node:http";
const UP = "http://127.0.0.1:8546", GAS = "0x2faf080";
const fix = (req) => req.method === "eth_gasPrice" ? { jsonrpc: "2.0", id: req.id, result: GAS }
  : req.method === "eth_maxPriorityFeePerGas" ? { jsonrpc: "2.0", id: req.id, result: "0x0" } : null;
http.createServer(async (rq, rs) => {
  let body = ""; for await (const c of rq) body += c;
  const msg = JSON.parse(body || "{}");
  const one = async (m) => fix(m) ?? (await (await fetch(UP, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(m) })).json());
  const out = Array.isArray(msg) ? await Promise.all(msg.map(one)) : await one(msg);
  rs.writeHead(200, { "content-type": "application/json" }); rs.end(JSON.stringify(out));
}).listen(8547, "127.0.0.1", () => console.log("gas proxy on 8547"));
