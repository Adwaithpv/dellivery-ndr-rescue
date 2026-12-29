// An in-memory stand-in for the Dellivery sandbox so the desk can run offline.
// It implements only the calls in src/tms.ts. All people and parcels are made up.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { brands } from "../src/agent";
import {
  events,
  languages,
  reasons,
  type Language,
  type Ndr,
  type Reason,
  type Shipment,
} from "../src/tms";

const cities: Record<string, string> = {
  Mumbai: "400021",
  Chennai: "600020",
  Delhi: "110016",
  Pune: "411021",
  Bengaluru: "560038",
  Lucknow: "226010",
  Coimbatore: "641012",
  Jaipur: "302010",
  Hyderabad: "500032",
  Patna: "800012",
};
const remarks: Record<Reason, string[]> = {
  CUSTOMER_NOT_REACHABLE: ["Phone switched off, no answer at door"],
  ADDRESS_ISSUE: [
    "Pincode mismatch",
    "Address incomplete, house number missing",
    "Could not locate, landmark needed",
  ],
  FUTURE_DELIVERY_REQUESTED: ["Customer asked to come later"],
  CUSTOMER_REFUSED: ["Refused at door", "Customer says not ordered"],
  COD_NOT_READY: ["Customer did not have cash"],
};
type Row = { ndr: Ndr; shipment: Shipment; idempotent: Map<string, string> };
const pick = <T>(list: readonly T[], n: number) => list[n % list.length];

export function mockTms({ backlog = 120, arrivals = 12, phone = "" } = {}) {
  const rows = new Map<string, Row>();
  let serial = 0;
  const add = (at: number, reason?: Reason, lang?: Language | null) => {
    const n = ++serial;
    // Strides that are coprime with each list spread the combinations out.
    const city = pick(Object.keys(cities), n * 7);
    const awb = "DLV" + String(70410000 + n * 37);
    const ndr: Ndr = {
      awb,
      ndr_id: "NDR-" + String(n).padStart(5, "0"),
      attempted_at: new Date(at).toISOString(),
      reason_code: reason ?? pick(reasons, n * 3),
      brand: pick(Object.keys(brands), n * 3),
      attempt_no: (n % 3) + 1,
      payment_mode: "COD",
      cod_amount: 199 + ((n * 137) % 29) * 50,
      courier_remark: "",
      customer: {
        phone: phone || "90000" + String(10000 + n),
        preferred_language:
          lang === undefined ? pick([...languages, null], n * 2) : lang,
      },
      address: { city },
      status: "open",
    };
    ndr.courier_remark = pick(remarks[ndr.reason_code], n);
    const shipment: Shipment = {
      status: "NDR",
      address: { city },
      payment_mode: "COD",
      opted_out: false,
      timeline: [{ event: "DELIVERY_FAILED", at: ndr.attempted_at }],
    };
    rows.set(awb, { ndr, shipment, idempotent: new Map() });
    return ndr;
  };
  for (let i = 0; i < backlog; i++) add(Date.now() - 3600000 * 3 - i * 1260000);

  const server = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const fail = (status: number, code: string) =>
      send(status, { error: { code } });
    const url = new URL(req.url!, "http://localhost");
    const path = url.pathname.replace(/^\/v1\//, "").split("/");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: Record<string, string> = {};
    try {
      if (raw) body = JSON.parse(raw);
    } catch {
      return fail(400, "BAD_JSON");
    }

    if (path[0] === "ndr") {
      const awb = url.searchParams.get("awb");
      const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
      const size = Number(url.searchParams.get("per_page")) || 50;
      // New failures trickle in with each sweep so the outreach queue has work.
      if (!awb && page === 1)
        for (let i = 0; i < 3 && arrivals > 0; i++, arrivals--) add(Date.now());
      const open = [...rows.values()]
        .filter((r) => (awb ? r.ndr.awb === awb : r.shipment.status === "NDR"))
        .map((r) => r.ndr)
        .sort((a, b) => b.attempted_at.localeCompare(a.attempted_at));
      return send(200, {
        data: open.slice((page - 1) * size, page * size),
        next_page: page * size < open.length ? page + 1 : null,
        total: open.length,
      });
    }
    if (path[0] === "pincodes") {
      const valid = /^[1-9]\d{5}$/.test(path[1]);
      return send(200, { valid, serviceable: valid && path[1] !== "999999" });
    }
    if (path[0] === "sandbox" && path[1] === "ndr")
      return send(
        201,
        add(Date.now(), body.reason_code as Reason, body.language as Language),
      );
    if (path[0] !== "shipments") return fail(404, "NOT_FOUND");
    const row = rows.get(decodeURIComponent(path[1] ?? ""));
    if (!row) return fail(404, "UNKNOWN_AWB");
    if (req.method === "GET") return send(200, row.shipment);

    const key = String(req.headers["idempotency-key"] ?? "");
    const replay = row.idempotent.get(key);
    if (replay) return send(200, JSON.parse(replay));
    const s = row.shipment;
    let event: string;
    switch (path[2]) {
      case "reattempt":
        s.status = event = events.reattempt;
        s.next_attempt = { date: body.date, slot: body.slot };
        break;
      case "address":
        s.address = { ...s.address, ...body };
        event = events.address_update;
        break;
      case "payment-mode":
        s.payment_mode = "PREPAID_PENDING";
        event = events.prepaid;
        break;
      case "rto":
        s.status = event = events.rto;
        break;
      case "opt-out":
        s.opted_out = true;
        event = events.opt_out;
        break;
      default:
        return fail(404, "NOT_FOUND");
    }
    s.timeline!.push({ event, at: new Date().toISOString() });
    if (key) row.idempotent.set(key, JSON.stringify(s));
    send(200, s);
  });
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.MOCK_TMS_PORT) || 8790;
  mockTms().listen(port, "127.0.0.1", () =>
    console.log("Mock TMS on http://127.0.0.1:" + port),
  );
}
