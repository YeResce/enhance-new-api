# 团队订阅（Team Subscription）设计方案

| 项目 | 内容 |
|---|---|
| 版本 | v2.0 |
| 日期 | 2026-11-28 |
| 状态 | 待评审 |
| 范围 | 团队套餐、席位、邀请、团队额度、团队密钥、用量、平台管理 |
| 参考 | TRAE 企业版（套餐、席位、共享额度池、成员管理、订阅体系） |
| 目标仓库 | new-api |

> 本文是设计与实施说明，不包含代码改动。文中的「默认」表示尚未单独确认、按推荐方案落定的项，可在评审时逐条调整。

---

## 0. 摘要

- 团队是**独立计费主体**：拥有自己的额度账户、密钥、套餐、席位和用量，与个人钱包/个人订阅完全隔离。
- 平台管理员定义团队套餐；团队管理员（owner/admin）购买席位、邀请成员、管理权限与模型范围；成员接受邀请后占用席位并获得额度。
- 套餐支持两种额度模式：
  - **独立模式**：每个席位有独立基础额度，成员只能花自己席位的额度；管理员可在席位之间调整额度，总额不变。
  - **共享池模式**：所有席位基础额度并入团队池，成员共享；成员有个人上限，加量包统一进池。
- 基础额度按月重置；加量包永久有效；扣费先基础后加量。
- 团队密钥由管理员创建并指定归属成员；个人 key 不享受团队权益，团队 key 不扣个人余额。
- 邀请支持用户名/邮箱定向邀请和链接邀请；链接邀请需要管理员审批。
- 席位释放采用「本周期标准 Token 阈值 + 池余额」规则，防止重消耗用户被立即替换后继续占用剩余额度。

---

## 1. 背景与目标

### 1.1 目标

1. 支持团队创建、席位购买、成员邀请与权限管理。
2. 支持团队套餐自定义（价格、每席额度、分组倍率、模型权益、是否池化）。
3. 团队额度与个人额度完全隔离，团队 key 只能使用团队额度与团队权益。
4. 提供团队用量、成员用量、请求明细三层看板。
5. 平台管理员可管理套餐、加量包、团队与额度补偿。
6. 与现有个人订阅、钱包、支付、令牌鉴权、计费链路兼容。

### 1.2 非目标（首期）

- 按量后付费（欠费）——首期只有基础额度 + 加量包。
- 自动续费——首期手动续费。
- 批量导入成员（CSV/XLSX）——二期。
- 部门、SSO、账号类型（全端/Work）——不做。
- 异步任务（视频/音乐/MJ/任务插件）的团队计费——二期；首期团队 key 对这些端点返回明确错误。
- owner 转让——二期。

---

## 2. 参考与取舍（TRAE 企业版）

TRAE 企业版的关键做法与本方案的映射：

| TRAE 做法 | 本方案 |
|---|---|
| 团队版无池、旗舰版池化 | 套餐级开关 `shared_pool_enabled`，不绑定套餐等级 |
| 席位包月；增购席位到期时间与首单一致 | 增购席位到期对齐当前周期；价格与首期额度按剩余时间比例 |
| 基础会话额度 + 超额（加量包/按量） | 只做基础额度 + 加量包；不做按量后付费 |
| 成员状态：未邀请/邀请中/已发送/失败/待激活/使用中 | 采用同一套状态，并增加 `pending_approval`（链接申请） |
| 邮件邀请、链接邀请（需审批）、批量导入 | 首期做用户名/邮箱邀请 + 链接申请审批；批量导入二期 |
| 角色：超级管理员/管理员/成员 | owner/admin/member，能力位细分 |
| 移除成员：独立额度按 1M Token，池化按池余额 | 合并为：超过阈值或池基础额度耗尽 → 锁到下一周期 |
| 到期后成员与数据保留 | 14 天宽限 + 冻结；成员保留、可退出；加量包保留 |
| 企业用量、成员用量、会话明细 | 总览/按成员/按请求三层 |
| 自动续费、按量计费、部门、SSO | 首期不做 |

参考链接见文末。

---

## 3. 角色与权限

### 3.1 角色

| 角色 | 说明 |
|---|---|
| owner | 团队创建者、超级管理员；可转让、解散、管理所有能力 |
| admin | 团队管理员；由 owner 授予能力，不能管理 owner |
| member | 普通成员；只能查看/使用自己的席位、密钥和用量 |

### 3.2 能力位

`team_members.capabilities` 为 JSON 数组，取值：

| 能力 | 说明 |
|---|---|
| `manage_members` | 邀请、审批、移除成员、分配席位 |
| `manage_billing` | 购买席位、续费、加量包、调整分配/上限 |
| `manage_keys` | 创建/撤销团队密钥、查看全部密钥列表 |
| `view_usage` | 查看全员用量 |
| `manage_models` | 设置成员模型范围 |

规则：

- owner 默认拥有全部能力。
- admin 的能力由 owner 配置；不能授予超过自身的能力。
- member 默认无管理能力，只能查看/停用自己的 key、查看自己的用量。
- 平台管理员不自动获得团队权限；团队接口只认 membership + capability。
- admin 不能管理 owner，不能取消订阅（除非 owner 授予 `manage_billing`）。

### 3.3 平台管理员与团队管理员边界

| 能力 | 平台管理员 | 团队管理员 |
|---|---|---|
| 创建/修改团队套餐 | ✓ | ✗ |
| 查看所有团队 | ✓ | 只看自己的团队 |
| 调整团队额度（补偿） | ✓（审计） | 只能分配/购买 |
| 查看成员个人信息 | 仅显示名/用户名 | 仅团队内 DTO |
| 修改成员密码/个人设置 | 通过平台用户管理 | ✗ |

---

## 4. 生命周期与状态机

### 4.1 团队状态

```text
active ──(订阅到期未续费)──> grace（14 天）──> frozen
   ↑                              │                │
   └──────(宽限期内续费)──────────┘                │
                                                   │
   owner 续费（新订阅 + 新席位）───────────────────┘
   owner 解散 ──> dissolved
```

- `active`：正常使用；刚创建、未购买套餐时也可以是 active（无席位）。
- `grace`：订阅已到期、14 天宽限；团队 key 停用，席位保留，可续费。
- `frozen`：宽限期结束仍未续费；席位释放，成员保留但无席位，可主动退出；owner 可续费或解散。
- `dissolved`：已解散；成员关系删除、key 停用、剩余加量包作废。

### 4.2 成员状态

| 状态 | 含义 | 占席位 | 可调用 |
|---|---|---|---|
| `not_invited` | 仅录入信息，未发邀请（批量导入二期） | 否 | 否 |
| `invite_sending` | 邀请异步发送中 | 是（已预留） | 否 |
| `invite_sent` | 邀请已发送，待接受 | 是 | 否 |
| `invite_failed` | 邮件/接口失败 | 是 | 否 |
| `pending_approval` | 链接申请待审批 | 否 | 否 |
| `pending_activation` | 已接受/已审批，但暂无可用席位 | 否 | 否 |
| `active` | 席位使用中 | 是 | 是 |
| `suspended` | 订阅到期/冻结，席位失效 | 否 | 否 |
| `removed` | 已移除（硬删除，历史进审计） | 否 | 否 |

人数口径：

- 已加入 = `pending_activation + active + suspended`
- 邀请中 = `invite_sending + invite_sent + invite_failed`
- 待审批 = `pending_approval`

### 4.3 邀请与审批

#### 方式一：用户名/邮箱定向邀请

- 需要 `manage_members`，团队订阅 `active`。
- 必须存在 `available` 席位；邀请时将该席位置为 `invited`。
- 用户名精确匹配；失败返回通用提示，避免账号枚举。
- 被邀请人接受后直接 `active`，发放首期额度。

#### 方式二：链接邀请

- 生成团队邀请链接，有效期 7 天，可撤销。
- **不预留席位**；被邀请人通过链接提交加入申请，状态 `pending_approval`。
- 管理员在申请列表审批：
  - 有可用席位：分配并激活，状态 `active`。
  - 无可用席位：状态 `pending_activation`；购买席位后可「立即激活」。

#### 通用规则

- 同一席位同一时间只能有一个 pending 邀请。
- 邀请/申请过期、撤销、拒绝后，席位回到 `available`，申请关闭。
- 接受/审批校验：用户未加入任何团队、团队订阅 active、席位可用、邀请未过期、绑定用户匹配。
- 通知：站内 + 邮件；链接邀请由管理员复制链接自行分发。
- 7 天有效、单次使用、仅存 token 哈希。

### 4.4 席位状态

```text
available（已付款、未激活）
   │ 管理员邀请
   ▼
invited（被邀请占用）
   │ 接受                    └── 拒绝/撤销/过期 ──> available
   ▼
active ── 成员被移除/退出，本周期标准 Token ≤ 阈值 ──> available（余额留席）
   │
   └── 成员被移除/退出，> 阈值，或池基础额度耗尽 ──> locked（冻结到周期末）──> expired
```

- 席位从**购买时**开始计时，`end = 当前 cycle_end`。
- 未激活不发额度；接受/审批通过时按 `剩余秒数 / 席位周期秒数 × Q` 发放首期。
- 月度重置：`active` 席位恢复全额 `Q` 与默认分配；`locked` 到期消失；`available` 不重置。
- 续费只延长 `active` 席位；`available` 与 `locked` 不续费。

### 4.5 订阅、续费、宽限

- 月付（1 个月），团队统一周期。
- 首次购买：`start = now`，`end = now + 1 月`。
- 提前续费：`end += 1 月`，当前周期不变；最多提前 1 个周期。
- 到期后 14 天内续费：`start = now`，`end = now + 1 月`，立即开始新周期。
- 到期未续费：`grace` 14 天 → `expired`；团队 `frozen`。
- 到期影响：团队 key 立即停用；成员与数据保留；`active` 席位释放；`locked` 到期；`available` 退款；加量包保留。
- 冻结期成员可主动退出；owner 续费后，可把新席位直接分配给现有成员（无需重新邀请），其余成员保持 `pending_activation`。

### 4.6 席位释放规则

成员被移除或主动退出时：

1. 读取该成员**本周期**的“标准 Token”消耗。
2. `阈值 = 0`：不锁席，直接释放。
3. `标准 Token > 阈值`：席位 `locked` 到本周期末；期间不能邀请他人。
4. `标准 Token ≤ 阈值`：
   - 独立模式：立即 `available`，剩余基础/加量额度留在席位，新成员可用。
   - 共享池模式：若池内基础额度仍有剩余，立即 `available`；**若池基础额度已耗尽，锁到下一周期**（新成员无额度可用）。
5. 成员关系删除，该成员所有团队 key 停用。
6. 锁定席位在周期末清零并 `expired`；下周期可重新购买席位并邀请。

标准 Token 换算：

```text
标准 Token = floor(消耗额度 / QuotaPerUnit × 每美元标准 Token 数)
默认：1 USD = 1,000,000 标准 Token
默认阈值：1,000,000 标准 Token（套餐可配）
```

> 图片/视频/任务按额度折算，避免用便宜模型刷 token 绕过阈值。

### 4.7 退款

- **未激活席位**：按该席位最近一个周期实付金额，退回原付款人钱包。
  - 触发时点：续费时（未激活席位不续费，立即结算）或 14 天宽限期结束时（未续费）。
  - 退款后席位 `refunded`，邀请撤销。
- **已激活席位**：不退款；剩余基础额度随月度重置清零。
- **加量包**：不退款；团队解散时作废（需二次确认）。
- **锁定席位**：不退款（已使用）；周期末消失。
- 平台管理员可对团队额度做补偿调整，不涉及现金退款。

### 4.8 解散与转让

- 解散条件：无有效订阅（active/grace）、无锁定席位、无未完成订单。
- 执行：撤销邀请、停用团队 key、删除成员关系、释放席位、清零团队额度、标记 `dissolved`。
- 剩余加量包作废，需 owner 二次确认。
- 历史用量与审计保留。
- owner 转让：二期；MVP owner 只能解散后重建。

### 4.9 团队密钥

- 仅 owner 或 `manage_keys` 创建；创建时选择**归属成员**。
- `tokens.team_id` = 团队；`tokens.user_id` = 归属成员；`tokens.team_created_by` = 操作者。
- 归属成员可查看/复制自己的明文 key、停用自己的 key；管理员只看掩码，可撤销，不能查看明文。
- key 的分组必须在套餐已配置分组的列表中；模型限制与套餐白名单、成员模型范围取交集。
- 团队 key 默认不设每 key 额度（由基础/加量/成员上限控制）。
- 每成员 key 上限默认 20，套餐可调。
- 成员被移除、订阅失效、团队解散时，其团队 key 立即停用。

### 4.10 用量与隐私

三个视图：

1. **总览**：当前周期总金额、基础额度消耗、超额（加量包）消耗、剩余基础、加量余额、席位状态、请求数、Token 数。
2. **按成员**：总用量、基础分配、基础上限、基础已用、超额已用、标准 Token、请求数；管理员可修改分配/上限、移除成员。
3. **按请求**：时间、成员、模型、分组、prompt/completion/total token、金额、基础/超额拆分、key 名称、状态；不含请求内容。

可见性：

- owner/有 `view_usage` 的管理员：全员汇总与明细。
- 普通成员：只看自己。
- 平台管理员：团队与成员显示名；操作必须审计。
- 团队 DTO 禁止出现：邮箱、个人余额、个人分组、个人订阅、个人 key、个人日志、注册信息。

---

## 5. 额度与计费模型

### 5.1 三个桶

| 桶 | 来源 | 有效期 | 归属 |
|---|---|---|---|
| 基础额度 | 席位月费附带的 `Q` | 本周期，月末清零 | 独立模式：席位；池模式：团队池 |
| 加量包额度 | 购买加量包 | 永久 | 独立模式：指定席位；池模式：团队池 |
| 平台调整额度 | 平台补偿 | 永久 | 团队池 |

### 5.2 独立模式

- 基础总额 = 所有非锁定席位的 `cycle_granted` 之和；**无团队预留**。
- 管理员可在**已激活且未锁定**席位之间调整 `allocated_quota`，总额不变；不能低于该席位 `cycle_used`。
- 成员基础可用：

```text
可用 = min(席位.allocated_quota - 席位.cycle_used,
          成员.base_limit - 成员.cycle_base_used)   // base_limit=0 表示不限制
```

- 加量包可指定到某个 `active` 席位；成员先扣基础，再扣该席位加量包。
- 成员移除：剩余基础/加量留席，新成员继续用；下周期重置恢复默认。
- 未激活/锁定席位不参与调整。

### 5.3 共享池模式

- 基础总额 = 活跃席位数 × `Q`（中途激活按比例），统一入池。
- 成员无个人分配，只有“个人上限”。
- 所有成员上限之和可以超过池总额；单个成员上限不能超过池总额。
- 成员先用池基础，再用池加量包；加量包一律进池，不能指定席位。
- 管理员不能配置“企业整体基础额度上限”（池就是总额）。
- 成员移除：额度已入池，不退还；只处理席位容量。

### 5.4 分配与上限

| 操作 | 独立模式 | 共享池模式 |
|---|---|---|
| 设置成员基础上限 | ✓（小于等于席位分配） | ✓（小于等于池总额） |
| 席位间调整分配 | ✓（总额不变） | ✗ |
| 从加量包给成员加额度 | ✓（指定席位，算超额） | ✓（进池，不算个人） |
| 给成员凭空加基础额度 | ✗ | ✗ |
| 下周期是否恢复默认 | 是 | 是（上限也恢复默认） |

- 上限只约束基础额度；加量包超额不受上限约束。
- 分配不能低于已用；上限不能低于已用。

### 5.5 扣费、结算、退款

1. 预扣：计算基础可用 + 加量可用；总额不足则整单拒绝。
2. 拆分：基础先扣，剩余扣加量；记录 `base_quota`、`addon_quota`。
3. 结算：按实际额度调整两个桶；记录最终额度。
4. 退款：按 `request_id` 幂等，按原拆分反向退回。
5. 结算差额超出可用：沿用现有订阅策略，记录错误并写日志；二期可加欠账。
6. 团队额度不允许为负；团队 key 不回退个人钱包/个人订阅。

### 5.6 公式

```text
周期总秒数 T = cycle_end - cycle_start
剩余秒数   R = cycle_end - now

周期中途购席单价 = round2(price_per_seat × R / T)
接受时首期额度   = round(Q × (seat.end - now) / (seat.end - seat.start))，最小 1
月度重置         = cycle_granted 恢复 Q，cycle_used=0，allocated=Q，成员统计清零
标准 Token       = floor(消耗额度 / QuotaPerUnit × StandardTokensPerUSD)
```

### 5.7 示例

套餐 50/席/月，`Q = 50`，周期 30 天：

| 时间 | 事件 | 结果 |
|---|---|---|
| 第 1 天 | 买 3 席 | 付 150；owner 席激活得 50；2 席 available |
| 第 11 天 | A 接受邀请 | 剩 20 天，得 `50 × 20 / 30 = 33` |
| 第 20 天 | 移除 A（已用 20，未超阈值） | 席位 available，剩 13 给新成员 |
| 第 20 天 | 移除 A（已用 20，超阈值） | 席位 locked，13 冻结到第 30 天清零 |
| 第 30 天 | 续费 | 只续 owner 席（A 席空置），付 50；空席不续费并按实付退款 |
| 第 30 天 | 若 A 仍在席 | 续 2 席，付 100；两人各得 50 |

---

## 6. 套餐与定价

### 6.1 套餐字段（`team_plans`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | int | 主键 |
| `title` | varchar(128) | 套餐名 |
| `subtitle` | varchar(255) | 副标题 |
| `price_per_seat` | decimal(10,6) | USD/席/月 |
| `quota_per_seat` | bigint | 每席每月基础额度（quota 单位） |
| `duration_months` | int | 固定 1（首期） |
| `min_seats` | int | 默认 1 |
| `max_seats` | int | 0 = 不限 |
| `shared_pool_enabled` | bool | 是否允许共享池 |
| `group_ratios` | text(JSON) | 渠道分组 → 绝对倍率；未配置组不可用 |
| `model_ratios` | text(JSON) | 模型 → 绝对倍率，优先于分组倍率 |
| `allowed_models` | text(JSON) | 模型白名单，空=全部；支持尾部 `*` |
| `release_threshold` | bigint | 标准 Token 阈值，默认 1,000,000；0=不锁 |
| `max_keys_per_member` | int | 默认 20 |
| `enabled` | bool | 上下架 |
| `sort_order` | int | 排序 |
| `stripe_price_id` | varchar(128) | 二期在线支付预留 |
| `creem_product_id` | varchar(128) | 二期 |
| `waffo_pancake_product_id` | varchar(128) | 二期 |
| `created_at/updated_at` | bigint | 时间 |

### 6.2 倍率规则

- 团队请求最终倍率 = 套餐快照中该渠道分组的**绝对倍率**。
- 模型专属倍率存在时直接替换分组倍率。
- 不使用基础分组倍率，不使用用户分组特殊倍率。
- 团队套餐不改 `users.group`；个人 key 不享受团队倍率。
- 团队 key 的 `token.Group` 必须在套餐分组内；创建与请求时都校验。
- 未配置的分组：创建 key 拒绝；请求时拒绝（403）。

### 6.3 模型权益

- `allowed_models`：空表示全部；支持精确名与尾部 `*` 前缀匹配。
- 生效范围 = 套餐白名单 ∩ 成员模型范围 ∩ token 模型限制。
- 不在范围内的模型返回 403 与可翻译错误。
- `/v1/models` 对团队 key 过滤为白名单（二期）。

### 6.4 权益快照

- 购买/续费时把套餐全部权益写入 `team_subscriptions.benefits_snapshot`。
- 当前周期用快照；平台改价、改倍率、改额度只影响下一次续费。
- 套餐下架不影响已购团队到期前使用；新购买被拒绝。

### 6.5 加量包（`team_quota_packs`）

| 字段 | 说明 |
|---|---|
| `name` | 名称 |
| `description` | 说明 |
| `price` | 价格（USD） |
| `quota` | 额度（quota 单位） |
| `enabled` | 启停 |
| `sort_order` | 排序 |

- 平台统一维护，所有团队可买，不按套餐限制。
- 首期仅余额支付。
- 共享池模式只能进池；独立模式只能指定 `active` 席位。
- 永久有效、不退款；团队解散时作废。

---

## 7. 数据模型

### 7.1 新增表

#### `teams`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `name` | 2–40 字符，不全局唯一 |
| `owner_id` | 唯一索引 |
| `status` | active/grace/frozen/dissolved |
| `created_at/updated_at` | 时间 |

#### `team_members`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `user_id` | 唯一索引（一个账号只能加入一个团队） |
| `role` | owner/admin/member |
| `status` | pending_activation/active/suspended |
| `capabilities` | JSON 数组 |
| `model_limits` | 文本，逗号分隔，空=继承套餐 |
| `base_limit` | bigint，0=不限制 |
| `cycle_base_used` | bigint |
| `cycle_addon_used` | bigint |
| `cycle_standard_tokens` | bigint |
| `cycle_requests` | int |
| `cycle_start` | bigint |
| `joined_at/activated_at` | 时间 |
| `created_at/updated_at` | 时间 |

#### `team_invitations`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `mode` | username/email/link |
| `inviter_id` | 操作者 |
| `invitee_user_id` | 定向邀请时绑定；链接为 0 |
| `invitee_hint` | 用户名/邮箱掩码，仅展示 |
| `token_hash` | 唯一索引，仅存哈希 |
| `seat_id` | 定向邀请预留席位；链接为 0 |
| `role/capabilities/model_limits` | 接受后应用 |
| `status` | pending/applied/approved/declined/revoked/expired |
| `expires_at` | 时间 |
| `created_at/responded_at` | 时间 |

#### `team_plans` / `team_quota_packs`

见 §6.1、§6.5。

#### `team_subscriptions`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `plan_id` | 索引 |
| `status` | active/grace/expired/cancelled |
| `seat_count` | 当前订阅的活跃席位数 |
| `start_time/end_time` | 订阅起止 |
| `cycle_start/cycle_end` | 当前计费周期 |
| `benefits_snapshot` | JSON 文本 |
| `last_reset_cycle_end` | 幂等标记 |
| `created_at/updated_at` | 时间 |

#### `team_seats`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `subscription_id` | 索引 |
| `member_id` | 可空，唯一索引（一人一席） |
| `invitation_id` | 可空 |
| `seat_index` | 1..n |
| `status` | available/invited/active/locked/expired/refunded |
| `cycle_granted` | bigint，本周期发放 |
| `cycle_used` | bigint |
| `allocated_quota` | bigint，管理员分配 |
| `addon_balance` | bigint，独立模式席位加量 |
| `start_time/end_time` | 席位起止 |
| `locked_reason` | threshold/pool_exhausted |
| `created_at/updated_at` | 时间 |

#### `team_quota_accounts`

| 字段 | 说明 |
|---|---|
| `team_id` | 唯一索引 |
| `pool_cycle_granted` | bigint |
| `pool_cycle_used` | bigint |
| `pool_addon_balance` | bigint |
| `updated_at` | 时间 |

#### `team_quota_ledger`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `delta` | bigint，带符号 |
| `balance_after` | bigint |
| `kind` | grant/consume/refund/reset/adjust/refund_seat |
| `seat_id/member_id` | 可空 |
| `request_id` | 可空，索引 |
| `operator_id` | 可空 |
| `note` | varchar(255) |
| `created_at` | bigint |

#### `team_usage_records`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `request_id` | 唯一索引 |
| `team_id` | 索引 |
| `member_id` | 索引 |
| `seat_id` | 索引 |
| `token_id` | 索引 |
| `model/group` | 文本 |
| `prompt_tokens/completion_tokens/total_tokens` | int |
| `quota` | int |
| `base_quota/addon_quota` | int |
| `status` | consumed/refunded/failed |
| `created_at/settled_at` | bigint |

#### `team_orders`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `kind` | seat/addon/refund |
| `team_id` | 索引 |
| `plan_id/pack_id` | 可空 |
| `seats` | int |
| `money` | float64 |
| `trade_no` | 唯一索引 |
| `status` | pending/success/expired/refunded |
| `payer_id` | 付款人 |
| `payment_method/provider` | 文本 |
| `create_time/complete_time` | bigint |
| `provider_payload` | text |

#### `team_audit_logs`

| 字段 | 说明 |
|---|---|
| `id` | 主键 |
| `team_id` | 索引 |
| `actor_id` | 操作者 |
| `action` | 文本 |
| `target_type/target_id` | 文本/int |
| `detail` | JSON 文本 |
| `created_at` | bigint |

### 7.2 现有表扩展

- `tokens.team_id`：int，index，默认 0。
- `tokens.team_created_by`：int，默认 0，审计用。
- `tasks.private_data`：JSON 增加 `team_id`、`team_member_id`、`team_seat_id`（二期）。

### 7.3 约束与索引

- `teams.owner_id` 唯一。
- `team_members.user_id` 唯一。
- `team_seats.member_id` 唯一（NULL 可重复）。
- `team_quota_accounts.team_id` 唯一。
- `team_usage_records.request_id` 唯一。
- `team_orders.trade_no` 唯一。
- `team_invitations.token_hash` 唯一。
- 每团队同时最多一条 active/grace 订阅：事务内锁团队行后检查，不依赖部分索引。

### 7.4 迁移

- 新表全部加入 `AutoMigrate`。
- `tokens.team_id` 通过 AutoMigrate 添加列与索引。
- 不修改日志库表结构；团队用量使用 `team_usage_records`，避免 ClickHouse 迁移。
- 三库（SQLite/MySQL/PostgreSQL）验证全新库与升级库，迁移跑两遍。

---

## 8. 计费接入

### 8.1 资金来源

新增：

```go
const BillingSourceTeam = "team"

type TeamFunding struct {
    requestId string
    teamId    int
    memberId  int
    seatId    int
    amount    int64
}
```

- `PreConsume`：调用 `model.PreConsumeTeamQuota`，事务内锁团队/席位/成员行，写幂等记录与流水。
- `Settle`：按差额调整基础/加量桶。
- `Refund`：按 requestId 幂等反向退回。
- 处理 `extraReserved`（发送前补扣），否则会漏退。
- `shouldTrust` 对团队恒为 `false`；不读取个人钱包/订阅，不回退。

`NewBillingSession`：`TeamId > 0` 时只走 `TeamFunding`。

### 8.2 团队上下文与鉴权

`TokenAuth` 读到 `token.team_id > 0`：

1. 加载团队运行时（成员、订阅、套餐快照）。
2. 团队状态必须 active，订阅 active。
3. 成员状态必须 active。
4. `token.group` 必须在套餐分组内。
5. 写入 context：team_id、member_id、seat_id、plan snapshot、billing_source=team。
6. `GenRelayInfo` 带入 `RelayInfo`。

模型白名单在 `PrepareRequestBilling` 前校验。

### 8.3 定价

- `HandleGroupRatio`：团队请求用快照中分组绝对倍率，或模型专属倍率。
- `GroupRatioInfo.GroupRatio` 写最终倍率。
- 日志增加 `billing_source=team`、`team_id`、`team_plan_id`、`team_member_id`；不写个人敏感信息。

### 8.4 必须同步修改的旁路

| 位置 | 改动 |
|---|---|
| `service/billing_session.go` `reserveFunding` | 增加 team 分支（补扣） |
| `service/billing_session.go` `Refund` | 团队补退 `extraReserved` |
| `service/quota.go` `postConsumeQuotaWithResult` | 增加 team 分支；违规费/MJ 走这里 |
| `service/quota.go` `PreWssConsumeQuota` | 用 `PriceData` 倍率，不要从 group 名重算 |
| `service/task_billing.go` `taskAdjustFunding` | 增加 team 分支 |
| `service/task_billing.go` `RecalculateTaskQuotaByTokens` | 用冻结的 `BillingContext.GroupRatio` |
| `service/midjourney.go` | 允许 team 或明确拒绝 |
| `controller/relay.go` | 任务私有数据持久化 team 字段 |
| `relay/helper/price.go` `HandleGroupRatio` | 团队倍率 |
| `service/log_info_generate.go` | team 日志字段 |

### 8.5 异步任务范围

首期只覆盖同步路径：文本、图像、音频、Embedding、Realtime。

异步任务（视频、音乐、MJ、任务插件）二期支持；首期团队 key 对这些端点返回明确错误，避免「预扣后跨周期无法结算」。

---

## 9. API 设计

### 9.1 约定

- 统一响应：`{success, message, data}`。
- 错误消息使用 `common.NewMessage` / `common.ApiErrorT`，前端翻译。
- 写操作仅会话；读操作可登记 PAT scope。
- 所有 `/api/team/*` 路由必须登记到 `accessTokenRouteRules`，并加路由覆盖测试。

### 9.2 用户侧

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/team/plans` | 公开 | 套餐列表 |
| GET | `/api/team/self` | 登录 | 我的团队、成员状态、席位、订阅、额度、能力 |
| POST | `/api/team` | 无团队 | `{name}` 创建团队 |
| GET/PATCH | `/api/team` | 成员/管理 | 详情/改名 |
| DELETE | `/api/team` | owner | 解散 |
| GET | `/api/team/members` | 成员 | 成员列表（隐私 DTO） |
| PATCH | `/api/team/members/:id` | `manage_members`/`manage_billing` | 角色/能力/模型范围/基础上限 |
| DELETE | `/api/team/members/:id` | `manage_members` | 移除成员（触发锁席） |
| POST | `/api/team/leave` | 成员 | 退出（owner 禁止） |
| POST | `/api/team/owner/transfer` | owner | 转让（二期） |
| GET/POST | `/api/team/invitations` | `manage_members` | 邀请列表/创建 |
| DELETE | `/api/team/invitations/:id` | `manage_members` | 撤销 |
| POST | `/api/team/invitations/:id/resend` | `manage_members` | 重发 |
| POST | `/api/team/invitations/:id/accept` | 登录 | 接受 |
| POST | `/api/team/invitations/:id/decline` | 登录 | 拒绝 |
| POST | `/api/team/invitations/apply` | 登录 | 链接申请 `{token}` |
| GET | `/api/team/join-requests` | `manage_members` | 待审批申请 |
| POST | `/api/team/join-requests/:id/approve` | `manage_members` | 通过（可选席位） |
| POST | `/api/team/join-requests/:id/reject` | `manage_members` | 拒绝 |
| POST | `/api/team/members/:id/activate` | `manage_members` | 待激活成员分配席位 |
| POST | `/api/team/seats/purchase` | `manage_billing` | `{plan_id, seats}` |
| POST | `/api/team/subscription/renew` | `manage_billing` | 续费 |
| GET | `/api/team/subscription` | 成员 | 订阅详情 |
| GET | `/api/team/seats` | 成员 | 席位列表 |
| POST | `/api/team/seats/:id/assign` | `manage_members` | 分配给待激活成员 |
| POST | `/api/team/seats/:id/allocation` | `manage_billing` | 调整分配 `{quota}` |
| GET/POST | `/api/team/packs` | 成员/`manage_billing` | 加量包列表/购买 |
| GET | `/api/team/usage/summary` | `view_usage`/自己 | 总览 |
| GET | `/api/team/usage/members` | `view_usage` | 按成员 |
| GET | `/api/team/usage/records` | `view_usage`/自己 | 按请求 |
| GET/POST/PUT/DELETE | `/api/team/tokens...` | `manage_keys` | 团队 key |
| POST | `/api/team/tokens/:id/key` | 归属成员 | 查看明文 |

### 9.3 平台管理侧

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST/PUT/PATCH | `/api/team/admin/plans` | 套餐 CRUD/启停 |
| GET/POST/PUT/PATCH | `/api/team/admin/packs` | 加量包 CRUD/启停 |
| GET | `/api/team/admin/teams` | 团队列表/搜索 |
| GET | `/api/team/admin/teams/:id` | 团队详情 |
| POST | `/api/team/admin/teams/:id/quota` | 调整额度（填原因） |
| POST | `/api/team/admin/teams/:id/subscription/invalidate` | 作废订阅 |
| GET | `/api/team/admin/teams/:id/ledger` | 对账流水 |

### 9.4 错误码

| 错误码 | 场景 |
|---|---|
| `TEAM_NOT_FOUND` | 团队不存在 |
| `TEAM_ALREADY_MEMBER` | 已在团队中 |
| `TEAM_SEAT_UNAVAILABLE` | 无可用席位 |
| `TEAM_SUBSCRIPTION_INACTIVE` | 订阅未生效/已到期 |
| `TEAM_QUOTA_INSUFFICIENT` | 团队额度不足 |
| `TEAM_INVITE_INVALID` | 邀请无效 |
| `TEAM_INVITE_EXPIRED` | 邀请过期 |
| `TEAM_GROUP_UNAVAILABLE` | 分组不在套餐内 |
| `TEAM_MODEL_NOT_ALLOWED` | 模型不在套餐/成员范围 |
| `TEAM_SEAT_LOCKED` | 席位锁定中 |
| `TEAM_ALLOCATION_INVALID` | 分配/上限非法 |
| `TEAM_KEY_LIMIT` | 团队 key 数量超限 |

---

## 10. 前端设计

### 10.1 路由与信息架构

| 路由 | 页面 |
|---|---|
| `/team-plans` | 团队套餐广场（公开） |
| `/team` | 工作台总览 |
| `/team/members` | 成员与席位 |
| `/team/join-requests` | 加入申请审批 |
| `/team/keys` | 团队密钥 |
| `/team/usage` | 用量（总览/按成员/按请求） |
| `/team/billing` | 订阅、续费、席位、加量包、流水 |
| `/team/settings` | 名称、能力、解散、转让 |

管理端：在 `/subscriptions` 增加「团队套餐」「加量包」「团队列表」三个标签页。

### 10.2 页面要点

**套餐广场**

- 卡片：套餐名、价格/席、每席额度、分组倍率、模型权益、是否池化、最大席位。
- 席位数选择、总价、立即订阅。
- 未登录跳转登录；已有团队跳团队账单；已是其他团队成员提示不可创建。

**工作台**

- 状态横幅：active/grace/frozen，到期时间，续费 CTA。
- 额度卡：基础已用/总额、加量余额、本周期起止。
- 席位卡：已购/使用/预留/剩余/锁定。
- 快捷操作：邀请、购席、建 key、看用量。

**成员**

- 表格：成员、角色、状态、席位、基础分配/上限、本周期用量、操作。
- 邀请弹窗：用户名/邮箱或链接、角色、能力、模型范围。
- 移除弹窗：展示「本次移除是否会锁席」及原因。

**申请审批**

- 链接申请列表：申请人、时间、状态；通过时选择席位；无席位时提示「转为待激活」。

**席位**

- 列表：席位号、成员、状态、分配、已用、到期、锁定原因。
- 分配编辑：总额约束、不能低于已用。
- 锁定席位：显示解锁时间。

**用量**

- 总览卡片；成员表（修改配额按钮）；请求表（筛选/分页）。
- 请求明细不含请求内容。

**账单**

- 当前订阅、续费、购席、加量包（池/席位）、退款记录、流水。

**密钥**

- 管理员创建并指定成员；成员查看/复制自己的；管理员只看掩码。

### 10.3 组件复用

- `data-table`、`dialog`、`confirm-dialog`、`empty-state`、`loading-state`、`error-state`、`status-badge`、`progress`、`tabs`、`combobox`、`multi-select`、`TitledCard`。
- 金额：`@/lib/currency`；额度：`formatQuota`；`Intl` 经 `toIntlLocale`。
- 购买弹窗新增 `TeamPlanPurchaseDialog`（席位数量、比例价格、团队创建步骤），支付方式复用现有 hooks。
- 记录复用能力缺口：现有个人订阅弹窗缺少席位数量与团队上下文。

### 10.4 i18n 与可访问性

- 七套 locale：en、zh、zh-TW、fr、ru、ja、vi。
- 新增团队套餐、成员状态、邀请、席位、用量、账单、错误、通知文案。
- 后端 relay 错误补 en/zh-CN/zh-TW。
- 弹窗焦点管理、键盘操作、`aria-expanded`/`aria-selected`/`aria-disabled` 与视觉状态一致。

---

## 11. 后台任务、缓存与并发

### 11.1 定时任务

| 任务 | 频率 | 内容 |
|---|---|---|
| 月度重置 | 每个 `cycle_end` | 恢复席位额度/分配、清成员统计、清锁定席位 |
| 到期/宽限 | 每分钟 | `active→grace→frozen`，停 key，释放/退款席位 |
| 邀请过期 | 每分钟 | 过期邀请、席位回 available |
| 退款 | 续费/宽限结束 | 未激活席位退款到付款人 |
| 通知 | 事件/定时 | 邀请、到期 7/3/1 天、宽限结束、锁席、额度不足、购买凭证 |

### 11.2 缓存

- 套餐混合缓存（照个人订阅套餐实现）+ 新同步主题 `team_plans`。
- 团队运行时缓存：成员、订阅、套餐快照，短 TTL。
- 成员移除时同事务停用其团队 key，并失效缓存。
- 订阅到期用缓存中的 `end_time` 与当前时间比较，避免宽限。

### 11.3 并发与幂等

- 创建团队：`owner_id` 唯一索引。
- 接受/审批：`user_id` 唯一索引 + 席位行锁。
- 购买/续费：团队行锁 + 钱包行锁。
- 预扣/退款：`request_id` 唯一。
- 重置：`last_reset_cycle_end` 幂等。
- 退款：每席位每周期唯一退款订单。

---

## 12. 安全、隐私与审计

- 邀请 token：32 字节随机、仅存哈希、单次使用、7 天、限流、常量时间比较。
- 团队 id 从 membership 推导，不接受客户端任意 `team_id`。
- 写操作仅会话；读操作可登记 PAT scope；新路由必须登记。
- 团队 DTO 白名单；平台/团队权限分离；非成员 403/404。
- 团队管理员不能查看成员邮箱、个人余额、个人订阅、个人 key、个人日志。
- 平台管理员查看团队数据与成员显示名；操作必须审计。
- 审计：团队、成员、邀请、审批、席位、订阅、额度调整、key、套餐/加量包管理；不含密钥、支付凭据、密码。
- 平台调整额度必须填原因。

---

## 13. 测试与验收

### 13.1 后端

- 约束：重复建团队、重复入队、一人两席、重复接受、重复退款。
- 额度：独立/池；基础/加量拆分；比例发放；月度重置；分配总额不变；上限；锁席；池耗尽不释放。
- 计费：团队 key 不扣个人；个人 key 不享团队倍率；模型/分组限制；退款幂等。
- 生命周期：邀请/审批/待激活/到期/宽限/冻结/续费/退款/解散。
- 隐私：DTO 不含个人字段。
- 数据库：SQLite/MySQL/PostgreSQL 全新 + 升级库，迁移两遍。
- 异步任务：二期单独测跨周期结算、席位移除、锁席。

### 13.2 前端

- 套餐页、席位数量与比例价格、余额不足、未登录跳转。
- 邀请/审批/接受/拒绝/过期；已有团队提示。
- 权限：成员看不到管理操作；管理员能改分配/上限。
- 隐私：成员列表不出现邮箱/个人余额（显式断言）。
- 用量三视图、分页、空态、错误态。
- 金额/日期在 7 种语言下的格式；a11y 与键盘操作。

### 13.3 端到端

买套餐 → 邀成员 → 接受 → 建 key → 请求 → 用量 → 移除（锁席/释放）→ 重置 → 续费 → 退款。

---

## 14. 实施计划

| 阶段 | 内容 | 人日 |
|---|---|---|
| P0 | 表结构、状态机、API 契约 | 3–4 |
| P1 | 团队/成员/邀请/审批/席位 | 8–10 |
| P2 | 套餐、加量包、订单、购买、续费、退款 | 7–9 |
| P3 | 额度引擎（双模式、三桶、比例、分配、重置、锁席） | 10–13 |
| P4 | 计费接入（TeamFunding、倍率、key 鉴权、旁路） | 9–12 |
| P5 | 用量、审计、平台管理 | 6–8 |
| P6 | 前端套餐页 + 购买 | 5–6 |
| P7 | 前端工作台（成员/审批/席位/key/用量/账单） | 11–13 |
| P8 | 管理端套餐/加量包/团队 | 5–6 |
| P9 | 通知、定时任务、i18n、缓存 | 6–8 |
| P10 | 测试、三库矩阵、端到端 | 8–10 |

合计约 **79–99 人日**；MVP（P0–P5 + P6/P7 核心 + 部分 P10）约 **48–58 人日**。

---

## 15. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 绝对分组倍率低于渠道成本 | 平台资损 | 上线前逐组核对；套餐配置校验；成本对照 |
| 双模式 + 三桶 + 分配 + 锁席账目复杂 | 多扣/少扣/对账困难 | 只追加流水、`balance_after`、对账测试 |
| 结算跨周期/席位移除 | 异步任务结算失败 | 首期只做同步；异步二期单独设计 |
| 成员移除后缓存未失效 | 仍可调用 | 同事务停 key + 短 TTL + 同步主题 |
| 隐私泄露 | 合规事故 | DTO 白名单 + 显式隐私测试 + 权限分离 |
| 退款/比例争议 | 客诉 | 按秒比例、四舍五入、订单与流水可查 |
| 月度重置与续费边界 | 重复重置/漏重置 | 幂等任务 + `last_reset_cycle_end` + 事务 |
| 数据库方言 | 迁移失败 | 三库矩阵、避免部分索引与方言函数 |
| 1M 标准 Token 阈值校准 | 误锁/不锁 | 全局换算可调、套餐阈值可调、上线后按真实数据校准 |

---

## 16. 默认项与待确认

以下为尚未单独确认、按推荐落定的项：

1. 链接邀请必须管理员审批；用户名/邮箱邀请直接接受。
2. 共享池模式「池基础额度耗尽不能释放席位」作为阈值之外的附加条件。
3. 首期不做按量后付费、不做自动续费、不做批量导入。
4. 团队 key 默认不设每 key 额度；每人上限 20，套餐可调。
5. 解散时剩余加量包作废，需二次确认。
6. 平台管理员可调整团队额度，必须填原因并审计。
7. 标准 Token 默认 1 USD = 1,000,000，阈值默认 1,000,000。
8. 团队名称不全局唯一，2–40 字符。
9. 提前续费最多提前 1 个周期。
10. 团队 key 明文只有归属成员可查看/复制。
11. 未激活席位退款给原付款人；续费时或宽限结束时触发。
12. 异步任务二期支持；首期团队 key 对这些端点返回明确错误。

---

## 17. 参考链接

- [TRAE 套餐类型](https://docs.trae.cn/enterprise_billing-overview-for-trae-enterprise)
- [TRAE 席位与成员管理（含席位释放规则）](https://docs.trae.cn/enterprise_only-for-the-buy-one-seat-and-get-three-accounts-campaign)
- [TRAE 共享额度池](https://docs.trae.cn/enterprise_pooled-usage)
- [TRAE 成员管理（角色、状态、邀请、审批）](https://docs.trae.cn/enterprise_manage-members-for-trae-enterprise)
- [TRAE 订阅体系（续费、到期）](https://docs.trae.cn/enterprise_subscription-rules)

---

## 18. 开工前阻塞项

1. `AGENTS.md` 要求的 `.agents/rules/billing.md` 在当前 checkout 不存在；本功能必然触碰计费，编码前必须拿到并完整阅读。
2. 三库验证需要真实 MySQL/PostgreSQL 实例；当前环境此前记录实例不在线，需先准备。
3. 若首期纳入异步任务，需要先定跨周期结算策略；建议按默认第 12 条放二期。
