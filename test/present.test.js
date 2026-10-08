import assert from "node:assert/strict";
import { generateKeyPairSync, privateDecrypt, constants } from "node:crypto";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { encryptPassword } from "../src/rsa.js";
import { saveSession } from "../src/session.js";
import { htmlToText, matchService, sumUsage, usageSentence } from "../src/present.js";

const OCTOBER = [
  { meterType: 0, number: 0.1, totalMoney: 0.52, startTime: "2026-10-01" },
  { meterType: 1, number: 1.5, totalMoney: 1.2, startTime: "2026-10-01" },
  { meterType: 1, number: 1.8, totalMoney: 1.44, startTime: "2026-10-02" },
  { meterType: 1, number: 1.5, totalMoney: 1.2, startTime: "2026-10-03" },
  { meterType: 1, number: 1.5, totalMoney: 1.2, startTime: "2026-10-04" },
  { meterType: 1, number: 4.3, totalMoney: 3.44, startTime: "2026-10-05" },
  { meterType: 1, number: 7.2, totalMoney: 5.76, startTime: "2026-10-06" },
  { meterType: 1, number: 6.9, totalMoney: 5.52, startTime: "2026-10-07" },
  { meterType: 1, number: 5.6, totalMoney: 4.48, startTime: "2026-10-08" },
];

test("sums electricity and water the way the apartment bill does", () => {
  const totals = sumUsage(OCTOBER);
  assert.deepEqual(
    totals.map((item) => [item.name, item.quantity, item.amount, item.unit_price]),
    [
      ["水", 0.1, 0.52, 5.2],
      ["电", 30.3, 24.24, 0.8],
    ],
  );
  assert.equal(
    usageSentence("A栋 / 101室", 20.54, totals, "2026-10"),
    "A栋 / 101室，预存余额 20.54 元，2026-10，水 0.1吨 0.52 元，电 30.3度 24.24 元",
  );
});

test("strips notice html and matches a service by name", () => {
  assert.equal(htmlToText("<p>请及时预存水电费</p><p>房租</p>"), "请及时预存水电费\n房租");
  const entries = [
    { title: "水电", action: "1232", content: "" },
    { title: "钱包", action: "1231", content: "" },
  ];
  assert.equal(matchService(entries, "水电").match.title, "水电");
  assert.equal(matchService(entries, "没有").match, null);
});

test("encrypts a password with PKCS1 so the park login can use it", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const cipher = encryptPassword(pem, "secret");
  const plain = privateDecrypt(
    { key: privateKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(cipher, "base64"),
  );
  assert.equal(plain.toString(), "secret");
});

test("session file is readable only by the owner", () => {
  const dir = mkdtempSync(join(tmpdir(), "torchpark-"));
  process.env.TORCHPARK_HOME = dir;
  saveSession({ loginsession: "abc" });
  assert.equal(statSync(join(dir, "session.json")).mode & 0o777, 0o600);
  delete process.env.TORCHPARK_HOME;
});
