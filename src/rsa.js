import { constants, publicEncrypt } from "node:crypto";
import { TorchError } from "./errors.js";

export function encryptPassword(publicKeyText, password) {
  const key = normalizePublicKey(publicKeyText);
  try {
    const encrypted = publicEncrypt(
      { key, padding: constants.RSA_PKCS1_PADDING },
      Buffer.from(password, "utf8"),
    );
    return encrypted.toString("base64");
  } catch (error) {
    throw new TorchError("rsa_key_invalid", "RSA 公钥无法用于加密。");
  }
}

function normalizePublicKey(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    throw new TorchError(
      "rsa_key_missing",
      "没有配置园区登录用的 RSA 公钥。",
      "把公钥写进项目目录 config.json 的 rsa_public_key_pem，或改用 torchpark login --session",
    );
  }
  if (raw.includes("BEGIN PUBLIC KEY")) return raw;
  const body = raw.replace(/\s+/g, "");
  const lines = body.match(/.{1,64}/g) || [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----\n`;
}
