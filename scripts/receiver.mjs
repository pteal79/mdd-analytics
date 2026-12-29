/**
 * Development only: a stand-in for the CRM that prints what it would receive.
 *
 *   npm run receiver
 *   PORT=4555 DELAY=5000 STATUS=500 npm run receiver
 *
 * DELAY (ms) and STATUS imitate a slow or failing CRM. Listens on this
 * computer only. The key is never printed, only whether one arrived.
 */
import { createServer } from "node:http";

const port = Number(process.env.PORT) || 4555;
const delay = Number(process.env.DELAY) || 0;
const status = Number(process.env.STATUS) || 204;

createServer((req, res) => {
	let body = "";
	req.setEncoding("utf8");
	req.on("data", (chunk) => (body += chunk));
	req.on("end", () => {
		const auth = /^Bearer \S+$/.test(req.headers.authorization ?? "") ? "Bearer key present" : "NO BEARER KEY";
		let shown = body;
		try {
			shown = JSON.stringify(JSON.parse(body), null, 2);
		} catch {
			shown = `NOT JSON: ${body}`;
		}
		console.log(`${req.method} ${req.url} (${auth})\n${shown}\n`);
		setTimeout(() => res.writeHead(status).end(), delay);
	});
}).listen(port, "127.0.0.1", () => console.log(`Test receiver on http://localhost:${port} (status ${status}, delay ${delay} ms)`));
