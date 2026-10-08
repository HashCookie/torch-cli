import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { createApt, loadMonth, usagePayload } from "./apt.js";
import { TorchError } from "./errors.js";
import { createHttp } from "./http.js";
import { printError, printOk } from "./output.js";
import { createPark } from "./park.js";
import {
  addressView,
  balanceView,
  billItems,
  collectServices,
  currentMonth,
  eachMonth,
  matchService,
  noticeView,
  parseMonth,
  paymentItems,
  profileView,
  serviceLink,
} from "./present.js";
import { encryptPassword } from "./rsa.js";
import { clearSession, loadConfig, loadSession, saveSession } from "./session.js";

const HELP = `torchpark

查询账户、首页服务、电费、水费和房租账单。成功时向 stdout 打印 JSON：
  { "ok": true, "summary": "一句人话", "data": {} }
失败时向 stderr 打印 JSON，进程退出码非 0。

登录
  torchpark login --session <loginsession>
  TORCHPARK_PASSWORD=... torchpark login --phone <手机号>
  torchpark logout                 只删除本机会话
  torchpark logout --remote --yes  同时退出手机上的登录
  torchpark status
  torchpark whoami

园区
  torchpark home
  torchpark mine
  torchpark open <名称>
  torchpark parks
  torchpark address
  torchpark messages
  torchpark tasks

水电和账单
  torchpark apt balance
  torchpark apt usage [--month YYYY-MM] [--from YYYY-MM --to YYYY-MM] [--no-daily]
  torchpark apt bills
  torchpark apt payments
  torchpark apt notices
  torchpark apt topups [--month YYYY-MM]
  torchpark apt whoami

--text 只打印 summary。服务器地址在项目目录的 config.json，会话在同目录的 session.json。
`;

export function main(argv = process.argv.slice(2), io = {}) {
  return run(argv, io).catch((error) => {
    if (error instanceof TorchError) {
      printError(error.toJSON());
      process.exitCode = error.exitCode;
      return;
    }
    printError({ ok: false, error: { type: "internal", message: error.message } });
    process.exitCode = 1;
  });
}

async function run(argv, io) {
  const { positionals, flags } = parseArgs(argv);
  const text = Boolean(flags.text);
  if (flags.help || flags.h || positionals.length === 0) {
    output.write(HELP);
    return;
  }
  const command = positionals[0];
  const rest = positionals.slice(1);
  const app = createApp(io);

  if (command === "login") return finish(await cmdLogin(app, flags), text);
  if (command === "logout") return finish(await cmdLogout(app, flags), text);
  if (command === "status") return finish(cmdStatus(app), text);
  if (command === "whoami") return finish(await cmdWhoami(app), text);
  if (command === "home") return finish(await cmdServices(app, "home"), text);
  if (command === "mine") return finish(await cmdServices(app, "mine"), text);
  if (command === "open") return finish(await cmdOpen(app, rest[0]), text);
  if (command === "parks") return finish(await cmdParks(app), text);
  if (command === "address") return finish(await cmdAddress(app), text);
  if (command === "messages") return finish(await cmdMessages(app), text);
  if (command === "tasks") return finish(await cmdTasks(app), text);
  if (command === "apt") return finish(await cmdApt(app, rest, flags), text);
  throw new TorchError("usage", `没有这个命令：${command}`, "torchpark --help");
}

function createApp(io) {
  const config = io.config || loadConfig();
  const session = io.session === undefined ? { ...(loadSession() || {}) } : { ...io.session };
  const save = (next) => {
    const copy = { ...next };
    for (const key of Object.keys(session)) delete session[key];
    Object.assign(session, copy);
    if (io.save) io.save({ ...session });
    else saveSession(session);
  };
  const http = io.http || createHttp(io.fetch);
  const park = createPark(http, config, session);
  const apt = createApt(http, config, session, save);
  return { config, session, save, park, apt, clear: io.clear || clearSession };
}

function finish(result, text) {
  printOk({ ok: true, summary: result.summary, data: result.data ?? null }, text ? result.summary : null);
}

async function cmdLogin(app, flags) {
  if (flags.session) {
    app.save({ loginsession: String(flags.session) });
    try {
      const next = await app.park.profileByToken();
      app.save(next);
    } catch (error) {
      if (!(error instanceof TorchError)) throw error;
      return {
        summary: "会话已保存，但没有拉到用户资料。",
        data: { logged_in: true, profile_error: error.message },
      };
    }
    const view = profileView(app.session);
    return { summary: `已登录，${view.summary}`, data: view.data };
  }
  if (flags.phone) {
    const password = process.env.TORCHPARK_PASSWORD || (await promptPassword());
    const cipher = encryptPassword(app.config.rsa_public_key_pem, password);
    const next = await app.park.loginWithPassword(String(flags.phone), cipher);
    app.save(next);
    const view = profileView(next);
    return { summary: `已登录，${view.summary}`, data: view.data };
  }
  throw new TorchError("usage", "登录需要 --session 或 --phone。", "torchpark login --session <loginsession>");
}

async function promptPassword() {
  if (!input.isTTY) {
    throw new TorchError("usage", "没有交互终端，也没有 TORCHPARK_PASSWORD。", "TORCHPARK_PASSWORD=... torchpark login --phone <手机号>");
  }
  const rl = createInterface({ input, output });
  try {
    const value = await rl.question("密码: ");
    if (!value) throw new TorchError("usage", "密码是空的。");
    return value;
  } finally {
    rl.close();
  }
}

async function cmdLogout(app, flags) {
  if (flags.remote && !flags.yes) {
    throw new TorchError(
      "confirmation_required",
      "这会退出手机上的登录。",
      "确认后执行 torchpark logout --remote --yes",
      10,
    );
  }
  if (flags.remote) {
    await app.park.logoutRemote();
    app.clear();
    return { summary: "已退出，手机和本机的登录都已清除。", data: { remote: true } };
  }
  app.clear();
  return { summary: "已清除本机会话，手机上的登录还在。", data: { remote: false } };
}

function cmdStatus(app) {
  const session = app.session;
  if (!session?.loginsession) {
    return { summary: "未登录", data: { logged_in: false } };
  }
  const view = profileView(session);
  return {
    summary: view.summary,
    data: { ...view.data, apartment_token: Boolean(session.apt_token) },
  };
}

async function cmdWhoami(app) {
  app.save(await app.park.whoami());
  return profileView(app.session);
}

async function cmdServices(app, which) {
  const payload = which === "mine" ? await app.park.mine() : await app.park.home();
  const entries = collectServices(payload).filter((item) => !String(item.action).startsWith("http") || which === "home");
  const services = entries.filter((item) => !serviceLink(item));
  const links = entries.filter((item) => serviceLink(item));
  const names = services.map((item) => item.title);
  const summary = names.length ? `${which === "mine" ? "我的" : "首页"}：${names.join("、")}` : "没有入口";
  return { summary, data: { services, links } };
}

async function cmdOpen(app, name) {
  if (!name) throw new TorchError("usage", "要写服务名称。", "torchpark open <名称>");
  const entries = [
    ...collectServices(await app.park.home()),
    ...collectServices(await app.park.mine()),
  ];
  const { match, candidates } = matchService(entries, name);
  if (!match) {
    const titles = (candidates || []).map((item) => item.title);
    if (!titles.length) throw new TorchError("not_found", `没有找到「${name}」。`, "先执行 torchpark home");
    throw new TorchError("ambiguous", `「${name}」匹配到多个入口：${titles.join("、")}`);
  }
  const link = serviceLink(match);
  if (link) {
    return { summary: `${match.title}：${link}`, data: { ...match, url: link } };
  }
  if (/^\d+$/.test(String(match.action))) {
    const detail = await app.park.openService(match.action);
    const url = typeof detail?.content === "string" ? detail.content : "";
    return {
      summary: url ? `${detail.title || match.title}：${url}` : (detail?.title || match.title),
      data: { title: detail?.title || match.title, action: match.action, url, verify_type: detail?.verifyType ?? null },
    };
  }
  return {
    summary: `${match.title} 是 App 内页面（${match.action}）`,
    data: { ...match, url: "" },
  };
}

async function cmdParks(app) {
  const parks = await app.park.parks();
  const names = parks.map((item) => item.name).filter(Boolean);
  return { summary: names.join("、") || "没有园区", data: { parks } };
}

async function cmdAddress(app) {
  const view = addressView(await app.park.address());
  return { summary: view.summary, data: { addresses: view.items } };
}

async function cmdMessages(app) {
  const body = await app.park.messages();
  const items = Array.isArray(body) ? body : [];
  return { summary: items.length ? `消息 ${items.length} 条` : "没有新消息", data: { items } };
}

async function cmdTasks(app) {
  const count = await app.park.taskCount();
  const list = await app.park.taskList();
  const items = Array.isArray(list) ? list : list?.records || list?.list || [];
  const number = typeof count === "number" ? count : items.length;
  return { summary: `待办 ${number}`, data: { count: number, items } };
}

async function cmdApt(app, rest, flags) {
  const sub = rest[0];
  if (!sub) throw new TorchError("usage", "公寓命令不完整。", "torchpark apt balance");
  if (sub === "whoami" || sub === "balance") {
    const { tenant, balance } = await app.apt.context();
    const view = balanceView(balance, tenant);
    return { summary: view.summary, data: view.data };
  }
  if (sub === "usage") return aptUsage(app, flags);
  if (sub === "bills") {
    const page = await app.apt.unpaid();
    const view = billItems(page?.records || []);
    let billStatus = null;
    try {
      billStatus = await app.apt.billStatus();
    } catch (error) {
      if (!(error instanceof TorchError)) throw error;
    }
    return { summary: view.summary, data: { ...view.data, bill_status: billStatus } };
  }
  if (sub === "payments") {
    const page = await app.apt.payments();
    const view = paymentItems(page?.records || []);
    return { summary: view.summary, data: { total: page?.total ?? view.items.length, items: view.items } };
  }
  if (sub === "notices") {
    const view = noticeView(await app.apt.notices());
    return { summary: view.summary, data: { notices: view.items } };
  }
  if (sub === "topups") {
    const { tenant } = await app.apt.context();
    const month = flags.month ? parseMonth(flags.month) : currentMonth();
    if (!month) throw new TorchError("usage", "--month 要用 YYYY-MM。");
    const rows = await app.apt.payRecord(tenant.roomId, month.year, month.month);
    const items = Array.isArray(rows) ? rows : [];
    return {
      summary: items.length ? `预存缴费 ${items.length} 笔` : `${month.year}-${String(month.month).padStart(2, "0")} 没有预存缴费记录`,
      data: { items },
    };
  }
  throw new TorchError("usage", `没有这个公寓命令：${sub}`, "torchpark apt balance");
}

async function aptUsage(app, flags) {
  const { tenant, balance } = await app.apt.context();
  const roomName = tenant.roomName || "";
  const balanceAmount = balance?.prestoreBalance != null ? Math.round(Number(balance.prestoreBalance) * 100) / 100 : null;
  const daily = !flags["no-daily"];
  let months;
  if (flags.from || flags.to) {
    const from = parseMonth(flags.from);
    const to = parseMonth(flags.to);
    if (!from || !to) throw new TorchError("usage", "--from 和 --to 都要用 YYYY-MM。");
    months = eachMonth(from, to);
    if (months.length > 36) throw new TorchError("usage", "一次最多查 36 个月。");
  } else {
    const month = flags.month ? parseMonth(flags.month) : currentMonth();
    if (!month) throw new TorchError("usage", "--month 要用 YYYY-MM。");
    months = [month];
  }
  const blocks = [];
  for (const month of months) {
    blocks.push(await loadMonth(app.apt, tenant.roomId, tenant.contractId, month.year, month.month, { daily: daily && months.length === 1 }));
  }
  return usagePayload(roomName, balanceAmount, blocks);
}

export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const body = token.slice(2);
    const eq = body.indexOf("=");
    if (eq >= 0) {
      flags[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) flags[body] = true;
    else {
      flags[body] = next;
      index += 1;
    }
  }
  return { positionals, flags };
}
