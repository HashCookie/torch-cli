import { TorchError } from "./errors.js";

export function createPark(http, config, session) {
  const base = String(config.park_base || "").replace(/\/$/, "");
  if (!base) {
    throw new TorchError(
      "config_missing",
      "还没有配置 park_base。",
      "在项目目录填写 config.json 里的服务器地址",
    );
  }
  const appHeaders = {
    deviceType: config.device_type || "iphone",
    version: config.app_version || "1.3.3",
  };
  if (config.user_agent) appHeaders["User-Agent"] = config.user_agent;

  function context(extra = {}) {
    return {
      areaId: String(config.area_id || "1"),
      globalAreaId: String(config.area_id || "1"),
      parkId: String(session.park_id || config.park_id || "1"),
      globalCompanyId: session.company_id || "",
      loginsession: session.loginsession || "",
      ...extra,
    };
  }

  async function request(method, path, { query, body, headers } = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    const { status, json } = await http.requestJson(method, url, { ...appHeaders, ...headers }, body);
    return unwrapPark(status, json);
  }

  return {
    async loginWithPassword(phone, passwordCipher) {
      const body = await request("POST", "/portal/open/rsalogin", {
        body: {
          password: passwordCipher,
          customId: phone,
          areaId: String(config.area_id || "1"),
          globalAreaId: String(config.area_id || "1"),
          parkId: String(config.park_id || "1"),
        },
      });
      return sessionFromLogin(body);
    },

    async profileByToken() {
      requireSession(session);
      const body = await request("GET", "/portal/app/user/findAppUserByToken", {
        query: context({ loginsession: undefined, globalCompanyId: "" }),
        headers: { loginsession: session.loginsession },
      });
      return sessionFromProfile(session, body);
    },

    async whoami() {
      requireSession(session);
      if (!session.user_id) return this.profileByToken();
      const body = await request("GET", "/portal/app/user/findUserByUserId", {
        query: context({ userId: session.user_id }),
      });
      return sessionFromProfile(session, body);
    },

    async logoutRemote() {
      requireSession(session);
      await request("GET", "/portal/app/logout", { query: context() });
    },

    async parks() {
      const body = await request("GET", "/portal/open/park/getAllParkList", {
        query: context(),
      });
      const rows = asList(body);
      return rows.map((row) => ({
        id: String(row.id ?? row.parkId ?? ""),
        name: row.name || row.parkName || "",
      }));
    },

    async address() {
      requireSession(session);
      if (!session.company_id) {
        throw new TorchError("missing_company", "会话里没有公司。", "先执行 torchpark login，或 torchpark whoami");
      }
      const body = await request("GET", "/portal/app/companyAddressRelation/findListByCompanyId", {
        query: context({ companyId: session.company_id }),
      });
      return asList(body);
    },

    async home() {
      const body = await request("POST", "/ipark-web/rest/open/getAppConfig", {
        body: {
          parkId: String(session.park_id || config.park_id || "1"),
          globalAreaId: String(config.area_id || "1"),
          portalId: "2",
          appVersion: "1.3.3",
          userId: session.user_id || "",
          areaId: String(config.area_id || "1"),
        },
      });
      return body;
    },

    async mine() {
      requireSession(session);
      return request("POST", "/ipark-web/rest/open/getAppConfigMine", {
        body: context({ userId: session.user_id || "" }),
      });
    },

    async openService(id) {
      requireSession(session);
      return request("POST", "/ipark-web/rest/open/customizeService/getCustomizeService", {
        body: context({ id: String(id) }),
      });
    },

    async messages() {
      requireSession(session);
      return request("POST", "/ipark-mobile/message/pullMessage", {
        body: context({ userId: session.user_id || "", appStart: false }),
      });
    },

    async taskCount() {
      requireSession(session);
      return request("POST", "/ipark-web/processcommon/selectMyTaskOrApplyCount", {
        body: context({ type: 11 }),
      });
    },

    async taskList(page = 1, pageSize = 20) {
      requireSession(session);
      return request("POST", "/ipark-web/processcommon/selectMyTaskOrApply", {
        body: context({ type: 11, pageNum: page, pageSize }),
      });
    },
  };
}

export function sessionFromLogin(body) {
  const info = body?.userInfo || {};
  const company = (info.companyList || [])[0] || {};
  const park = (info.parkList || [])[0] || {};
  if (!body?.loginsession) {
    throw new TorchError("bad_response", "登录响应里没有会话。");
  }
  return {
    loginsession: body.loginsession,
    refresh_token: body.refreshToken || "",
    user_id: info.id || "",
    company_id: info.companyId || company.id || "",
    company_name: company.name || info.enterpriseName || "",
    park_id: info.parkId || park.id || "1",
    park_name: park.name || "",
    phone: info.mobilephone || "",
    real_name: info.realname || info.realName || "",
    nick_name: info.nickName || "",
  };
}

export function sessionFromProfile(session, body) {
  return {
    ...session,
    user_id: body.id || session.user_id || "",
    company_id: body.companyId || session.company_id || "",
    company_name: body.companyName || session.company_name || "",
    park_id: body.parkId || session.park_id || "1",
    park_name: body.parkName || session.park_name || "",
    phone: body.phone || body.mobilephone || session.phone || "",
    real_name: body.realName || body.realname || session.real_name || "",
    nick_name: body.nickName || session.nick_name || "",
  };
}

function requireSession(session) {
  if (!session?.loginsession) {
    throw new TorchError("not_logged_in", "还没有登录。", "torchpark login --session <loginsession>", 2);
  }
}

function asList(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.list)) return body.list;
  if (Array.isArray(body?.records)) return body.records;
  return [];
}

export function unwrapPark(status, json) {
  if (status === 401) {
    throw new TorchError("session_expired", "园区会话已失效。", "torchpark login --session <loginsession>", 3);
  }
  if (!json || typeof json !== "object") {
    throw new TorchError("bad_response", "园区接口没有返回 JSON。");
  }
  const code = json.code;
  const success = json.success === true || String(code) === "200";
  if (!success) {
    const message = json.message || json.msg || "园区接口失败";
    if (/登录|失效|session|未授权|token/i.test(message)) {
      throw new TorchError("session_expired", message, "torchpark login --session <loginsession>", 3);
    }
    throw new TorchError("api", message);
  }
  return json.body;
}
