import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_CONFIG = {
  park_base: "",
  apt_base: "",
  apt_origin: "",
  user_agent: "",
  device_type: "iphone",
  app_version: "1.3.3",
  area_id: "1",
  park_id: "1",
  rsa_public_key_pem: "",
};

export function configDir() {
  if (process.env.TORCHPARK_HOME) return process.env.TORCHPARK_HOME;
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

export function sessionPath() {
  return join(configDir(), "session.json");
}

export function configPath() {
  return join(configDir(), "config.json");
}

export function loadConfig() {
  const data = { ...DEFAULT_CONFIG };
  try {
    const stored = JSON.parse(readFileSync(configPath(), "utf8"));
    if (stored && typeof stored === "object") Object.assign(data, stored);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return data;
}

export function loadSession() {
  try {
    const data = JSON.parse(readFileSync(sessionPath(), "utf8"));
    if (!data || typeof data !== "object" || !data.loginsession) return null;
    return data;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function saveSession(data) {
  writeSecret(sessionPath(), data);
}

export function saveConfig(data) {
  writeSecret(configPath(), data);
}

export function clearSession() {
  try {
    unlinkSync(sessionPath());
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function writeSecret(path, data) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
  chmodSync(path, 0o600);
}
