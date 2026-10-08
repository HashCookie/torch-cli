import { TorchError } from "./errors.js";

export const USER_AGENT = "torchpark";

export function createHttp(fetchImpl = globalThis.fetch) {
  return {
    async requestJson(method, url, headers = {}, body) {
      const requestHeaders = {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
        ...headers,
      };
      let payload;
      if (body !== undefined) {
        payload = JSON.stringify(body);
        requestHeaders["Content-Type"] = requestHeaders["Content-Type"] || "application/json;charset=utf-8";
      }
      let response;
      try {
        response = await fetchImpl(url, { method, headers: requestHeaders, body: payload });
      } catch (error) {
        throw new TorchError("network", `网络请求失败：${error.message}`, "检查网络后重试");
      }
      const text = await response.text();
      if (!text) return { status: response.status, json: null };
      try {
        return { status: response.status, json: JSON.parse(text) };
      } catch {
        throw new TorchError("bad_response", "服务器返回的不是 JSON。", text.slice(0, 180));
      }
    },
  };
}
