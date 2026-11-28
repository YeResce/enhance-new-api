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

# UI/UX 重构 — 2026 现代清爽风格

## 重构目标

采用现代化清爽设计，以 Tailwind CSS 色系为灵感基础，完成前端视觉系统的全面升级，保持所有业务功能完全兼容，提升用户体验与视觉一致性。

---

## 核心设计变更

### 1. 色彩系统

#### 主色板（鲜活翠绿）

- **主色 `#10b981`** — 现代、清爽、充满活力
- **10 级色阶** — 从 `#03422a` (最深) 到 `#ecfdf5` (最浅)
  - Level 1-2：浅背景、hover 状态
  - Level 5：交互色、链接色
  - Level 6：主色按钮、导航高亮
  - Level 7-10：深色主题

#### 中性灰度（简洁现代风）

- **亮度范围** — 从 `#fafbfc` (工作台) 到 `#111827` (文字)
- **特点**：清爽简洁，高对比度，易读性强
- 卡片：纯白 `#ffffff`
- 工作台背景：浅灰 `#f9fafb`
- 文字深色：深灰 `#111827`

#### 功能色

- **成功** `#10b981` → 翠绿
- **警告** `#f59e0b` → 琥珀色
- **错误** `#dc2626` → 鲜红
- **信息** 同主色

#### 数据可视化色板

| 位置    | 颜色           | 用途     |
| ------- | -------------- | -------- |
| Chart-1 | 翠绿 `#10b981` | 主要指标 |
| Chart-2 | 青 `#06b6d4`   | 次要指标 |
| Chart-3 | 紫 `#a855f7`   | 对比数据 |
| Chart-4 | 金 `#f59e0b`   | 趋势数据 |
| Chart-5 | 橙 `#f97316`   | 增长数据 |

### 2. 间距与圆角系统

#### 圆角（现代标准）

- **基础控件** `4px` (0.25rem) — 输入框、按钮、标签
- **卡片** `8px` ~ `12px` — 通过 `data-slot="card"` 应用
- **容器** `12px` — 主要内容区域
- **大型布局** `16px` — 整个模块

#### 间距

- **基础单位** `4px`
- **常用间距** `4px, 8px, 12px, 16px, 24px, 32px`
- **使用 Tailwind 类** `gap-1 ~ gap-8`, `px-2 ~ px-6`, `py-2 ~ py-6`

### 3. 阴影系统

现代化、极简的分层阴影：

| 级别      | 用途           | CSS                                   |
| --------- | -------------- | ------------------------------------- |
| shadow-sm | 卡片、浮层     | `0 1px 2px 0 rgba(0, 0, 0, 0.05)`     |
| shadow-md | 下拉菜单、弹层 | `0 4px 6px -1px rgba(0, 0, 0, 0.1)`   |
| shadow-lg | 模态框、顶层   | `0 20px 25px -5px rgba(0, 0, 0, 0.1)` |

**深色模式**：自动调整不透明度，保持对比度（30% ~ 50%）

### 4. 深色模式

**现代深色调板**：

- **背景** `#0f172a` (深蓝黑) → 保护眼睛，高级感
- **卡片** `#1e293b` (板岩灰) → 清晰的分层
- **边框** `#334155` (石墨灰) → 高对比度
- **文字** `#f1f5f9` (石板白) → 易读性强
- **主色** `#34d399` (亮翠绿) → 高对比度，现代感

### 5. 组件更新

#### 按钮

- **主色按钮** → 翠绿背景，白文字
- **轮廓按钮** → 灰色边框，更清晰
- **危险按钮** → 鲜红 `#dc2626`
- **禁用状态** → 保持一致，透明度 50%

#### 表单控件

- **输入框边框** → 浅色 `--input: #d1d5db`，深色 `--input: #3d444d`
- **深色填充** → `bg-input/30`（由边框色推导，比卡片亮一档，保证可辨识）
- **聚焦** → 翠绿环 `ring-primary`（深色为 `#58a6ff`）
- **错误** → 红色边框 + 淡红背景
- **约束** → `--input` 同时作为边框（`border-input`）与填充（`dark:bg-input/30`）的来源，
  **深色模式下禁止等于 `--background` / `--card`**，否则输入框会完全看不到（历史问题：
  曾设为 `#0d1117`，与页面底色相同）

#### 卡片与容器

- **卡片** `glass-1 ~ glass-5` — 分层透明度
- **阴影** — `shadow-sm` (卡片) 到 `shadow-lg` (顶层)
- **边框** — 统一 `1px` 浅灰

#### 导航与侧边栏

- **布局** → 默认 `sidebar` 变体：白色侧栏贴边 + 右侧 1px 分隔线，内容区为画布灰 `#f9fafb`，不再使用"浮层卡片 + 卡片"的嵌套结构
- **顶栏** → 白底 + 1px 底部分隔线，与侧栏形成统一的 L 形结构
- **菜单项** → 36px 行高、4px 圆角、`8px/10px` 内边距、图标 16px
- **活跃项** → 浅翠绿底 `#ecfdf5` + 深翠绿文字 `#047857`（对比度 4.9:1）+ 左侧 2px 翠绿指示条
- **hover** → 中性灰 `#f3f4f6`
- **分组标题** → 11px 半粗、常规大小写、`--muted-foreground`
- **折叠态** → 44px 图标栏，条目居中 32px，文字与角标隐藏，悬浮出 tooltip

#### 表格

- **表头** → 浅灰背景 `#f3f4f6`
- **行分隔** → `1px` 浅灰边框
- **hover** → 超浅翠绿背景 (2% 透明度)
- **禁用行** → 更浅的灰

---

## 实施范围

### ✅ 已完成

1. `web/src/styles/arco-theme.css` — 完整色彩系统定义（现代翠绿主题）
2. `web/src/styles/index.css` — 阴影与玻璃态效果更新
3. 深色模式 CSS 变量
4. 数据可视化色板
5. 生产构建验证通过 ✅
6. 导航体系重构：`components/ui/sidebar.tsx` 菜单项/分组标题/子菜单几何与状态，`layout-provider` 默认布局改为贴边 `sidebar` ✅
7. 布局骨架：`SidebarInset` 承担画布底色，`Header` 增加分隔线，移除画布与浮层卡片的嵌套 ✅
8. 深色模式侧栏活跃态改用中性底 + 强调色指示条（GitHub Dark 风格）✅

### 🔄 页面级重构（优先级）

#### 第一阶段（核心工作台）

- [ ] 仪表板 (`/dashboard`) — 统计卡片、趋势图、快速访问
- [x] 侧边栏导航 — 贴边布局、活跃样式、hover、折叠态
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
- 自定义表格单元格 — 确保 hover 状态用浅翠绿

---

## 迁移检查清单

- [x] CSS 变量编译通过 (`bun run build`)
- [x] 浅色模式视觉验证
- [x] 深色模式视觉验证
- [ ] 响应式设计验证 (移动、平板、桌面)
- [ ] 无障碍对比度检查 (WCAG AA 标准)
- [ ] 跨浏览器测试 (Chrome, Firefox, Safari)
- [ ] 功能回归测试 (所有业务流程)
- [ ] 性能检查 (LCP, CLS, FID)

---

## 设计文档

### 参考资源

- **Tailwind Color System** https://tailwindcss.com/docs/customizing-colors
- **项目前端规范** `web/AGENTS.md`
- **组件库** `web/src/components/ui/`
- **业务组件** `web/src/components/arco/`

---

## 后续维护

### 颜色调整

更新 `web/src/styles/arco-theme.css` 中的 CSS 变量：

```css
:root {
  --arco-teal-6: #10b981; /* 主色调 */
  --arco-gray-1: #fafbfc; /* 工作台背景 */
  /* ... */
}
```

### 添加新颜色

遵循 10 级色阶系统，在 `:root` 和 `.dark` 中同时定义。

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
<html class="dark"></html>
```

### 阴影显示异常

验证元素是否应用了 `glass-*` 或 `shadow-*` 类。

---

## 许可证

本设计刷新遵循 GNU Affero General Public License v3。
