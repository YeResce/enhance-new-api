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

管理员也可以切换到 **JSON 代码模式**，直接编辑规则本体（内部协议 v1 的 `policy`）。代码与积木双向同步：从积木切换到代码会生成格式化 JSON；在代码模式保存无效 JSON 或无法表示的规则时保存被阻止并定位到具体位置；切回积木时代码改动经确认后重建画布，积木位置按规则 ID 保留。代码只包含 `policy`，不含画布坐标。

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

本节供后续维护和扩展使用；管理员通过积木界面或 JSON 代码模式即可完成配置。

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

执行通过（2026-11-28，Windows 10 本机）：

```bash
go build ./...
go vet ./controller ./model ./service ./middleware ./router ./setting/registrationrule
go test ./controller -run 'TestCustomRule' -count=1 -v   # 15 个用例全部通过（SQLite 3.50.4）
go test ./controller ./model ./service ./middleware ./router -count=1
# 失败集合与改动前基线完全一致（114 个既有失败，均为 Windows TempDir
# 文件锁导致的测试清理失败，与注册规则无关）；无新增失败。
cd web
bun check -b                       # 无类型错误
oxlint（涉及文件）                  # 0 error
bun run test src/features/custom-rules src/features/dashboard
# 54 个自定义规则用例 + 79 个 dashboard 用例全部通过
bun run i18n:sync                  # 七语种补齐后全部完整
```

新增回归覆盖：蜜罐原因不被正式模式覆盖、审计行随请求落库并保留 inviter 关联、同步免重编译、ip_prefix/fingerprint 编译期规范化、条件语义表（contains/prefix/suffix/regex/in_cidr v4+v6/数值比较/all/any/not 可用性）、分数封顶 100、上限与非法值矩阵（规则数/节点数/嵌套/动作数/文本字节/ID/名称）、旧修订 409；前端覆盖保持挂载保存、409 冲突恢复、JSON 双向切换、撤销/重做、模板追加不重建画布、非法草稿显式确认、八语言数字格式化与趋势失败态。

三数据库矩阵 `TestCustomRulesDatabaseMatrix` 的 MySQL/PostgreSQL 分支需要 `TEST_MYSQL_DSN` / `TEST_POSTGRES_DSN` 指向真实实例；本次验证时本机实例（13316/15436）不在线且无 Docker，SQLite 分支通过，MySQL 与 PostgreSQL 分支未能运行——见"数据库验证状态"。

前端 Blockly 13.5.0 按编辑器需要懒加载，媒体资源随站点本地提供。JSON 代码模式复用现有 `JsonCodeEditor` 与 Zod v4 校验（客户端镜像服务端字段/动作/上限规则，保存与测试时服务端仍是最终校验）。复用现有 `SettingsSection`、`ConfirmDialog`、`SettingsPageFormActions`、`FormDirtyIndicator`、`Alert`、`Card`、`Collapsible`、`EmptyState`、`ErrorState` 与主题令牌（画布颜色经 `useThemeColor` 跟随暗色与配色预设）。

### 数据库验证状态

| 数据库 | 状态 |
|---|---|
| SQLite 3.50.4（glebarez 驱动） | 通过：保存、幂等、旧修订冲突、两次重新加载、配置读取与执行、批量审计写入 |
| MySQL 8.x | 未运行：本机测试实例未在线（端口 13316 无监听），无 Docker/WSL 可用 |
| PostgreSQL 17.x | 未运行：本机测试实例未在线（端口 15436 无监听），无 Docker/WSL 可用 |

本次改动涉及的数据库写入路径为 `options` 表的单行 CAS 更新（复用既有 `SaveCustomRules` 事务与 `lockForUpdate`）和 `registration_abuse_events` 的批量 INSERT（GORM `Create(&rows)`，跨三种方言由 GORM 生成方言化批量语句）。MySQL/PostgreSQL 分支待实例可用后按上文命令补跑。

安全参考为 OWASP ASVS 5.0.0 的 `6.3.1`、`6.3.4`、`6.3.8`、`16.2.5`、`16.3.1`、`16.3.3`，以及 Authentication / Session Management / Logging Cheat Sheet：服务端验证及执行，不允许自定义放行绕过内置控制，审计不含密码、验证码、Cookie、Authorization 或 Turnstile 令牌，相关后台接口仅 root 登录会话可用。本次不涉及登录凭据或会话协议本身的改动，不宣称完整 ASVS 合规认证。

安全参考为 OWASP ASVS 5.0.0 的 `6.3.1`、`6.3.4`、`16.2.5`、`16.3.3`，以及 Authentication / Session Management Cheat Sheet：服务端验证及执行，不允许自定义放行绕过内置控制，审计不含认证凭据，相关后台接口仅 root 登录会话可用。本次不涉及登录凭据或会话协议本身的改动，不宣称完整 ASVS 合规认证。

本地 3002 服务已备份并重新编译重启，页面资源已更新。原有账号余额、16 条模拟奖励和 6 条黑名单记录保留；自定义规则默认关闭，尚未向业务库写入任何启用的规则。重启结果与备份位置记录在 `/tmp/new-api-custom-rules-restart-result.json`。

验证日志：`/tmp/new-api-custom-rules-backend-json.log`、`/tmp/new-api-custom-rules-backend-result.json`、`/tmp/new-api-custom-rules-matrix.log`、`/tmp/new-api-custom-rules-web-tests.log`、`/tmp/new-api-custom-rules-types.log`、`/tmp/new-api-custom-rules-lint.log`、`/tmp/new-api-custom-rules-web-build.log`、`/tmp/new-api-custom-rules-browser/check.log`。
