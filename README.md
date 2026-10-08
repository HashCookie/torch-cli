# torchpark

人和 AI 用同一套命令查询账户、首页服务、电费、水费和房租账单。

成功时 stdout 是 JSON。失败时 stderr 是 JSON，退出码非 0。

```json
{
  "ok": true,
  "summary": "A栋 / 101室，预存余额 20.54 元，2026-10，水 0.1吨 0.52 元，电 30.3度 24.24 元",
  "data": {}
}
```

```json
{
  "ok": false,
  "error": {
    "type": "session_expired",
    "message": "园区会话已失效。",
    "hint": "torchpark login --session <loginsession>"
  }
}
```

## 安装

需要 Node.js 18 或更新版本。没有第三方依赖。

```bash
cd ~/Desktop/torch-cli
npm link
cp config.example.json config.json
torchpark --help
```

不安装也可以：

```bash
node ~/Desktop/torch-cli/bin/torchpark.js --help
```

把项目目录里 `config.json` 的 `park_base`、`apt_base`、`apt_origin` 换成实际服务器。`config.json` 和登录后生成的 `session.json` 都在 `.gitignore` 里，不会被提交。

## 登录

公寓接口用园区的 `loginsession` 换自己的令牌，命令会自动换，不用单独登录公寓。

```bash
torchpark login --session "<loginsession>"
```

会话写在项目目录的 `session.json`，权限是 `0600`。输出里不打印会话、公寓令牌和完整手机号。

手机号密码登录需要把 RSA 公钥写进 `rsa_public_key_pem`，再执行：

```bash
TORCHPARK_PASSWORD='你的密码' torchpark login --phone 13800138000
```

不要把密码放进命令参数，那会留在 shell 历史里。

`torchpark logout` 只删本机文件。`torchpark logout --remote --yes` 才会退出手机上的登录。

## 常用命令

```bash
torchpark whoami
torchpark home
torchpark open <名称>
torchpark apt balance
torchpark apt usage
torchpark apt usage --month 2026-08
torchpark apt usage --from 2025-08 --to 2026-10 --no-daily
torchpark apt bills
torchpark apt payments
torchpark apt notices
```

电和水的按日账单用 `meterType` 区分：`1` 是电，单位度，2026 年单价 0.80 元；`0` 是水，单位吨，2026 年单价 5.20 元。命令输出已经换成「电」「水」。

## 这次没有做的事

缴费、充值、报修、退租没有写操作。没有配置公钥时不能用手机号密码登录。会话失效后重新 `login --session`。
