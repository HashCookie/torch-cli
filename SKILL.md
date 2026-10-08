---
name: torchpark
description: 查询园区账户、电费、水费、预存余额、房租账单和首页服务。用户提到电费、水费、预存余额、房租账单或园区服务时使用。通过 torchpark 命令获取 JSON。
---

# torchpark

用 `torchpark` 查询账户、电费、水费和房租。可执行文件在 `~/Desktop/torch-cli`。未安装时用 `node ~/Desktop/torch-cli/bin/torchpark.js`。

命令成功时 stdout 是一行 JSON：`ok`、`summary`、`data`。把 `summary` 直接告诉用户。失败时看 stderr 的 `error.type` 和 `error.hint`，按 hint 处理，不要把会话、令牌、公钥或完整手机号写进回复。

## 命令

| 用户想知道 | 命令 |
|---|---|
| 我是谁、哪个公司 | `torchpark whoami` |
| 首页有什么 | `torchpark home` |
| 打开首页里的某个入口 | `torchpark open <名称>` |
| 电费、水费、余额、本月用量 | `torchpark apt usage` |
| 某个月 | `torchpark apt usage --month 2026-08` |
| 跨月合计 | `torchpark apt usage --from 2025-08 --to 2026-10 --no-daily` |
| 电表水表读数 | `torchpark apt balance` |
| 待支付房租 | `torchpark apt bills` |
| 已支付账单 | `torchpark apt payments` |
| 公寓公告 | `torchpark apt notices` |
| 预存缴费记录 | `torchpark apt topups --month 2026-10` |

`error.type` 为 `config_missing` 时，让用户填写项目目录里的 `config.json`，不要自己编服务器地址。未登录或 `error.type` 为 `session_expired` 时，向用户要 `loginsession`，然后执行 `torchpark login --session "<值>"`。不要把这个值复述给用户。

密码登录只在配置了 RSA 公钥时可用：`TORCHPARK_PASSWORD` 从环境读取，不要写进命令参数。

`torchpark logout` 只清本机。`logout --remote` 会退出手机登录；没看到用户明确同意时不要加 `--yes`。退出码 10 且 `error.type` 为 `confirmation_required` 时先问用户。

电费不在房租账单里，它从公寓预存余额按天扣。`apt bills` 是租金和综合费用。
