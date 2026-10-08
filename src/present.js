// 预存日账单的 meterType。电表供应商是 ELE，水表是 WATER。
// 2026 年单价能对上：电 0.80 元/度，水 5.20 元/吨。
export const METER_NAMES = { 0: "水", 1: "电" };
export const METER_UNITS = { 0: "吨", 1: "度" };

export const ORDER_TYPES = {
  0: "首次合并支付",
  1: "租金",
  2: "押金",
  3: "专家公寓租赁费用",
  4: "临时收费",
  5: "预存缴费",
  6: "水费支出",
  7: "电费支出",
  8: "专家临时收费",
  9: "专家公寓押金",
  10: "合并支付",
  11: "押金退还",
  12: "退租费用",
};

export const ITEM_TYPES = {
  0: "首笔租金",
  1: "租金",
  2: "押金",
  3: "预存",
  4: "专家公寓租金",
  5: "临时收费",
  6: "临时收费其他费用",
  7: "水费",
  8: "电费",
  9: "专家临时收费",
  10: "专家临时收费其他费用",
  11: "专家公寓押金",
  13: "首笔综合费用",
  14: "综合费用",
  15: "押金退还",
  16: "租金账单退还",
  17: "预存账单退还",
  18: "综合费用账单退还",
  19: "退租临时收费",
  20: "退租缴费",
  21: "租金违约金",
  22: "换房费",
  23: "物赔费",
  24: "房卡赔偿金",
};

const PAY_STATUS = { 0: "未支付", 1: "已支付" };

export function maskPhone(phone) {
  if (!phone || phone.length < 7) return phone || "";
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export function money(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

export function sumUsage(rows) {
  const buckets = new Map();
  for (const row of rows || []) {
    const meterType = row.meterType;
    if (!buckets.has(meterType)) {
      buckets.set(meterType, {
        meter_type: meterType,
        name: METER_NAMES[meterType] || `类型${meterType}`,
        unit: METER_UNITS[meterType] || "",
        quantity: 0,
        amount: 0,
        days: 0,
      });
    }
    const bucket = buckets.get(meterType);
    bucket.quantity += Number(row.number || 0);
    bucket.amount += Number(row.totalMoney || 0);
    bucket.days += 1;
  }
  return [...buckets.values()]
    .map((bucket) => {
      const quantity = Math.round(bucket.quantity * 100) / 100;
      const amount = money(bucket.amount);
      const item = { ...bucket, quantity, amount };
      if (quantity) item.unit_price = Math.round((amount / quantity) * 10000) / 10000;
      return item;
    })
    .sort((a, b) => (a.meter_type ?? 99) - (b.meter_type ?? 99));
}

export function usageSentence(roomName, balance, totals, period) {
  const parts = [];
  if (roomName) parts.push(roomName);
  if (balance != null) parts.push(`预存余额 ${balance.toFixed(2)} 元`);
  if (period) parts.push(period);
  for (const item of totals || []) {
    parts.push(`${item.name} ${item.quantity}${item.unit} ${item.amount.toFixed(2)} 元`);
  }
  return parts.join("，") || "没有用量数据";
}

export function dailyRows(rows) {
  return (rows || []).map((row) => ({
    date: row.startTime || "",
    name: METER_NAMES[row.meterType] || `类型${row.meterType}`,
    unit: METER_UNITS[row.meterType] || "",
    quantity: Math.round(Number(row.number || 0) * 100) / 100,
    amount: money(row.totalMoney),
  }));
}

function meterBrief(meter, kind) {
  if (!meter) return null;
  return {
    kind,
    equipment_no: meter.equipmentNo || "",
    reading: meter.nowReading ?? null,
    reading_time: meter.readingTime || "",
  };
}

export function balanceView(info, tenant) {
  const roomName = tenant?.roomName || "";
  const balance = info ? money(info.prestoreBalance) : null;
  const electric = info?.eleMeterList?.[0] || null;
  const water = info?.waterMeterList?.[0] || null;
  const data = {
    room_name: roomName,
    user_name: tenant?.userName || "",
    balance,
    continue_prestore: info?.continuePrestore ?? null,
    updated_at: info?.updateTime || "",
    electric_meter: meterBrief(electric, "电"),
    water_meter: meterBrief(water, "水"),
    room_id: tenant?.roomId ?? null,
    contract_id: tenant?.contractId || "",
    park_id: electric?.parkId ?? water?.parkId ?? null,
  };
  const bits = [roomName, data.user_name].filter(Boolean);
  if (balance != null) bits.push(`预存余额 ${balance.toFixed(2)} 元`);
  if (electric?.nowReading != null) bits.push(`电表 ${electric.nowReading} 度`);
  if (water?.nowReading != null) bits.push(`水表 ${water.nowReading} 吨`);
  return { summary: bits.join("，"), data };
}

export function collectServices(payload) {
  const found = [];
  const walk = (node, section) => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item, section);
      return;
    }
    if (!node || typeof node !== "object") return;
    const title = node.title;
    const action = node.action || "";
    const content = typeof node.content === "string" ? node.content : "";
    if (title && (action || content)) {
      found.push({ section, title, action, content });
    }
    let nextSection = section;
    if (node.header?.title) nextSection = node.header.title;
    else if (node.sectionName) nextSection = node.sectionName;
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") walk(value, nextSection);
    }
  };
  walk(payload || {}, "");
  const seen = new Set();
  return found.filter((item) => {
    const key = `${item.title}\0${item.action}\0${item.content}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function matchService(entries, name) {
  const wanted = String(name || "").trim();
  const exact = entries.filter((item) => item.title === wanted);
  if (exact.length === 1) return { match: exact[0], candidates: null };
  if (exact.length > 1) return { match: null, candidates: exact };
  const partial = entries.filter((item) => wanted && item.title.includes(wanted));
  if (partial.length === 1) return { match: partial[0], candidates: null };
  if (partial.length > 1) return { match: null, candidates: partial };
  return { match: null, candidates: [] };
}

export function serviceLink(entry) {
  for (const value of [entry?.content, entry?.action]) {
    if (typeof value === "string" && value.startsWith("http")) return value;
  }
  return "";
}

export function htmlToText(value) {
  let text = String(value || "");
  text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/p>/gi, "\n");
  text = text.replace(/<[^>]+>/g, "");
  text = text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function noticeView(records) {
  const items = (records || []).map((record) => ({
    title: record.title || "",
    time: record.createTime || "",
    text: htmlToText(record.content || ""),
  }));
  if (!items.length) return { summary: "没有公告", items };
  const titles = items.map((item) => item.title).filter(Boolean).join("；");
  return { summary: `公告 ${items.length} 条：${titles}`, items };
}

export function billItems(records) {
  const items = (records || []).map((record) => ({
    name: record.itemName || ITEM_TYPES[record.itemType] || "",
    item_type: ITEM_TYPES[record.itemType] || record.itemType,
    period_start: record.startTime || "",
    period_end: record.endTime || "",
    amount: money(record.actualMoney),
    paid: money(record.paidMoney),
    due: record.payDueTime || "",
    status: PAY_STATUS[record.status] || `状态${record.status}`,
    room: record.roomNo || "",
    bill_no: record.billNo || "",
  }));
  const total = money(items.reduce((sum, item) => sum + item.amount, 0));
  const summary = items.length ? `待支付 ${items.length} 笔，合计 ${total.toFixed(2)} 元` : "没有待支付账单";
  return { summary, data: { total, items } };
}

export function paymentItems(records) {
  const items = (records || []).map((record) => ({
    name: record.orderMontageName || record.orderName || "",
    order_type: ORDER_TYPES[record.orderType] || record.orderType,
    amount: money(record.total ?? record.actualMoney),
    paid_at: record.payTime || record.createTime || "",
    status: PAY_STATUS[record.status] || `状态${record.status}`,
    room: record.roomNo || "",
    contract_no: record.contractNo || "",
    bill_no: record.billNo || "",
  }));
  if (!items.length) return { summary: "没有已支付记录", items };
  const first = items[0];
  return {
    summary: `已支付 ${items.length} 笔，最近一笔 ${first.paid_at} ${first.amount.toFixed(2)} 元`,
    items,
  };
}

export function addressView(rows) {
  const items = (rows || []).map((row) => ({
    region: row.regionName || "",
    building: row.buildingName || "",
    floor: row.floorName || "",
    room: row.roomNum || "",
    area: row.architectureArea || "",
  }));
  if (!items.length) return { summary: "没有公司地址", items };
  const first = items[0];
  const summary = [first.region, first.building, first.floor, first.room].filter(Boolean).join(" ");
  return { summary, items };
}

export function profileView(session) {
  const name = session.real_name || "";
  const nick = session.nick_name || "";
  let who = name || nick;
  if (name && nick && nick !== name) who = `${name}（${nick}）`;
  const bits = [who, session.company_name, session.park_name].filter(Boolean);
  return {
    summary: bits.join("，") || "已登录",
    data: {
      real_name: name,
      nick_name: nick,
      phone: maskPhone(session.phone || ""),
      company_name: session.company_name || "",
      park_name: session.park_name || "",
      logged_in: Boolean(session.loginsession),
    },
  };
}

export function parseMonth(value) {
  const match = /^(\d{4})-(\d{1,2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function eachMonth(from, to) {
  const months = [];
  let year = from.year;
  let month = from.month;
  while (year < to.year || (year === to.year && month <= to.month)) {
    months.push({ year, month });
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
    if (months.length > 36) break;
  }
  return months;
}

export function currentMonth() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}
