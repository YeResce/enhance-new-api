<!--
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
-->

# UI/UX 重构 — 2026 Arco Design 企业级风格

## 重构目标

以 ByteDance Arco Design 为基准，完成前端视觉系统的全面升级，保持所有业务功能完全兼容，提升专业度与视觉一致性。

---

## 核心设计变更

### 1. 色彩系统

#### 主色板（深青绿）
- **主色 `#0d7e5a`** — 企业级稳重感，取代之前的蓝色
- **10 级色阶** — 从 `#031b16` (最深) 到 `#e8f5f2` (最浅)
  - Level 1-2：浅背景、hover 状态
  - Level 5：交互色、链接色
  - Level 6-7：主色按钮、导航高亮
  - Level 8-10：深色主题

#### 中性灰度（暖白企业风）
- **更新灰度系** — 从 `#fafbfc` (工作台) 到 `#1a2332` (文字)
- **特点**：比原 Arco 更暖，消除冰冷感，增加可用性
- 卡片：纯白 `#ffffff`
- 工作台背景：暖白 `#fafcfd`

#### 功能色
- **成功** `#00c851` → 更清晰的绿
- **警告** `#ff7d02` → 更醒目的橙
- **错误** `#f54640` → 温暖红
- **信息** 同主色

#### 数据可视化色板
| 位置 | 颜色 | 用途 |
|------|------|------|
| Chart-1 | 深青绿 `#0d7e5a` | 主要指标 |
| Chart-2 | 青 `#18d0d8` | 次要指标 |
| Chart-3 | 紫 `#793ee0` | 对比数据 |
| Chart-4 | 金 `#f8c125` | 趋势数据 |
| Chart-5 | 绿 `#00c851` | 增长数据 |

### 2. 间距与圆角系统

#### 圆角（Arco 标准）
- **基础控件** `4px` (0.25rem) — 输入框、按钮、标签
- **卡片** `8px` ~ `12px` — 通过 `data-slot="card"` 应用
- **容器** `12px` — 主要内容区域
- **大型布局** `16px` — 整个模块

#### 间距
- **基础单位** `4px`
- **常用间距** `4px, 8px, 12px, 16px, 24px, 32px`
- **使用 Tailwind 类** `gap-1 ~ gap-8`, `px-2 ~ px-6`, `py-2 ~ py-6`

### 3. 阴影系统

从"无影设计"升级到"精细分层"：

| 级别 | 用途 | CSS |
|------|------|-----|
| shadow-sm | 卡片、浮层 | `0 1px 2px rgba(26,35,50,0.06)` |
| shadow-md | 下拉菜单、弹层 | `0 4px 12px rgba(26,35,50,0.10)` |
| shadow-lg | 模态框、顶层 | `0 12px 32px rgba(26,35,50,0.16)` |

**深色模式**：增加不透明度，保持对比度（40% ~ 60%）

### 4. 深色模式

**新深色调板**：
- **背景** `#0f1319` (几乎黑) → 保护眼睛，减少疲劳
- **卡片** `#1f2630` (深灰) → 清晰的分层
- **边框** `#2a3340` (较浅灰) → 高对比度
- **文字** `#f0f1f3` (冷白) → 易读性
- **主色** `#2ebc77` (亮绿) → 高对比度，企业感

### 5. 组件更新

#### 按钮
- **主色按钮** → 深青绿背景，白文字
- **轮廓按钮** → 灰色边框，更清晰
- **危险按钮** → 温暖红 `#f54640`
- **禁用状态** → 保持一致，透明度 50%

#### 表单控件
- **输入框** → 灰色边框 `#eff0f3`, hover 时浅灰
- **聚焦** → 绿色环 `ring-primary`
- **错误** → 红色边框 + 淡红背景

#### 卡片与容器
- **卡片** `glass-1 ~ glass-5` — 分层透明度
- **阴影** — `shadow-sm` (卡片) 到 `shadow-lg` (顶层)
- **边框** — 统一 `1px` 灰色

#### 导航与侧边栏
- **侧栏背景** 纯白
- **活跃项** → 深青绿背景 + 白文字
- **hover** → 浅青绿背景
- **分隔线** → 浅灰 `#eff0f3`

#### 表格
- **表头** → 浅灰背景 `#f5f6f8`
- **行分隔** → `1px` 浅灰边框
- **hover** → 超浅青绿背景 (5% 透明度)
- **禁用行** → 更浅的灰

---

## 实施范围

### ✅ 已完成
1. `src/styles/arco-theme.css` — 完整色彩系统定义
2. `src/styles/index.css` — 阴影与玻璃态效果更新
3. 深色模式 CSS 变量
4. 数据可视化色板

### 🔄 页面级重构（优先级）

#### 第一阶段（核心工作台）
- [ ] 仪表板 (`/dashboard`) — 统计卡片、趋势图、快速访问
- [ ] 侧边栏导航 — 活跃样式、hover 效果
- [ ] 顶部导航栏 — 搜索框、用户菜单、主题切换
- [ ] 表格列表 — 表头、行状态、操作列

#### 第二阶段（内容页面）
- [ ] API 密钥管理
- [ ] 使用日志
- [ ] 定价与额度
- [ ] 频道配置

#### 第三阶段（系统设置）
- [ ] 账户设置
- [ ] 安全与认证
- [ ] 计费与发票

#### 第四阶段（登录与注册）
- [ ] 登录页 — 卡片、按钮、表单验证
- [ ] 注册流程 — 一致性验证

### 📊 组件复用情况

**无需更改的组件** （继承主题自动生效）：
- `Button` — 使用 `--primary`, `--destructive`, `--warning`
- `Card` — 应用 `--card`, `--border`, `shadow-sm`
- `Input`, `Textarea` — 应用 `--input`, `--border`
- `Badge`, `Tag` — 使用 `--success`, `--warning`, `--info`
- `Dialog`, `Popover` — 继承背景与边框
- `Tabs`, `Select` — 应用活跃色 `--primary`

**需要更新的业务组件**：
- `StatCard` (仪表板统计) — 更新色调映射，使用新色板
- `ArcoCard` — 确保阴影使用 `shadow-sm`
- 自定义表格单元格 — 确保 hover 状态用浅青绿

---

## 迁移检查清单

- [ ] CSS 变量编译通过 (`bun run build`)
- [ ] 浅色模式视觉验证
- [ ] 深色模式视觉验证
- [ ] 响应式设计验证 (移动、平板、桌面)
- [ ] 无障碍对比度检查 (WCAG AA 标准)
- [ ] 跨浏览器测试 (Chrome, Firefox, Safari)
- [ ] 功能回归测试 (所有业务流程)
- [ ] 性能检查 (LCP, CLS, FID)

---

## 设计文档

### Arco Design 参考
- **官方网站** https://arco.design
- **色彩系统** https://arco.design/docs/spec/color
- **排版** https://arco.design/docs/spec/typography
- **间距** https://arco.design/docs/spec/spacing

### 项目文档
- **前端规范** `web/AGENTS.md`
- **组件库** `web/src/components/ui/`
- **业务组件** `web/src/components/arco/`

---

## 后续维护

### 颜色调整
更新 `web/src/styles/arco-theme.css` 中的 CSS 变量：
```css
:root {
  --arco-teal-6: #0d7e5a;  /* 主色调 */
  --arco-gray-1: #fafbfc;  /* 工作台背景 */
  /* ... */
}
```

### 添加新颜色
遵循 Arco 10 级色阶系统，在 `:root` 和 `.dark` 中同时定义。

### 深色模式调整
编辑 `.dark {}` 块中的 CSS 变量，保持亮度对比度 ≥ 4.5:1。

---

## 问题排查

### 颜色不更新
1. 清除浏览器缓存 (Cmd+Shift+Delete)
2. 重启开发服务器 (`bun run dev`)
3. 检查 `data-theme-preset` 属性是否被覆盖

### 深色模式不生效
确保 `<html>` 标签上有 `.dark` 类：
```html
<html class="dark">
```

### 阴影显示异常
验证元素是否应用了 `glass-*` 或 `shadow-*` 类。

---

## 许可证

本设计刷新遵循 GNU Affero General Public License v3。
