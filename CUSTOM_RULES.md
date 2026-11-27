# 自定义规则：积木编辑器

后台入口：**系统设置 → 安全与限制 → 自定义规则**，地址 `/system-settings/security/custom-rules`。需要 root／超级管理员登录会话；个人访问令牌不能读取、修改或测试规则。

## 管理员使用方法

1. 点击“从模板开始”中的一个模板，或从左侧工具箱拖入事件积木。
2. 将绿色条件积木放入事件的“如果”插槽。需要多个条件时，先放入蓝色“全部满足／任一满足”积木，再往两个插槽内放条件；还可以嵌套组合或“不满足”。
3. 将紫色动作积木放入“执行”区域。参数通过积木内的下拉框、文字框和数字框调整。
4. 在右侧“模拟参数”填写测试数据，或填写已有注册审计的 ID，然后运行测试。
5. 查看逐条条件结果；点击“定位命中积木”可在画布中找到对应规则。测试不会发送验证码、创建账号或执行拦截动作。
6. 建议先开启“仅观察”并保存。确认注册审计中的命中记录符合预期后，再切换“正式执行”，确认并保存。

画布支持拖拽、吸附、缩放、撤销、重做、自动整理，以及右键复制和删除。规则名称、适用入口和启停状态直接显示在最上方的事件积木中。画布下方同步生成文字说明，不需要编写代码或 JSON。

“重新加载”可以放弃尚未保存的修改并恢复当前已保存配置；它不是历史版本回滚。多人同时编辑时，旧版本保存会返回冲突，保留编辑中的积木，管理员可选择重新加载。

## 预制积木

| 分类 | 能力 |
|---|---|
| 事件 | 用户注册、发送注册验证码、OAuth／微信首次创建账号 |
| 文本条件 | UA、邮箱域名、设备摘要、IP 网段 |
| 数字条件 | 同网段近一小时注册数、验证码发送后的秒数、内置风险分 |
| 布尔条件 | 指纹是否存在、设备是否曾被使用、邮箱是否已注册、蜜罐是否填写 |
| 网络条件 | IP 相同、IP 属于 IPv4／IPv6 CIDR |
| 条件组合 | 全部满足、任一满足、不满足 |
| 动作 | 拒绝请求、要求安全验证、取消邀请资格、增加风险分 |

组合积木有两个条件插槽，“不满足”有一个插槽。需要三个以上条件时继续嵌套组合积木。未连接的积木、空的条件插槽或没有动作的事件不能保存。

示例：

```text
当【用户注册】时
  如果【全部满足】
    【设备曾被使用】为【是】
    【同网段近一小时注册数】≥【5】
  执行【取消邀请奖励资格】
```

## 执行约定

- 规则使用现有注册保护总开关。关闭注册保护后，自定义注册规则也不执行；原有全局 Turnstile 要求仍然有效。
- 内置黑名单、临时邮箱拒绝、蜜罐拒绝、限流继续生效。自定义规则不能放行原本被拒绝的请求，也不能减风险分。
- 多条规则读取同一个事实快照；某条规则加分不会改变其他规则读取的“内置风险分”，结果不依赖规则顺序。
- 命中动作合并：拒绝最高优先级；要求验证保留；取消邀请资格保留；增加分数累加并限制在 100 分。
- “拒绝请求”必须是该规则唯一的动作。其他兼容动作可组合，每类动作在同一条规则中最多一个。
- OAuth 新建账号不允许“要求安全验证”动作，也不支持验证码提交间隔或蜜罐条件。此类组合在服务端保存校验时被拒绝。
- 验证码入口命中的“取消邀请资格”会记在成功发送的验证码审计中。后续使用同一邮箱的注册会继承该限制，避免仅在发送邮件时生效。
- 缺少数据不等于零，也不等于“否”。没有指纹时设备是否被使用为不可用；没有发送验证码记录时发送间隔为不可用；这些未知值不会因“不满足”条件而被当作命中。
- 观察模式只记录自定义命中；内置保护照常工作。正式执行时，普通用户只能看到统一失败或验证提示，不会看到内部规则 ID。
- 历史预览只使用已经存储的 IP、网段、UA、邮箱域名和指纹。不会用当前状态推测历史设备重复、历史网段计数或验证码间隔。

当前限制：最多 50 条规则、每条最多 32 个条件节点、嵌套五层、四个动作；画布最多 200 个积木；配置请求最多 128 KiB。正则为 Go RE2，表达式最多 256 字节。不存在循环、变量、任意脚本、任意请求正文或任意认证头读取能力。

## 内部协议 v1

本节供后续维护和扩展使用；管理员通过积木界面即可完成配置。

配置保存在现有 `options` 表的 `CustomRegistrationRules` 项中，无新增表或迁移。服务端保存完整校验后的规则树和每条顶层规则的画布坐标，不保存或运行 Blockly 生成的 JavaScript。

```json
{
  "policy": {
    "version": 1,
    "enabled": false,
    "mode": "monitor",
    "rules": [
      {
        "id": "reused-device",
        "name": "重复设备邀请检查",
        "enabled": true,
        "scope": "register",
        "when": {
          "kind": "all",
          "children": [
            {"kind": "compare", "field": "device_seen", "op": "eq", "value": true},
            {"kind": "compare", "field": "subnet_registrations_1h", "op": "gte", "value": 5}
          ]
        },
        "actions": [{"kind": "deny_invitation"}]
      }
    ]
  },
  "layout": {"reused-device": {"x": 30, "y": 30}}
}
```

字段注册表：

| 字段 | 类型 | 来源与含义 |
|---|---|---|
| `ip` | IP 文本 | 服务端通过可信代理配置解析并规范化的客户端 IP |
| `ip_prefix` | 文本 | IPv4 /24 或 IPv6 /64 网段 |
| `user_agent` | 文本 | 受长度限制的客户端 UA，可伪造 |
| `email_domain` | 文本 | 规范化邮箱域名 |
| `fingerprint` | 文本 | 格式有效的客户端设备摘要，可伪造 |
| `fingerprint_present` | 布尔 | 是否存在格式有效的摘要 |
| `device_seen` | 布尔 | 是否存在使用该摘要的账号，包含已软删除账号 |
| `mailbox_registered` | 布尔 | 邮箱身份归一后是否已有账号 |
| `honeypot_filled` | 布尔 | 表单蜜罐是否填写，不读取或传递其他正文内容 |
| `subnet_registrations_1h` | 非负整数 | 服务端记录的同网段近一小时成功注册量 |
| `verification_age_seconds` | 非负整数 | 从服务端成功发送验证码到当前注册请求的秒数 |
| `builtin_score` | 非负整数 | 加入自定义规则前的内置风险分 |

文本字段支持 `eq`、`neq`、`contains`、`prefix`、`suffix`、`regex`；设备摘要和规范化网段只支持 `eq`；IP 支持 `eq`、`in_cidr`。数字支持 `eq`、`neq`、`gt`、`gte`、`lt`、`lte`；布尔支持 `eq`。

字符串比较区分大小写；需要忽略大小写时可使用 `(?i)` 正则。禁止字段、未知属性、类型不匹配、不支持的运算符和协议版本均被拒绝。

端点：

- `GET /api/option/custom_rules`：读取规则、画布坐标、当前修订标识和字段列表。
- `PUT /api/option/custom_rules`：提交 `{document, revision}`。使用数据库事务、行锁和当前值比较，旧修订返回 HTTP 409；重复保存相同内容是幂等的。
- `POST /api/option/custom_rules/preview`：提交 `{document, scope, facts, event_id?}`。返回规则和条件逐项命中结果、数据可用性及预计动作。历史事件 ID 存在时，以历史元数据替代模拟字段。

一般设置 API 禁止直接修改该配置项，以防绕过校验和版本冲突检查。配置保存后本实例更新不可变执行快照，其他实例通过现有设置同步任务和定时同步加载。已存配置损坏时请求会拒绝，root 仍可读取修订并保存有效配置修复。

运行命中记录位于注册审计中：`action=custom_rule`，`outcome=monitor/enforce`，`reason=规则ID@修订前12位`。配置变更另记录 root 操作者、修订、模式和规则数量。审计不保存密码、验证码、Cookie、Authorization 或 Turnstile 令牌。

新增积木时应同时更新 `setting/registrationrule` 字段/动作校验、`service/custom_rules.go` 事实适配、前端 `features/custom-rules/blocks.ts` 与类型/说明，并补充转换和执行回归。协议语义发生变化时递增版本，不能改变已有规则的含义。

## 本次验证记录

执行通过：

```bash
go test ./controller ./model ./service ./middleware ./router ./setting/registrationrule
go build ./...
cd web
bun run typecheck
bunx oxlint -c .oxlintrc.json src/features/custom-rules src/features/system-settings/security/abuse-labels.ts src/features/system-settings/security/section-registry.tsx src/features/system-settings/security/invite-rewards-management.tsx src/i18n/static-keys.ts
bun run test src/features/custom-rules/__tests__/ src/features/system-settings/security/__tests__/ src/features/auth/sign-up/__tests__/registration-protection.test.tsx
bun run build
bun run i18n:sync
```

前端相关测试 28 个通过；类型检查通过，涉及文件 lint 无错误。Blockly 13.5.0 按编辑器需要懒加载，所需媒体资源随站点本地提供。复用现有 `SettingsSection`、`ConfirmDialog`、错误/加载状态、离开页面保护和 UI 控件；仓库原有 JSON 编辑器无法提供积木的类型插槽、吸附、嵌套、缩放和撤销能力，因此引入 Blockly 负责该能力。

三数据库均使用本机隔离测试实例，未访问业务数据。新增规则配置复用 `options` 表，未修改模型 schema 或独立日志库迁移。

| 数据库 | 实测版本 | 结果 |
|---|---|---|
| SQLite | 3.50.4 | 首次保存、内容幂等、旧修订冲突、两次重新加载、配置读取与执行通过 |
| MySQL Community Server | 8.4.9 | 同上 |
| PostgreSQL | 17.12（Debian 17.12-0+deb13u1） | 同上 |

运行命令：

```bash
TEST_MYSQL_DSN='root@tcp(127.0.0.1:13316)/invite_rewards_test?charset=utf8mb4&parseTime=True&loc=Local' \
TEST_POSTGRES_DSN='postgres://xbdj@127.0.0.1:15436/invite_rewards_test?sslmode=disable&client_encoding=UTF8' \
go test ./controller -run '^TestCustomRulesDatabaseMatrix$' -count=1 -v
```

后端用例还覆盖未知字段/属性、类型错误、非法正则、OAuth 动作限制、缺失信息与 NOT、观察与正式模式、风险加分、验证码入口取消资格的继承、现有蜜罐不可绕过、预览无副作用、配置损坏后拒绝并可修复、128 KiB 请求限制，以及 root/个人访问令牌权限。通用设置 API 既不能写入，也不返回专用规则配置，避免绕过会话权限。

使用隔离 SQLite 数据库和 Chromium 实测了 root 登录、模板生成、鼠标拖动、键盘聚焦积木、保存、刷新恢复、服务端预览，以及 390px 移动端横向溢出检查。页面未出现脚本错误。截图为 `/tmp/new-api-custom-rules-browser/editor.png`、`/tmp/new-api-custom-rules-browser/mobile.png`。隔离预览服务与测试数据库验证后已关闭。

安全参考为 OWASP ASVS 5.0.0 的 `6.3.1`、`6.3.4`、`16.2.5`、`16.3.3`，以及 Authentication / Session Management Cheat Sheet：服务端验证及执行，不允许自定义放行绕过内置控制，审计不含认证凭据，相关后台接口仅 root 登录会话可用。本次不涉及登录凭据或会话协议本身的改动，不宣称完整 ASVS 合规认证。

本地 3002 服务已备份并重新编译重启，页面资源已更新。原有账号余额、16 条模拟奖励和 6 条黑名单记录保留；自定义规则默认关闭，尚未向业务库写入任何启用的规则。重启结果与备份位置记录在 `/tmp/new-api-custom-rules-restart-result.json`。

验证日志：`/tmp/new-api-custom-rules-backend-json.log`、`/tmp/new-api-custom-rules-backend-result.json`、`/tmp/new-api-custom-rules-matrix.log`、`/tmp/new-api-custom-rules-web-tests.log`、`/tmp/new-api-custom-rules-types.log`、`/tmp/new-api-custom-rules-lint.log`、`/tmp/new-api-custom-rules-web-build.log`、`/tmp/new-api-custom-rules-browser/check.log`。

