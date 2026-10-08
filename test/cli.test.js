import assert from "node:assert/strict";
import test from "node:test";
import { main } from "../src/cli.js";

async function capture(argv, io) {
  let out = "";
  let err = "";
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  process.stdout.write = (chunk) => {
    out += chunk;
    return true;
  };
  process.stderr.write = (chunk) => {
    err += chunk;
    return true;
  };
  process.exitCode = 0;
  try {
    await main(argv, io);
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
  }
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { out, err, code };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("login --session fills the profile and hides the phone", async () => {
  const saved = [];
  const fetch = async (url) => {
    const path = new URL(url).pathname;
    assert.equal(path, "/portal/app/user/findAppUserByToken");
    return jsonResponse({
      code: "200",
      success: true,
      body: {
        id: "user-1",
        realName: "测试",
        nickName: "demo",
        phone: "13800138000",
        companyId: "company-1",
        companyName: "示例公司",
        parkId: "1",
        parkName: "示例园区",
      },
    });
  };
  const { out, code } = await capture(["login", "--session", "session-1"], {
    fetch,
    session: {},
    config: { park_base: "https://park.test", apt_base: "https://apt.test", area_id: "1", park_id: "1" },
    save: (value) => saved.push(value),
  });
  assert.equal(code, 0);
  const payload = JSON.parse(out);
  assert.equal(payload.ok, true);
  assert.equal(payload.summary, "已登录，测试（demo），示例公司，示例园区");
  assert.equal(payload.data.phone, "138****8000");
  assert.equal(out.includes("13800138000"), false);
  assert.equal(out.includes("session-1"), false);
  assert.equal(saved.at(-1).loginsession, "session-1");
  assert.equal(saved.at(-1).user_id, "user-1");
});

test("apt usage reports the October bill from day rows when the month api has no lease", async () => {
  const days = [
    { meterType: 0, number: 0.1, totalMoney: 0.52, startTime: "2026-10-01" },
    { meterType: 1, number: 10, totalMoney: 8, startTime: "2026-10-01" },
    { meterType: 1, number: 20.3, totalMoney: 16.24, startTime: "2026-10-02" },
  ];
  const fetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/login") {
      return jsonResponse({ code: 200, data: "header.payload.sig" });
    }
    if (path === "/prestore/userBalance/tenantInfo") {
      return jsonResponse({
        code: 200,
        data: { roomId: 1, roomName: "A栋 / 101室", userName: "测试", contractId: "contract-1" },
      });
    }
    if (path === "/prestore/userBalance/info") {
      assert.equal(init.headers.Authorization, "Bearer header.payload.sig");
      return jsonResponse({
        code: 200,
        data: {
          prestoreBalance: 20.54,
          eleMeterList: [{ parkId: 9, nowReading: 7166.4, readingTime: "2026-10-08 05:30:25", equipmentNo: "E1" }],
          waterMeterList: [{ nowReading: 49.1, readingTime: "2026-10-01 04:10:11", equipmentNo: "W1" }],
        },
      });
    }
    if (path === "/prestore/prestoreBill/monthDetail") {
      return jsonResponse({ code: 500, msg: "该时间没有租赁记录", data: null });
    }
    if (path === "/prestore/prestoreBill/dayDetail") {
      return jsonResponse({ code: 200, data: days });
    }
    throw new Error(`unexpected ${path}`);
  };
  const { out, code } = await capture(["apt", "usage", "--month", "2026-10"], {
    fetch,
    session: { loginsession: "session-1" },
    config: { park_base: "https://park.test", apt_base: "https://apt.test", area_id: "1", park_id: "1" },
    save: () => {},
  });
  assert.equal(code, 0);
  const payload = JSON.parse(out);
  assert.equal(payload.summary, "A栋 / 101室，预存余额 20.54 元，2026-10，水 0.1吨 0.52 元，电 30.3度 24.24 元");
  assert.equal(payload.data.days.length, 3);
  assert.equal(payload.data.month_error, "该时间没有租赁记录");
});

test("remote logout waits for confirmation", async () => {
  let cleared = false;
  const { err, code } = await capture(["logout", "--remote"], {
    fetch: async () => jsonResponse({}),
    session: { loginsession: "session-1" },
    config: { park_base: "https://park.test", apt_base: "https://apt.test", area_id: "1", park_id: "1" },
    save: () => {},
    clear: () => {
      cleared = true;
    },
  });
  assert.equal(code, 10);
  assert.equal(cleared, false);
  const payload = JSON.parse(err);
  assert.equal(payload.error.type, "confirmation_required");
});
