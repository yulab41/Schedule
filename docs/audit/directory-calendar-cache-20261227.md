# 2026-12-27 排班与通讯录再次打开

目标是让已看过的内容尽早可见，同时保留换班、补录、撤权和退出后的正确行为。首次安装、新账号、首次进入某群或没有可用副本时仍要联网同步。本轮只改变小程序客户端，服务器端仅获准在上传后放行这一个新体验版。

## 发现与验证

| 编号与状态 | 影响和原因 | 处理、风险和置信度 | 证据 |
| --- | --- | --- | --- |
| CACHE-01 P1 已实现待真机复核 | 换回医护群或翻到较早的月份还要等网络。工作台只记住最后一个群的显示设置，普通翻页主要找内存。 | `platform/workbench-read.ts`、`pages/workbench/index.ts` 复用账号和群组下有效显示设置与月快照。服务端继续确认变更，避免把过往日期视为永不变动。高置信。 | 模拟 9 月翻到 4 月，暂挂变更请求时已有 4 月预览。未变时月历请求 0，4 月补录只读 4 月。过期数据先等确认，403 清除，节假日 503 保留只读月历。 |
| CACHE-02 P2 已实现待真机复核 | 再次使用科室和人员筛选仍从零加载，常用和收藏等到筛选后才请求，前台发现更新又请求一次。 | `directory-panel/controller.ts` 和 `facet-cache.ts` 本地保存经校验的筛选项。账号、群组、角色、管理员标志、群版本和目录种类一致才可复用。缓存可能陈旧，因此每次打开均核对可见内容，在线并行加载收藏和常用。高置信。 | 挂起请求时可展开筛选并完成搜索，收藏卡片可先到。前台发布更新每类只重读一次，保留可用条件和输入。容量不足不影响在线查询。 |
| CACHE-03 P1 已实现待真机复核 | 批次相同也可能因权限不同而改变可见范围。并发返回的旧卡片和页面重新核对结果可能覆盖撤权状态。 | `private-storage.ts` 与上述两个控制器在确认撤权、退出、离群、转访客时清理。旧请求失效，层级收窄时清空联系方式并按新范围查询。单类下架仅清该类。高置信。 | 先红后绿覆盖同批权限缩小、收藏先到与迟到、搜索 403 后旧前台核对 200、另一账号同群不被误删、未发布及非当前群转访客。 |

成员排班按群至多 24 个月，预览和离线仍限 24 小时。翻页命中内存不增加核对往返，命中持久副本时利用现有变更记录。仅在线确认的可见月可续期。访客不读取成员缓存。有效期内的预览不是最终确认，用户可见“正在核对最新排班”。排班原有的经授权群联系人快照规则不变。

通讯录仅在组织功能启用、登录且权限上下文明确时持久化解码后的筛选结构。每份上限 163840 个字符，最多 4 份，7 天失效，时间倒置、内容损坏、空间不足时回到网络。偏好中保留原有的收藏和常用编号。通讯录电话号码、整张卡片、搜索词、查询结果和游标均不进入新增存储。筛选项有效不代表可以离线查询或拨号。

## 追溯与证据层级

- 香港时间。干净基线 `c5ddc2eb`，已上传的前一版 `.236@0693be1`。独占 general-4，经 Acquire、ReuseOnly、release Bootstrap，8 项工作区产物复用，未安装依赖。Node v24.14.0、pnpm 11.9.0。原始日志仅存 ignored `runtime/audit/directory-calendar-cache-1227/`。
- 调用点经 `git log -S` 与 `git blame` 核对。排班变更与预读 `7470efb1`，视图与刷新 `9fdf659a`、`ebcea83e`，群选择与清理 `9e3a966c`，首屏及偏好 `c620c968`。通讯录偏好 `1de042b5`，筛选和优先条目 `6b5b30fb`，查询保护 `c2a57441`，前台复核 `7952f1d1`，构建收集 `03ff9635`。
- Node 定向命令 `pnpm --filter @schedule/miniprogram exec vitest run --fileParallelism=false` 后接 `scripts/` 下 `p10-directory-boundary`、`p10-directory-controller`、`workbench-calendar-sync`、`workbench-cache-performance` 和 `workbench-runtime` 的 `.test.mjs` 文件。旧版 139 通过，首批新增 15 项在旧实现失败，后续权限竞态和假日异常另有失败证据。最终同五文件 168 通过，加入 `p10-directory-native` 后共 175 通过。独立只读复核提出的回写、可见性及回退问题均已补验证。未改线上契约或界面布局。
- 静态检查和 Node 构建使用 `pnpm icon:parity`、`pnpm --filter @schedule/miniprogram typecheck`、`pnpm exec eslint <改动文件> --max-warnings=0`、`pnpm miniprogram:build`、`pnpm miniprogram:package-audit`。下表均为 production 配置下的开发验证读数，后者含未提交修改，独立记录，不用构建时长推算启动速度。

| 读取项 | 干净基线 | 修改后工作树 |
| --- | ---: | ---: |
| 构建毫秒，均 274 个文件 | 2542 | 2014 |
| 主包 B | 1138586 | 1140144 |
| 排班分包 B | 427135 | 428511 |
| 组织分包 B | 859428 | 862791 |
| 流程分包 B | 531241 | 532201 |
| 统计分包 B | 970050 | 971346 |
| 总包 B | 3926440 | 3934993 |
| 最大文件 workbench/index.js B | 243403 | 244542 |
| manual/index.js B | 188352 | 189040 |
| guest/guest.js B | 164169 | 164253 |

- `pnpm miniprogram:verify` 与 `pnpm miniprogram:ci:dry-run` 通过。600 单元格手动排班页已有节点下界 1513 的提示，未调整该界面。首次 `pnpm verify` 格式、lint、构建、类型及图标通过，Mini 阶段遇到尚在修复的三个新增红例及导出用例初始化超时。后者单独复跑 5 项通过。最终修改后重新跑受影响检查。
- 最终 `pnpm format:check`、类型、受影响 ESLint、`git diff --check`、文档预算及 `pnpm smoke:check-core` 通过。分项复跑 `pnpm miniprogram:test` 1435 通过、23 跳过，包含导出用例。随后 `pnpm test` 的 Codex 83 通过，Vitest 1479 通过、509 跳过。无 Web 核心改动，未触发浏览器冒烟。上述数字不包括跳过的数据库集成验证。
- 工作台 TypeScript 静态对比以 `c5ddc2eb` 为基线。155 个函数和 Page 方法中 150 个保持原文。改动范围为 `loadWorkbench`、`previewStoredCalendar`、`applyCachedMonthWindow`、`readMonth`、`refreshWorkbenchWindow`，新增 `confirmVisibleMonth`，无移除。图标和导航、手势及动效处理函数不变。
- 微信开发者工具登录已过期。Console、Network、实体手机冷启动耗时与渲染表现当前工具无法测量，暂未验证。小米 14 需核对体验版与构建身份后实测首次同步、再次打开、切群翻月、通讯录筛选和收藏。
