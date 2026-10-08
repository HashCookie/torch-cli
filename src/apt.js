import { TorchError } from "./errors.js";
import { dailyRows, money, monthKey, sumUsage, usageSentence } from "./present.js";

const TOKEN_TTL_MS = 20 * 60 * 1000;

export function createApt(http, config, session, save) {
  const base = String(config.apt_base || "").replace(/\/$/, "");
  const origin = String(config.apt_origin || "").replace(/\/$/, "");
  if (!base) {
    throw new TorchError(
      "config_missing",
      "还没有配置 apt_base。",
      "在项目目录填写 config.json 里的服务器地址",
    );
  }

  async function request(method, path, { query, body, userType = "app-user", auth = true } = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    const headers = { userType };
    if (origin) {
      headers.Origin = origin;
      headers.Referer = `${origin}/`;
    }
    if (config.user_agent) headers["User-Agent"] = config.user_agent;
    if (auth) headers.Authorization = `Bearer ${session.apt_token}`;
    const { status, json } = await http.requestJson(method, url, headers, body);
    return unwrapApt(status, json);
  }

  async function ensureToken(force = false) {
    if (!session?.loginsession) {
      throw new TorchError("not_logged_in", "还没有登录。", "torchpark login --session <loginsession>", 2);
    }
    if (!force && session.apt_token && !tokenStale(session)) return session.apt_token;
    const token = await request("POST", "/login", {
      body: { username: session.loginsession, password: "" },
      userType: "app-user-sso",
      auth: false,
    });
    if (typeof token !== "string" || !token) {
      throw new TorchError("bad_response", "公寓登录没有返回令牌。");
    }
    session.apt_token = token;
    session.apt_token_at = Date.now();
    save(session);
    return token;
  }

  async function withAuth(run) {
    await ensureToken();
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof TorchError) || error.type !== "session_expired") throw error;
      await ensureToken(true);
      return run();
    }
  }

  async function tenant() {
    return withAuth(() => request("GET", "/prestore/userBalance/tenantInfo"));
  }

  async function balance(roomId) {
    return withAuth(() => request("GET", "/prestore/userBalance/info", { query: { roomId } }));
  }

  async function context() {
    const info = await tenant();
    const roomId = info?.roomId;
    if (!roomId) throw new TorchError("no_room", "公寓账号下没有房间。");
    session.room_id = roomId;
    session.contract_id = info.contractId || session.contract_id || "";
    const detail = await balance(roomId);
    const meter = detail?.eleMeterList?.[0] || detail?.waterMeterList?.[0];
    if (meter?.parkId) session.apt_park_id = meter.parkId;
    save(session);
    return { tenant: info, balance: detail };
  }

  return {
    ensureToken,
    context,

    async dayDetail(roomId, contractId, year, month) {
      return withAuth(() =>
        request("GET", "/prestore/prestoreBill/dayDetail", {
          query: { roomId, contractId, queryYear: year, queryMonth: month },
        }),
      );
    },

    async monthDetail(roomId, year, month) {
      return withAuth(() =>
        request("GET", "/prestore/prestoreBill/monthDetail", {
          query: { roomId, queryYear: year, queryMonth: month },
        }),
      );
    },

    async payRecord(roomId, year, month) {
      return withAuth(() =>
        request("GET", "/prestore/prestoreBill/payRecord", {
          query: { roomId, queryYear: year, queryMonth: month },
        }),
      );
    },

    async unpaid(pageSize = 100) {
      return withAuth(() =>
        request("GET", "/mobile/long/order/itemList", {
          query: { status: 0, pageNum: 1, pageSize, lesseeType: 0 },
        }),
      );
    },

    async payments(pageSize = 50) {
      return withAuth(() =>
        request("GET", "/charge/order/appList", {
          query: { status: 1, pageNum: 1, pageSize, lesseeType: 0 },
        }),
      );
    },

    async notices(pageSize = 10) {
      const { balance: detail } = await context();
      const parkId = detail?.eleMeterList?.[0]?.parkId || session.apt_park_id;
      if (!parkId) throw new TorchError("no_park", "没有公寓园区编号，读不到公告。");
      const page = await withAuth(() =>
        request("GET", "/mobile/board/list", {
          query: { pageNum: 1, pageSize, parkId },
        }),
      );
      return page?.records || [];
    },

    async billStatus() {
      return withAuth(() => request("GET", "/lease/longApartmentLease/billStatus"));
    },

    async unread() {
      return withAuth(() => request("GET", "/message/record/unread/count"));
    },
  };
}

export async function loadMonth(api, roomId, contractId, year, month, { daily }) {
  const period = monthKey(year, month);
  let monthRows = null;
  let monthError = "";
  try {
    monthRows = await api.monthDetail(roomId, year, month);
  } catch (error) {
    if (!(error instanceof TorchError)) throw error;
    monthError = error.message;
  }
  let days = null;
  if (daily && contractId) {
    try {
      const rows = await api.dayDetail(roomId, contractId, year, month);
      days = dailyRows(rows);
    } catch (error) {
      if (!(error instanceof TorchError)) throw error;
      if (!monthError) monthError = error.message;
    }
  }
  const totals = sumUsage(monthRows?.length ? monthRows : daysToRaw(days));
  return { period, totals, days, month_error: monthError };
}

function daysToRaw(days) {
  if (!days) return [];
  return days.map((day) => ({
    meterType: day.name === "水" ? 0 : day.name === "电" ? 1 : -1,
    number: day.quantity,
    totalMoney: day.amount,
  }));
}

export function usagePayload(roomName, balance, blocks) {
  const totals = mergeTotals(blocks.flatMap((block) => block.totals || []));
  const period = blocks.length === 1 ? blocks[0].period : `${blocks[0].period} 至 ${blocks[blocks.length - 1].period}`;
  const summary = usageSentence(roomName, balance, totals, period);
  const data = {
    room_name: roomName,
    balance,
    period,
    totals,
    months: blocks.map((block) => ({
      period: block.period,
      totals: block.totals,
      days: block.days,
      error: block.month_error || "",
    })),
  };
  if (blocks.length === 1) {
    data.days = blocks[0].days;
    if (blocks[0].month_error) data.month_error = blocks[0].month_error;
  }
  return { summary, data };
}

function mergeTotals(items) {
  const map = new Map();
  for (const item of items) {
    const key = item.meter_type;
    if (!map.has(key)) {
      map.set(key, { ...item, quantity: 0, amount: 0, days: 0 });
    }
    const bucket = map.get(key);
    bucket.quantity = Math.round((bucket.quantity + item.quantity) * 100) / 100;
    bucket.amount = money(bucket.amount + item.amount);
    bucket.days += item.days || 0;
    if (bucket.quantity) bucket.unit_price = Math.round((bucket.amount / bucket.quantity) * 10000) / 10000;
  }
  return [...map.values()];
}

function tokenStale(session) {
  const exp = jwtExpiry(session.apt_token);
  if (exp && Date.now() > exp - 60_000) return true;
  if (!session.apt_token_at) return true;
  return Date.now() - session.apt_token_at > TOKEN_TTL_MS;
}

function jwtExpiry(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const json = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return json.exp ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function unwrapApt(status, json) {
  if (status === 401) {
    throw new TorchError("session_expired", "公寓登录已失效。", "torchpark login --session <loginsession>", 3);
  }
  if (!json || typeof json !== "object") {
    throw new TorchError("bad_response", "公寓接口没有返回 JSON。");
  }
  if (Number(json.code) !== 200) {
    const message = json.msg || json.message || "公寓接口失败";
    if (/登录|失效|认证|token|未授权/i.test(message)) {
      throw new TorchError("session_expired", message, "torchpark login --session <loginsession>", 3);
    }
    throw new TorchError("api", message);
  }
  return json.data;
}
