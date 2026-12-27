# 微信小程序、服务器与数据库审计报告

## 2026-12-27 性能与稳定性复查

[STABLE-01–04](performance-stability-20261227.md) 覆盖线上延迟、服务器资源和作业、通讯录搜索与翻页、未读角标以及通知分页。首屏匿名样本与 Node 复测分别列出，保留设备和长尾归因限制。

## 2026-10-21 网页校对基线一次性重设

用户批准以当前日历实际人员重设一次，再继续识别新变化。仅API/数据库调整，现有小程序不需重传。Docker恢复后迁移31、发布周期14及其它115，合计160通过/跳过0；随后用户明确批准生产操作，备份9aab1016…后从实时55c3a9fd部署8e0cf14c/schema72。253条原排班保留、253条基线与API/实际一致、9条不同于原计划、旧校对基线残留0。含公网入口的完整verifier通过；新58表备份99aeb28c…及文件哈希通过。细节及首次失败边界见[轮次记录](external-duty-rebaseline-20261021.md)。收口文档通过可信哈希复用同步身份，不重复应用部署；唯一下一任务见[STATUS](STATUS.md)，不冒充小米14验收。

## 2026-10-03 授权修复进展

用户授权逐项修复，并确认三种状态文字颜色及作业日志30/90天留存。外部值班接口FULL-09/14排除。访客缓存、生产输出、状态文字、健康、共享读取、事件查询、作业留存、后台事务、流式备份/恢复及压测护栏已在本地实现；51项专项（含真实MySQL）及完整pnpm verify通过（Mini1366、根1388、Codex83），明确保留默认未执行测试。FULL-12本轮未复现，只增加阶段诊断，不能宣称根治。

详见[逐项修复、行为变化与证据](full-fixes-20261003.md)。Docker已建立独立合成环境，本地迁移、密集夹具与恢复已验证。用户随后明确批准服务器上线：先备份ea968f42…，完整部署应用543eeb0e/schema71及新增索引/领取字段，独立生产验证通过；`.228@03ff963`（Manifest c4370eb3…）只增放行，118个旧版本全部保留。30/90天作业留存首次清60873条成功记录，v3生产备份80d8bc65…成功；恢复演练及实体设备暂未验证，不保证任意流量下稳定，也不把资源快照当提升比例。以下表格是修复前基线，位置与旧数字只用于追溯，不代表本次修复尚未实施。


## 2026-10-03 全面审查：修复前的审查结论

本轮完成源码、构建产物、服务器及数据库的证据审查；真实 MySQL 容量实验和当前构建的实体设备验证受阻，明确保留为未验证。**未发现可以确认的当前全站故障、数据损坏或新增越权漏洞；没有证据支持整体重写。** 已有分层、权限隔离、幂等、缓存和回归测试值得保留。当前值得处理的是几个具体增长热点，以及健康监测、备份恢复证据和局部交互问题。

生产可用窗口内的 970 个完成请求没有 HTTP 5xx，但存在一簇多接口慢请求；外部值班同步也确有失败。这些不能被“测试通过”掩盖，也尚不足以认定具体 SQL 是根因。代码较大的工作台、手排、通讯录和工作流服务增加维护成本，但文件长度本身不等于死代码或不合理实现。

本轮没有修改业务源码、接口、数据库结构或生产配置，没有上传体验版、部署、线上压测、运行备份、清理或发通知。仅更新审计文档。下方旧轮次保留为历史记录，不覆盖本节的当前身份及验证边界。

### 身份、方法与复现材料

| 对象 | 本轮核对结果 | 证据边界 |
| --- | --- | --- |
| 源码 | fetch 后 `main/origin/main@92d5bb7dfbeb0787208438ba807d27cc5aab354c` | canonical 用户未跟踪文件保留；四路各独占 warm 槽位 |
| 最新有效体验版 | `.227`，完整版本 `0.1.0-p10.20261001.227`；`45863f70`；2026-10-01 13:38 构建、13:39 上传（HKT）；manifest `9c890ce3…` | receipt、manifest、tag一致；线上 allowlist 118 项包含它；不是本轮重新上传 |
| 本地审计产物 | `local@92d5bb7`，production profile；manifest `6f67d46d17acfe1f39e0f7089b0aa6333dd2d579968a9ab0d05b549dc44c431a` | 与 `.227` 总字节数相同，不能借用其构建身份或真机验收 |
| 生产 | `dbe352886ff425401586da187054bdd7a488dfcc`，采集前后稳定；迁移 journal/SQL 均 70 | API/database/contracts/domain/infra 与审计基线无源码差异；未逐个散列全部运行中 dist 文件 |
| 迁移一致性 | 70 份部署 SQL 均与 live Git 内容等价 | journal 对部署文件初看 11 个 hash 不同，全部由 CRLF/LF 解释；0070 部署/journal均CRLF。无未解释 SQL 内容差异，不修改 journal |
| 运行与依赖 | Node `24.14.0` / pnpm `11.9.0`；依赖指纹 `893aa247dc640ca2192b3bd070acc1dca2723008a23b8b1a30de67e13170c380` | Acquire → ReuseOnly → Bootstrap → Targeted test；安装 0 次，重型任务串行 |

已成功读取并使用 `schedule-project-guardrails`、`miniprogram-development`、`wechatide-skill`、`requesting-code-review`、`ui-ux-pro-max`；异常诊断另使用 `systematic-debugging`。生产由部署分工单一连接，SQL 只读且单条/进程限时 5 秒，日志每来源上限100MiB/18秒、单次SSH58秒，均在批准的60秒预算内；实际 API 日志约0.45MB。未开启查询统计、清缓存或使用完整生产 verifier。审查结果经主审及分工交叉复核。

全部脱敏证据和必要复现脚本位于 ignored `runtime/audit/full-review-20261003/`：

- `mini/`：`findings.md`、`coverage.json`、396 文件源码清单、19 路由可达图、产物 manifest、缓存/请求探针、测试日志、28 组 toast 桌面几何。
- `api/`：`findings.md`、204 文件静态清单、API/DB 测试、四象限 CPU 探针、备份微基准、就绪接口探针、安全 MySQL 实验脚本及环境阻塞证据。
- `server/`：`summary.json`、身份/索引/表元数据、`migration-reconciliation.json`、`logs-detailed.json` 的 40 个归一化路由分组、作业和备份聚合、采集脚本。
- `root/`：当前样式的四组桌面可访问性探针、截图、定向文档验证、单独构建计时及API/服务器交叉复核；总目录`review-notes.md`为小程序审查员的独立复核。这里的截图不是小米 14 截图。

### 覆盖清单与验证层级

全量扫描表示文件索引、构建边界和引用关系覆盖，人工检查集中于业务/性能/安全热点；不表示每个分支都经过形式证明。

| 领域 | 已完成 | 结论 / 缺口 |
| --- | --- | --- |
| 19 正式路由及嵌入组件 | 5 主包、2 排班、4 组织、2 工作流、6 洞察；TS/WXML/WXS/JSON 注册、原生入口、external桥、构建脚本核对 | 确认 24 个冗余独立 JS 输出；诊断源码、CLI、测试夹具继续保留 |
| 工作台/访客/日历 | 启动/恢复请求链、月周列表、分页/筛选/定位、缓存、生命周期、迟到结果、setData patch及历史已修优化；Node 全套 | 访客缓存无预算及解码缺口确认；未取得当前构建原生冷启动、滚动帧、setData实际频次/总字节 |
| 手排/补录/矩阵 | 手排/发布/撤销、WXS/simulate、冲突及预算测试；600逻辑单元边界 | 1513节点提示保留；双轴滚动、键盘、真机密集操作未验证 |
| 通讯录/组织/账号 | 快速改词、实例/上下文/分页请求键、收藏/返回状态、确认搜索与facets依赖、账号详情按需读 | 竞态防线已有测试；本轮生产仅2个搜索样本，不能定位首搜原因；真实手机输入/网络/绘制分段未测 |
| 请假/换班/加扣班 | 生命周期、接收者绑定、异步错误、幂等/版本与事务入口静态和Node测试 | 不执行真实审批；数据库并发回滚/撤权竞态集成受阻 |
| 通知/统计/导出/外部值班 | 未读/分页、加载/错误、下载归属、导出生成器及留存、作业链路 | 通知事务内发送及外部同步失败有证据；无真实通知或业务文件下载 |
| 安全/身份/数据隔离 | 跨群/角色/对象过滤、会话代际、用户群组缓存隔离、手机号授权、日志脱敏、幂等回执 | 路由/schema/redact单测通过；470项API/DB环境跳过不能算端到端安全通过；未做真实身份攻击探测 |
| 数据库/索引/增长 | 当前规模、迁移/索引元数据、查询构造、分页/count、池参数、后台事务、留存及备份 | SQL等待、连接等待、锁竞争及真实四象限受Docker故障阻塞；没有用模拟值填0 |
| 服务器/反向代理 | 实际release、镜像/挂载/配置摘要、容器状态、当前资源、已有监测、日志预算、调度与备份记录 | 当前无OOM/重启；5分钟监测不是瞬时峰值；恢复演练和异地副本未验证 |
| UI/UX/可访问性 | loading/empty/error/retry、按钮busy/disabled、防重复提交、aria、sheet关闭/resize、安全区样式、toast、窄屏/1.5倍字体桌面探针 | 状态文字对比不足；32组桌面几何不能替代微信原生键盘、安全区、读屏及小米14验收 |

微信工具一次就绪检查成功（版本兼容、登录有效）。当前独占目录的 `automation_runtime_info currentPage` 返回没有对应 runtime；构建目标为生产 API，启动会涉及账号打开记录，因此未直接打开生产连接项目来制造交互。没有本轮 Console/Network/模拟器页面性能证据。用户之前对 `.227` 切换改善的定性确认继续有效，但缺当前构建完整设备参数与测量，不能扩展成此次全场景验收。iOS、其他安卓均暂未验证。

### 本地质量、包体与性能基线

| 检查 | 实际结果 |
| --- | --- |
| Mini定向 / 类型 / lint /格式 /57图标 | 39项通过；其余检查通过 |
| Mini全量单次 | 1346通过、28跳过；导出转换beforeAll超过10秒阈值，单次失败，总243.06秒 |
| 失败段隔离复跑 | 5/5通过，2.30秒；合计执行覆盖1351通过、23既有跳过，**不能写成全量单次全绿** |
| Mini production verify | 类型、生产边界、上传变换、包体、性能预算及确定性通过；manual1513节点警告保留，VM171340B |
| API/DB | build/typecheck/ESLint通过；全量336通过、470数据库环境跳过，108.79秒；定向37通过/2跳过属子集 |
| 根文档/路径策略 | 定向6项、pnpm format:check、git diff --check和smoke:check-core通过；仅文档，无核心链路浏览器冒烟要求 |
| 独立构建计时 | 根独占槽位 `pnpm --filter @schedule/miniprogram build` 成功，2853ms（含pnpm启动）；源码92d5bb7d、仅文档脏树，不上传 |
| 桌面UI | toast28组通过，对比5.5136:1/无溢出/穿透正常/减少动态为0秒；根320/390宽×正常/1.5倍字体4组无横向溢出，存在下述对比问题 |

总包 **3,964,483B**；主包 **1,184,234B**；排班432,675B、组织855,817B、工作流532,451B、洞察959,306B。最大五个文件：工作台JS237,694B、手排JS187,330B、访客JS161,117B、profile-workspace JS158,968B、group-settings JS155,114B。24个冗余JS合计66,463B，约总包1.68%；未计附属WXML/WXSS，不能提前承诺最终压缩收益。

### 线上当前负载与请求证据

生产规模聚合：37用户、2群组、35成员关系、144排班周期、4897班次；61张表，分配的数据/索引空间约107,954,176 / 111,312,896B（元数据口径，不是业务有效载荷）。目录当前发布规模为341/1200条。如此规模下，没有理由仅为“10倍”直接加连接或分库。

采样时物理内存约1.57GiB、可用约543MiB，已用swap约405MiB；API/MySQL/Web分别约127.8/264.4/5.5MiB，当前容器RestartCount均0、OOMKilled均false。`vmstat 1 5`排除首行启动以来累计值，后四个1秒增量样本CPU idle95–98%、无swap进出；不能据此推断过去从未抖动。根盘可用25,385,533,440B，inode充足。三个容器内存上限合计1920MiB高于主机物理内存，属于同时增长时的预算风险，不是当前占用。09-27至10-03的1737个5分钟监测点，最低可用内存约362MiB、最高已用swap约647MiB、API最高约443.4MiB；只能说明采样点资源，无法捕捉备份瞬时峰值或证明历史临时备份容器从未OOM。

请求日志申请7天，实际只有 **2026-10-01 13:54至10-03 00:36 HKT，约34小时41分**。API完成请求970，200×917、201×1、204×44、401×1、426×7；5xx为0，4xx为8/970（约0.82%，其中426是版本策略响应，不等于业务故障）。API有30个开始记录没有匹配完成记录，不能直接当失败或零耗时。Nginx另有30条change-stream长连接记录，已单列计数并排除普通路由分位数；API未配对长连接耗时，本轮未给出其持续时长分布。

| GET归一化路由 | n | API p50 / p95 / 最大 ms | Nginx p95 ms | Nginx最大响应字节 |
| --- | ---: | ---: | ---: | ---: |
| `/groups/:id/calendar` | 75 | 27.1 / 141.6 / 947.2 | 148 | 14381 |
| `/groups/:id/members` | 26 | 19.9 / 1359.3 / 2559.5 | 1649 | 842 |
| `/groups/:id/employee-directory` | 2 | 238.7 / 432.2 / 432.2 | 433 | 605 |
| `/groups/:id/employee-directory/facets` | 35 | 23.3 / 170.1 / 2685.7 | 175 | 4669 |
| `/groups/:id/directory/facets` | 35 | 21.6 / 109.5 / 2258.6 | 129 | 7406 |
| `/auth/password/status` | 6 | 54.9 / 5540.0 / 5540.0 | 5727 | 47 |

表中路由均200；Nginx字节为其日志响应口径，可能受传输压缩影响，不是setData/JSON对象大小。小样本p95只描述本次样本，不能承诺SLO；不相减独立分位数来推断网络耗时。慢成员、密码状态、facets、换班请求集中于同约6秒窗口，距API启动约19小时，不能归因本次启动清扫。当前缺SQL/池等待及事件循环同时间证据，先诊断共因；两条目录请求不足以代表冷首搜。

### 已证实问题与最小处理建议

本轮没有已确认的P0/P1当前故障。下列P2是中等性能、增长或可靠性问题；“确认机制”与“确认生产影响”分别表述。全部状态为**已审查、未修复**，不自动进入实施。

| ID /级别 | 普通解释、位置及证据 | 影响 / 最小建议 / 风险及验收 |
| --- | --- | --- |
| FULL-01 P2 | 访客翻月缓存没有月份/字节上限，并整组同步序列化保存；`pages/guest/guest.ts:738,757,814,826`、`platform/guest-public-cache.ts:51,64`（路径均在apps/miniprogram/src）。实际源码探针600条/月，1/12/60月为338843/4066744/20357512B；桌面写中位1.61/11.79/62.10ms | **高置信机制，真机损害未测。** 加月份+字节双预算及近期淘汰，合并同轮写入；保留群隔离、离线只读及失效清理。风险中；先写长会话/切群/离线回归，再同口径桥字节与真机验证。引入325f82ea/9e603fdb；mini/cache-network-probe.json |
| FULL-02 P2 | 访客缓存只验外层、类型断言代替内容解码；同一源码探针接受assignments为字符串及未来一年时间；`platform/guest-public-cache.ts:20,31` | **高置信校验缺口，未证生产崩溃。** 轻量逐月校验、有限非未来时间、坏条目独立丢弃，并明确逐月有效期；不加大型依赖。风险低至中；损坏/旧格式/未来时间回归。引入9e603fdb |
| FULL-03 P2（增长前优先） | 整库备份将每表SELECT*全部留存，再生成JSON、明文/密文Buffer和base64；`apps/api/src/jobs/database-backup.ts:47–49,147–156`、`backup-archive.ts:64`。当前归档143684344B；同构成10倍将约1.436GB | **高置信结构风险，未证线上OOM。** 评估流式分块加密/导出、校验及兼容恢复。4/40MiB合成微基准44.72/533.84ms；后者进程maxRSS约550MiB，计算前RSS约249MiB已含运行时、依赖和合成数据。不能线性外推线上RSS。风险高，需隔离恢复/中断/校验演练；引入a837586e，api/backup-memory.json |
| FULL-04 P2 | `/health`与`/ready`都固定ready:true；`apps/api/src/status.ts:5`、`app.ts:124`。无数据库client的Fastify探针仍200/true | **高置信监测盲点。** 分离存活与就绪，增加限时轻量依赖检查；不让短抖动产生重启风暴。风险中；隔离DB不可用/恢复/超时测试后验证代理行为。引入5fa3fd2b；api/readiness-proof.json |
| FULL-05 P2 | 只读权限也分别对用户、群和成员申请FOR UPDATE；`apps/api/src/modules/groups/permission-service.ts:148`，members/directory/calendar调用。3种读取权限mock均3次update锁 | **高置信锁机制，生产排队根因未证。** 先测同群并发锁/连接等待，再区分读写授权策略；不能直接删锁削弱撤权一致性。风险高；真实MySQL撤权/写入/同群并发回归。引入8e42afb8；api/cpu-capacity.json |
| FULL-06 P2 | 事件岗位筛选先取全部历史班次，再逐项拼JSON_CONTAINS OR；`apps/api/src/modules/events/event-query.ts:215–260`。600/6000条生成43247/432047B SQL、601/6001参数 | **高置信随历史增长，未测SQL执行延迟。** 先明确事件日期/归属语义，再缩小范围或可索引关联；分页100不能约束这段前置工作。风险中高；真实EXPLAIN/跨月历史结果等价测试。引入7ac2a07a |
| FULL-07 P2 | 每次后台作业写一条运行记录，当前存量197106条；已审jobs/infra未找到对应清理；`apps/api/src/jobs/job-runs.ts:23`，并被整库备份包含 | **高置信增长，保留需求需确认。** 成功记录聚合/短留存，失败单独较长保留；明确备份范围。不得直接删除。风险中；按审批留存政策验证分批删除、审计追溯和备份恢复。引入a837586e |
| FULL-08 P2 | 历史维护在单事务锁全部活跃群；通知重试持投递行锁期间调用外部send；`jobs/history-maintenance.ts:48`、`jobs/notification-retry.ts:96,150,201` | **高置信事务边界，当前2群未证饱和。** 前者评估按群分批；后者评估领取任务→事务外发送→幂等回写。风险高，需崩溃补偿/重复投递/并发测试。mock4/40群17/161语句；10/100投递均持事务发送，未发真实通知。引入4674c8bc/52e9e1f4 |
| FULL-09 P2 | 外部值班检查7天6196成功、97失败，其中超时69、fetch失败12、映射不唯一10、其他脱敏6；最新超时10-02 22:22 HKT，之后已有成功；`modules/external-duty/external-duty-source.ts:63,69` | **高置信已发生失败，影响范围未逐业务核对。** 分别处理外站可用性与映射配置，保留最后成功快照、展示新鲜度并评估异常提醒；不要先盲目加SQL索引。风险中；隔离模拟超时/映射错误及恢复，不触发真实推送。server/summary.json |
| FULL-10 P2 | 正式构建24个独立JS不可达，共66463B；20个helper已内联且源码仍有调用，4组件只诊断/测试使用；`apps/miniprogram/scripts/build-tools.mjs:158,431` | **高置信产物冗余，不是源码可删。** 扩展bundled-only名单或按原生入口计算构建闭包，保留源码/测试；风险中，须注册/动态桥/分包/确定性/上传变换回归。mini/liveness-proof.json逐项路径/引用/哈希；all-TS策略始于3884713b，已完成的31553474瘦身不重复报为未修 |
| FULL-11 P2 | 活跃ui-alert状态文字11–13px的成功/警告/错误对比约4.01/3.76/4.22:1；`apps/miniprogram/src/components/ui/ui-alert/index.wxss:11–26`，通知类型也用同色对。桌面用当前WXSS计算 | **高置信颜色问题，非全App可访问性认证。** 保持布局与语义，单独评审更深的状态文字色；风险低，验收对比、禁用/选中态及窄屏大字号。ui-chip同样色值但无正式注册，不作为当前生产影响依据。引入24bc2c4b；root/ux-components.json |
| FULL-12 P2 | Mini全量导出转换beforeAll超时，隔离5项通过；`apps/miniprogram/scripts/feedback19-export-runtime.test.mjs:8`、`upload-script-compatibility.mjs:14`，历史也出现 | **高置信门禁可靠性问题，根因未知。** 记录SDK阶段及子进程生命周期后决定隔离/串行方案，不直接放宽阈值。风险低至中；重复受控全量验证且不改断言掩盖。mini/full-tests.log、export-retry.log |
| FULL-13 P2 | 泛用`load:test`会先DROP目标库全部表，入口未限制回环及专用库，日历夹具仅用户/成员；`tests/load/run-load-test.ts:48,62` | **高置信工具护栏/代表性缺口，未执行它。** 加目标/标记核验、消息关闭、非空发布排班/联系人/事件/历史数据后才用于容量。风险中；拒绝生产/未知库的负向测试必须通过。引入6619a4bd |
| FULL-14 P2（安全边界） | 外部值班源读取及回写均使用HTTP，回写包含日期/姓名；`apps/api/src/modules/external-duty/external-duty-source.ts:1–3,59–64` | **高置信未加密传输机制；外站访问控制、泄露或篡改均未验证。** 先核实对端权限及网络边界，评估HTTPS或安全通道，避免绕过证书验证；不公开地址或真实载荷。风险中，需要对端协作，隔离验证认证、证书和失败回退；本轮未调用外站 |

FULL-03 的字符串上限投影只针对**当前单一JSON/base64格式**：本地Node读得 `MAX_STRING_LENGTH=536870888`，当前ASCII归档按相同构成增长会在约3.74倍触及该量级，10倍明显超出；没有生成巨型归档或测得生产OOM。Node说明该上限为运行时相关，参见[官方Buffer文档](https://nodejs.org/api/buffer.html#bufferconstantsmax_string_length)。FULL-05锁会保持至事务结束的语义见[MySQL 8.4锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)。FULL-11对照普通文字4.5:1准则，见[W3C对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)。

### 待验证线索、已有合理设计及暂不值得动的部分

- 成员/密码状态/facets同时间变慢是**已证症状、未证根因**。连接池默认10、`queueLimit:0`（`packages/database/src/client.ts:30`）是增长候选；没有池等待数据，不能断言连接太少或直接调大。
- 通讯录candidate查询的聚合、计数及短字符串匹配仍有优化空间，但必须以真实查询阶段计时和执行计划选择；已有覆盖索引、候选查询方案、缓存及诊断权限保留。两条搜索样本不推翻历史首搜问题，也不证明已解决。
- P3条件候选：`wx-request-executor.ts:240–278`未保留abort句柄。只有“底层永不回调”的mock中GET三次、abort零；真实wx.request已有12秒timeout。建议先测实际浪费，再独立设计取消，不写成现网请求泄漏。
- P3文档/测试清单：API integration清单仍引用已不存在的membership-claims文件；运维文档90天访客留存与当前30天实现不一致。后续校正文档/清单，不擅自改变保留政策。本轮未运行该旧入口，不能声称命令必失败。
- 账号列表不分页和三个相关EXISTS是增长候选；当前37账号不足以证明它是瓶颈。通知/工作流“30天不可见”并非物理删除，应分别确认历史留存要求。
- 外部值班扫描覆盖固定至2027-06-30（`external-duty-source.ts:37–40`），属于未来时间范围维护项，不能写成当前已过期；需另行确定更新来源及边界。
- 保留用户/群隔离的24月持久/12月内存工作台缓存、24小时有效期、联系人2048上限、节假日按年去重、revision失效；不要把访客缺口扩大为所有缓存失效。
- 保留生命周期代际、迟到结果隔离、请求去重/有限重试、写幂等键、无离线写队列、工作流接收者绑定及清理；取消优化不能破坏这些语义。
- 保留原生WebView+glass-easel/requiredComponents、薄页和共享纯建模、增量patch、首屏外内容延后、图标单一来源、生产排除诊断。没有确认新的源码死代码；API图上的9个未达项为CLI/测试/类型等，不删除。
- 工作台3325行/85个setData静态调用点、手排2730/42、通讯录controller2148/16，以及swap2147行等，是后续按职责拆解的候选；静态调用点数不是运行次数。暂不做全局状态/网络层/目录迁移或大范围视觉重写。

### 备份、恢复与部署可靠性

最新已有备份 `db71a4e7-3f17-45a8-a630-402dfc52236e`，数据库记录时间2026-10-01 19:30 UTC（10-02 03:30 HKT），57表、347507行、143684344B；同机volume33文件合计4293865776B。近7天27个备份作业完成，均值32.93秒、最大78.01秒。审计只读其元数据和目录统计，没有读取业务归档内容或新建备份。

**存在文件、作业完成、可恢复是三个不同结论。** 前两项有证据；异地副本、密钥独立可用性和恢复演练当前没有充分证据，恢复能力暂未验证，不能断言全无云快照。后续增长治理必须同时设计恢复兼容与演练。当前30天访客/遥测/账号回执过期聚合均0，说明采集时符合该检查，不代表通知/工作流历史被物理删除。

当前发布/运行清单及受控配置摘要匹配，未发现迁移内容漂移。应用dist/deps挂载只读；MySQL与备份分卷但同机；三个容器json-file日志均配置10MB×3轮转，重建仍会缩短可用窗口。MySQL8.4.11，buffer pool128MiB、max_connections151，performance_schema及慢查询日志关闭。本轮未执行普通EXPLAIN；10月1日的8项历史计划只作背景，不列为本轮查询性能证据。生产只读采样不等于容器重启、日志增长、代理超时或所有后台任务永远正常；精细I/O延迟、亚分钟内存峰值和请求共因仍需后续可观测性。不能用固定ready:true替代数据库健康结论。

### 当前规模与10倍：完成的实验及明确阻塞

真实MySQL实验因本机已安装Docker的Inference manager启动失败而阻塞：无法移除其ReparsePoint对象，Linux engine未就绪。保留环境现场，未reset、删除Docker数据或安装依赖。故“线上聚合校准的1×1、10×1、1×10、10×10”**数据库/HTTP容量矩阵均未完成**。保存的 `api/mysql-four-quadrants.mjs` 只通过语法与`--plan`，未运行SQL，不能当作已验证工具。

实际完成的是CPU子实验：真实CalendarQuery构模+JSON，数据库由立即返回的合成数组替代；600班次/20人、6000班次/200人，含密集单月及事件关联，每象限100次。联系人授权字段为空、未模拟真实SQL/历史分布，因此它只是压力形状，不能冒充生产“1倍”。

| 合成数据 / 并发 | p50 / p95 / p99 ms | 本地模型吞吐/s | 返回JSON字节 | 错误 |
| --- | ---: | ---: | ---: | ---: |
| 1 / 1 | 1.39 / 2.49 / 3.14 | 537.31 | 277430 | 0 |
| 10 / 1 | 15.57 / 19.27 / 23.00 | 56.22 | 2794740 | 0 |
| 1 / 10 | 1.52 / 28.14 / 34.51 | 432.32 | 277430 | 0 |
| 10 / 10 | 15.63 / 134.55 / 169.33 | 55.65 | 2794740 | 0 |

趋势是数据扩大后构模与序列化成本上升，单进程提高并发不能增加CPU吞吐；这里只测试并发1/10，**没有测得生产饱和点，也没有性能目标可据以宣称达标**。RSS样本约320–333MiB含Node运行基线；连接/锁等待为null，非0。真实网络、MySQL、手机绘制均未计入。

访客缓存实验同样是合成600条/月，并用无配额的内存Map代替wx存储；60月20.36MB、10倍密度12月40.68MB是序列化/尝试持久化体积，非手机已存体积、当前用户数据量或微信磁盘耗时。真实写失败会被catch，不主动中断在线日历；无界内存及重复序列化机制仍存在。全部具体数值可追溯至各JSON和对应脚本，没有提交生产业务数据。

### 优化顺序、下一批次与停止条件

| 排序 | 范围 | 预计收益 | 成本 / 回归风险 |
| --- | --- | --- | --- |
| 必须补齐，增长前 | FULL-03/04/07：备份内存/格式、恢复演练、真实就绪及作业留存 | 降低增长后备份失败与监测失明风险；无现成提升百分比 | 中至高 / 中至高，需独立服务器批次 |
| 应尽快核实边界 | FULL-14及FULL-09外部系统 | 确认传输保护、访问控制和失败恢复；未证明现有泄露 | 中 / 中，先与对端核实能力，不能单方切换接口 |
| 值得先做的最小修复 | FULL-01/02：访客缓存预算与校验 | 将缓存和同步工作限制在可控范围，坏缓存不进入模型 | 中 / 中，仅访客路径，可独立回滚 |
| 值得优化 | FULL-10/11：产物入口、状态文字对比 | 有证据的约66KB候选及文字可读性 | 低至中 / 低至中，分别验证，不与缓存混包 |
| 先测再改 | FULL-05/06/08及慢请求、目录、池等待 | 可能改善尾延迟及历史增长成本；收益待真实SQL测量 | 中至高 / 高，涉及一致性与通知语义 |
| 先完善验证 | FULL-12/13及真实MySQL矩阵 | 门禁可靠、容量实验可信且不会误清数据库 | 中 / 中 |
| 暂不值得动 | 框架迁移、整页重写、全局缓存/状态迁移、盲目加连接/索引、删除诊断源码 | 目前无收益证据 | 高 / 高 |

**唯一建议下一修复批次：FULL-01/02，访客缓存月份/字节预算与逐月校验。** 先确认预算口径并用旧实现失败的回归测试固定长期翻月、损坏缓存、切群及离线行为，再做最小补丁、同口径复测和版本匹配真机复核；不混入网络层、API、Schema或其他UI改版。本次仅提出建议，不自动实施。停止条件：本报告所有领域已有结论或明确阻塞，已交叉复核、数字可追溯；MySQL与实体证据缺口继续保留，待后续独立解决。

## 历史轮次记录（以下身份与结果仅适用于对应日期）

- 当前阶段：`MINI-G1-003` P2 逻辑层性能问题已确认并修复；真机可见卡顿未直接确认。起始主线为
  `origin/main@a4f50c0207ccb67f5ccdc78dd3912ba248fec9af`
- 更新时间：2026-09-02（Asia/Hong_Kong）
- 修复分支/worktree：`codex/fix-mini-g1-003-scheduling-input` /
  `runtime/external-project-worktrees/mini-g1-003-scheduling-input-20260902`
- 起始主线已包含 `MINI-G1-001`、`MINI-G1-002` 和通讯录既有闭环；本轮 checkpoint 以
  `fix(miniprogram): localize scheduling rotation input updates` 识别。
- 本批性质：只修复 `MINI-G1-003`；未修改 `MINI-G1-004`、XMB、test-tools、API、数据库、权限、路由、
  视觉设计、排班业务规则或其他页面，未调用微信开发者工具、未上传体验版、未部署 production，也未
  修改或清理其他 worktree

## 2026-09-01 静态审计第 1 组：页面状态、异步链路与列表性能

### 普通用户版结论

当前没有发现会阻止编译、启动或立即破坏数据的 P0 问题，也没有证据支持“通讯录第一次搜索慢是小程序
本地筛选、拼音计算或列表渲染造成的”。真实小米 14 记录中，正常两次独立首搜约 0.7–0.8 秒，结果返回
后到下一渲染周期为 21–44ms；曾出现的一次 10 秒异常主要落在服务端主查询，仍按既定阈值观察。

第 1 组审计找到的四项中，`MINI-G1-001`、`MINI-G1-002` 和 `MINI-G1-003` 现均已修复。
`MINI-G1-001` 的旧实现
逻辑层竞态已由仓库永久测试确认：
组件 detach、Page unload、A→B 切换或 detach→attach 后，旧 Promise 可能继续写入；新旧 controller
各自从 `serial=0` 重启还会形成编号碰撞。修复后，宿主为每次 attachment 和 controller 安装分配对象
身份 token，统一 dispose，并要求三个工作流 controller 的全部异步续体在每个 `await` 后验证同一任务
身份。旧任务不能再写状态、触发事件/回调/UI 副作用或覆盖 B；B 的正常结果仍能更新。

`MINI-G1-002` 的根因是五个月资源读取把按年份返回全年数据的 holidays GET 放进了逐月 `readMonth`；
同年因而请求 5 次，跨年为 2026 三次、2027 两次。现在每个 load generation 先形成唯一年份计划，
同年共享一个 in-flight/已完成 Promise；同年为 1 次，跨年为 2 次，五个月数据、顺序和节假日展示不变。
`MINI-G1-003` 的数字输入原本只是改一个岗位的“每天需要人数”或“当前位置”，却会重新排序 4 份成员
列表、复制全部 400 个成员视图，并把完整 `roleCards` 送过逻辑层到视图层。现在输入仍立即显示、仍按
原规则把空值/非法值归一为 1，保存仍读取最新草稿，但只发送目标岗位的一个字段；4×2 与 4×100 的
输入 patch 都是 41B，成本不再随成员数增长。三项修复都有 Node/静态自动化证据，不要求用户制造竞态、
重复请求或大群组输入；不得把逻辑层优化夸大成真机性能提升。`MINI-G1-004` 保持原审计结论，本轮未
顺手处理。

### 基线与工具事实

- fetch 后从最新 `origin/main@a4f50c02` 建立独立 clean worktree；依赖按仓库策略安装，1,459 包本地
  复用、0 下载、7m49.3s，随后 7 个 workspace packages 在该 worktree 内构建通过；没有借用主工作区
  dist 或修改锁文件。
- 修复 worktree 为仓库内
  `runtime/external-project-worktrees/mini-g1-003-scheduling-input-20260902`；
  用户脏主工作树、旧修复/审计/release worktree 和其他并行任务均未修改或清理。
- 起始主线 `a4f50c02` 已包含 `32467997` 的 `MINI-G1-002` 修复和其后最终状态；既有
  `MINI-G1-001`、通讯录、XMB 与 test-tools 结论均未覆盖或回退。
- `4ddaa38e` 不是当前主线祖先；本轮比较 `docs/audit/STATUS.md`、本报告和
  `docs/project-status.md` 后只合并其文档事实，没有 cherry-pick 旧审计分支的任何源码。
- 历史已验收提交 `d23a78a9` 不是当前主线祖先；主线 `a2cdd065` 已等价向前恢复 test-tools 的 Flex、
  四处 `word-break:break-all` 和明确截图类。当前源码目标 Grid、`overflow-wrap:anywhere`、
  `:last-of-type` 为 0。非祖先关系本身不是停止条件；相关路径和语义不变量未退化，所以本轮没有重开
  已关闭的 test-tools 问题。
- 已在改动前完整读取并应用 `systematic-debugging`、`miniprogram-development` 与 `brainstorming`；按
  前者完成引入点、调用链和红灯调查，按小程序技能完成变更安全与 Mini 静态验证，设计技能只用于把
  方案限制为稳定 ID 的最小路径更新。当时仓库政策优先禁用微信开发者工具执行面（该禁令已于 2026-09-17 解除，见 ADR-0006）。
- `apps/miniprogram/AGENTS.md` 中的 `docs/plans/2026-08-17-wechat-miniprogram-migration-plan.md`
  按该规则文件所在目录解析后，对应实际受版本控制的
  `apps/miniprogram/docs/plans/2026-08-17-wechat-miniprogram-migration-plan.md`；仓库根没有同名文件。
  这是规则中的历史路径失效；实际文件内容可用，因此不是本任务 blocker，本轮按实际 Git 文件执行。
- 当轮仓库政策禁止代理调用微信开发者工具 GUI/CLI；本轮未调用 `wechatide`、模拟器、Console、Network、
  截图、预览或上传。该禁令已于 2026-09-17 解除（见 ADR-0006），后续轮次可取得模拟器与 Console 证据。
  原审计临时探针已删除、未入 Git；本轮把复现转为永久 Node/Vitest 回归。

### 专业审计总表

| 编号        | 等级 | 状态                   | 文件和位置                                                                                                                                                                                                                                                                                | 核心证据                                                                                                                                                                                | 用户影响                                                                                         | 最小建议                                                                                                       | 还需运行/真机                                                    |
| ----------- | ---- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| MINI-G1-001 | P1   | 已确认并修复（逻辑层） | `apps/miniprogram/src/subpackages/workflows/components/controller-host.ts:45-104,136-151,267-306`；leave `controller.ts:434-837`；swap `controller.ts:316-350,492-1011,1137-1170`；duty `controller.ts:427-902`；`apps/miniprogram/scripts/workflow-controller-lifecycle.test.mjs:29-357` | 永久测试在未改源码时 7/7 红：detach/unload 后回写、A→B 覆盖、重挂碰撞、并发乱序；统一 token/guard 后 13/13 绿；结构审计覆盖 32 个 async/83 个 await、3 个显式 `.then` 和重复 dispose    | 修复前慢网、切群组或快速返回可让旧续体覆盖新状态；修复后旧续体零状态/UI 副作用，B 正常结果仍更新 | 已实施 host attachment/controller 对象 token、统一 dispose 和全异步 continuation task guard；保留 API/幂等语义 | 自动化已证明逻辑契约；微信原生可见故障未确认，当前不要求真机复现 |
| MINI-G1-002 | P2   | 已确认并修复           | `apps/miniprogram/src/pages/workbench/index.ts` 的 load generation、`readMonth` 和 `createHolidayReader`；`apps/miniprogram/scripts/workbench-holiday-dedupe.test.mjs`                                                                                                                    | 永久测试在未改业务源码时 3/3 红：同年 5 次；跨年 `[2026,2026,2026,2027,2027]` 且 2027 同时在途 2 次；失败后重试累计 6 次。最小修复后同年 1 次、跨年 2 次且每年一个、失败后重试累计 2 次 | 去掉同一五个月窗口中 4 个重复年度 GET；没有据此声称真机耗时改善                                  | 已实施每个 load generation 的唯一年份 Promise 计划；不建立全局或持久缓存                                       | Node 已证明请求/数据/重试合同；真实 Network 耗时暂未验证         |
| MINI-G1-003 | P2   | 已确认并修复（逻辑层） | `scheduling-config-panel/controller.ts` 的 `handleRotationInput`/`createRoleCards`；`p8-organization-c2-controller.test.mjs`                                                                                                                                                              | 未改业务源码时 4×100 一字符为 1 次完整 `roleCards`、53,364B、4 次排序、4/4/400 个岗位/成员数组/成员视图重建；修复后为一个稳定 ID 路径、41B、重建与排序均 0；4×2 同为 41B                | 已消除确定性的每字符全量逻辑计算与 bridge payload；真机是否曾出现用户可见迟滞仍未知              | 已保留逻辑层草稿，按当前稳定 `roleId` 定位并只更新目标字段；成员选择/排序继续走必要重建                        | 自动化已证明冗余消除；真机可见卡顿未直接确认，默认不要求复现     |
| MINI-G1-004 | P3   | 待运行证据             | `platform-accounts-panel/controller.ts:189-220`、`index.wxml:59`；`group-settings-panel/controller.ts:610-641,944-1026`、`index.wxml:489-536`                                                                                                                                             | 平台账号和群组成员读取后直接完整 map + `wx:for`，没有 cursor/pageSize 或渲染窗口                                                                                                        | 只在账号/成员很多时可能出现长首屏；当前实际数量未知                                              | 先记录条数、payload、节点和真机耗时；超阈值后再决定分页/分批，不先重构                                         | 必须取得脱敏数量和真机/原生渲染证据                              |

### MINI-G1-001：共享 workflow host 异步续体失效边界（已确认并修复）

#### 调用者、能力与副作用清单

`controller-host.ts` 的生产调用者共 6 个，没有其他调用者：leave、swap、duty 三个组件 `index.ts` 各调用
`registerWorkflowPanel`，同名三个直达 Page `index.ts` 各调用 `createWorkflowPageDefinition`。三个
controller factory 本身都没有 `onUnload`/`dispose`；现在由共享 host 在 Component detach、Page unload、
group 置空和 A→B 替换时统一执行可选 `onUnload`、清 info timer、删除旧 token 并丢弃旧 controller。

三个 controller 共有 32 个 async 函数、83 个 `await`。跨 await 的续体不只 `setData`，还包括私有
Map/数组、preview 和当前群组状态，`calendarchanged` 事件、确认后的写请求、错误提示以及写后串联刷新。
因此单独增加 `mounted` 布尔值或只包一个 Promise 不能满足契约；A→B 时 host 仍 mounted，且 factory
重建会把 controller 私有 serial 重置。

#### 根因与修复前调用链

```text
Component attached / Page onLoad
  -> startController / startWorkflowPageController
  -> factory() 把 _loadSerial:0 等私有状态复制到同一 host
  -> controller onLoad -> async task(serial=1) -> await

detach/unload: 旧 controller 被丢弃，但没有 host-owned identity 失效
A -> B: factory() 再次从 serial=0 开始，B task 也得到 serial=1
  -> B 先返回并写入
  -> A 晚返回仍通过自身 serial 检查，覆盖 B 或触发后续副作用
```

`git log -S` 与 blame 把组件 host/controller 引入点定位到 `bc32a4f1`，直达 Page host 定位到
`50c696ab`，持久工作台 A→B controller 替换路径定位到 `4fe1b5e7`。问题不是单一 controller 的
业务错误，而是共享 host 缺少不会随 factory 私有字段一起重置的生命周期/上下文身份。

#### 永久红灯与统一修复

永久测试位于 `apps/miniprogram/scripts/workflow-controller-lifecycle.test.mjs`。在最新主线未改业务源码时，
7 个行为测试全部失败，分别证明：detach 后 resolve 写入、detach 后 reject 写入、A 晚于 B 覆盖、
detach→attach 的 serial/token 碰撞、多个并发任务乱序后旧 A 写入、group 置空后旧任务写入，以及 Page
unload 后旧任务写入。原审计 2 项临时探针仅作为历史线索；当前仓库已有永久复现，不再依赖临时文件。

最小统一修复由 `captureWorkflowControllerTask`、`attachWorkflowHost`、`installWorkflowController` 和
`disposeWorkflowController` 组成：

- 每次 attachment 获得新的对象 token，防止旧 `setData` callback 在 detach→attach 后触发
  `workspaceready`；
- 每次 controller 安装获得新的对象 token；task 同时捕获 controller 对象和 token，detach/unload、
  group 置空、A→B 替换都会使旧 task 永久失效，不存在数字 serial 重置后的碰撞；
- leave、swap、duty 全部 32 个 async 入口在第一个 await 前捕获同一 task，并在每个 await 后、catch、
  finally、确认框之后和串联刷新之前校验；旧 reject 被 catch 消化但不改当前错误/loading；
- info timer 和延迟 `workspaceready` callback 也使用对应身份。旧任务不能 `setData`、改 host/controller
  状态、触发事件/回调/UI 副作用或覆盖新上下文；B 的正常结果仍可成功更新。

修复后行为测试扩展为 8 项并全部通过；再加三个 controller 的 async/await 结构合同及一个显式 Promise
continuation 合同，原修复为 12/12。主线整合再增加重复 dispose/重新 attach 同步路径合同，最终 13/13。
结构合同固定 leave/swap/duty 的 async/await 数量分别为 `8/23`、
`12/30`、`12/30`，并要求每个 async 函数在首个 await 前捕获共享 guard。最终 diff 审阅又发现 swap
三个 `.then` 在“被调函数返回→微任务执行”间仍有切换窗口；新增合同先得到 1/12 红灯，再让三个回调
同时验证捕获 task 后转绿。这一轮红灯证明检查不只依赖 `await` 数量。

#### 影响、误判风险与剩余边界

逻辑层竞态为“已确认并修复”；微信原生生命周期是否曾把它表现为用户可见故障尚未验证。自动化已经能
确定旧续体零本地/UI 副作用，因此不要求用户在小米 14 上再制造难以稳定命中的网络乱序，也没有增加
test-tools 诊断。修复不取消已经发出的网络 transport；一个业务写在失效前若已发送，服务端仍可能完成，
现有权限、版本和幂等继续承担服务端最终保护，但其旧续体不能再提示、导航、触发事件或串联读取。

### MINI-G1-002：五个月窗口按月份重复获取同一年度节假日

- 接口事实：client endpoint 只有 `year` 参数；API `/holidays` 调用 `readConfirmedYear`，返回该年已确认
  日期并按日期排序，`HolidayReadModel` 也只包含一个 `year` 和全年 `dates`。所以同年请求参数和结果
  语义确实相同，不是按月接口误判。
- 引入点与根因：`git log -S`/blame 定位到 `9e3a966c`。该次弱网/离线硬化把原本在 `readMonths` 中的
  唯一年份集合改成逐月 `readMonth`，每个月都调用 `client.getHolidays(year)`；五个月窗口由
  `4300fbe7` 固定为 `[-2,-1,0,1,2]`。活动月先完成，四个相邻月随后并发，因此既有结果重复，也存在
  同年 in-flight 重复。
- 永久红灯：`apps/miniprogram/scripts/workbench-holiday-dedupe.test.mjs` 在未改业务源码时 3/3 失败。
  固定 2026-09 得到同年 5 次；固定 2026-12 得到
  `[2026,2026,2026,2027,2027]`、2027 同时在途 2 次；500 失败进入原错误态后点击重试，累计 6 次。
- 最小修复：`loadWorkbench` 和 `refreshWorkbenchWindow` 各自从五个月先形成唯一年份 Map，并创建一个
  generation-local `HolidayReader`。首个同年读取保存原 Promise，其他月份共享 in-flight 或已完成
  结果；新 load/retry 创建新 Map，因此失败 Promise 不会跨 generation 或永久缓存。
- 修复后合同：同年仍为 5 个 calendar GET，但 holidays 从 5 次降为 1 次；跨年仍读取原五个月，
  holidays 从 5 次降为 2 次（2026/2027 各一次，2027 同时在途 1 次）。五个月 Map 顺序、每个月对应
  年份、合并后的跨年 dates、12 月与 1 月 holiday 月格均由永久测试固定。
- 未改变语义：活动月仍先 ready，相邻月仍 best-effort；`requestSerial`、当前错误态、显式 retry、
  24h 逐月离线 cache、403 清理、网络降级、calendar 请求、接口/权限/UI/路由均未改变。成员调用保持
  `client.getHolidays(year)` receiver；Promise reject 仍由每个 `readMonth` 原 `allSettled` 分类。
- 剩余风险：真实微信 Network 层次数和耗时当前工具未测量，服务端/网络还可能自行缓存；自动化只证明
  逻辑请求数和展示数据，因此不声明小米 14 或真实首屏性能提升。本问题不要求体验版复现。

### MINI-G1-003：排班配置输入重建完整岗位×成员视图（已确认并修复）

- 真实事件链：WXML 的“每天需要人数”和“当前位置”两个 `type="number"` 输入每字符进入
  `handleRotationInput`；起始日期 picker 的 `bindchange` 也进入同一函数。默认班种/起始成员进入
  `handleRotationPicker`，成员选择和上移/下移分别进入自己的成员关系处理器；班种文本输入不是本轮
  岗位×成员问题范围。
- 字段依赖：两个数字只影响 `_rotationDrafts`、目标卡片的对应摘要/输入值，以及
  `updateRotationRule` 保存 payload；起始日期同样只影响草稿、目标显示和保存。它们不参与成员归属、
  岗位顺序、成员顺序、卡片数量、`memberNames`、默认班种或起始成员索引。成员选择/移动确实影响成员
  状态或排序，因此继续调用 `createRoleCards`，没有被错误局部化。
- 根因与引入点：`git log -S`/blame 定位到 `38233039`。P8 初始实现把上述标量更新复用了
  `createRoleCards`；后者按配置顺序遍历所有岗位，为每个岗位复制并排序全部 `groupMembers`，再重建
  role card、member list 和 `memberNames`。WXML 又永久渲染每个岗位的完整成员数组，所以单字符 patch
  包含整个嵌套树。
- 永久红灯位于 `apps/miniprogram/scripts/p8-organization-c2-controller.test.mjs`，由标准
  `pnpm miniprogram:test` 自动发现。夹具名称错误修正后、未改业务源码时纯净 3 项失败：4×100 一字符
  仍为 1 次 `setData`，但键为 `roleCards`、53,364B、4 次排序、4 个 role card、4 个成员数组和 400 个
  member view 重建；4×2 为 2,476B/8 个 member view，增至 4×100 时 payload 增长 50,888B、成员复制
  增长 392，证明成本随成员数增长。旧审计 56,171B 来自另一临时 fixture，只作为历史量级，不作为
  永久阈值。
- 最小修复：仍先用原 `toPositiveInt` 更新 `_rotationDrafts`，随后按事件携带的稳定 `roleId` 在当前
  `roleCards` 查找索引，只发送 `roleCards[index].requiredMembersPerDay/currentPosition/startDate`。若当前
  找不到该 ID 或收到未知字段，则保留旧 `createRoleCards` 回退；没有 debounce、延迟显示、全局缓存、
  数据模型或架构改造。
- 修复后同一 4×100 和 4×2 fixture 都是 1 次 `setData`、精确路径键、41B；排序、role card 重建、成员
  数组复制和 member view 重建均为 0，增长差为 0。连续输入立即以最后值显示；空串、非法值仍立即为
  1，前导零仍按 `parseInt` 语义；没有新增失焦提交；现有校验提示不被输入清除；保存请求使用最后草稿。
  测试还先重排当前卡片后按 `role-3` 输入，证明路径由稳定 ID 当场定位而非沿用旧下标；其他岗位和成员
  数据不变，真实成员选择仍产生完整 `roleCards` 并正确反选。
- 结论边界：`MINI-G1-003：P2，逻辑层性能问题已确认并修复；真机可见卡顿未直接确认。` 自动化能
  证明冗余重建和传输已消除，但没有微信原生 bridge、帧率或小米 14 输入记录，因此不写“真机卡顿已
  修复”，也默认不要求用户复现。

### MINI-G1-004：两个管理页完整加载并渲染无明确上限的数组

- 相关函数与调用链一：platform-accounts Page `index.ts:13-23` → controller `attached:115-120` →
  `loadAccounts:189-220` → `listPlatformUserAccounts` → 完整 `accounts.map(toAccountCard)` →
  `index.wxml:59` 的单层 `wx:for`。Client Core `organization-read-client.ts:198-201` 返回完整 `users`，
  没有 cursor 或 pageSize 参数。
- 相关函数与调用链二：group-settings `loadGroupSettings:547-648` → `listGroupMembers:610` →
  `createOrganizationPatch:944-1026` 完整生成 `memberCards` → `index.wxml:489-536` 全量渲染。
  Client Core `organization-read-client.ts:189-190` 同样没有分页参数。
- 触发条件：开发者管理员进入平台账号页，或有管理权限的用户进入成员较多的群组设置页；只有真实
  accounts/members 数量较大时才可能成为 bridge 与节点开销。
- 静态证据：两个 transport 合同都返回数组，controller 在一次响应中完整 map 并一次 setData，WXML
  使用稳定 `id` key，但没有分页、分批或窗口化边界。运行证据：尚未验证；本轮没有读取生产人员数据，
  也没有当前 SHA 的脱敏条数、原生节点、payload 或真机耗时。
- 用户影响：若后台账号或群组成员达到较大规模，首次进入管理页可能变慢；当前无法证明现有用户已遇到，
  不影响通讯录搜索，也不据此要求立即引入虚拟列表。
- 误判风险：服务端或业务规则可能把真实规模约束在很小范围，且两个页面都只面向管理操作；因此保持
  P3“待运行证据”，不写成已确认卡顿。
- 最小建议与回归：先用现有脱敏诊断记录条数、响应 bytes、单次 setData bytes、节点和小米 14 首绘；
  只有超过约定阈值后，另行批准 API 分页或视图分批。回归应覆盖 cursor 合并、稳定 `id` key、选择状态、
  权限和错误重试，禁止为本轮审计先改接口。

### setData 热点表

静态 AST 扫描识别 745 个 `setData` 调用表达式；未发现嵌套在 `for/for-in/for-of/while/do` 语法中的
调用。数量不等于频率，以下只列真实热路径或大 payload 边界。

| 路径/函数                                    | 实际频率与规模                                                                                                                    | 结论                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| directory `handleSearchInput/scheduleSearch` | 每字符更新当前 pane 的 `searchQuery` 与少量 loading/摘要字段；500ms 静默后请求；首批 30 条                                        | 没有大数组随字符回传；不是当前首搜瓶颈         |
| directory 请求成功                           | 当前可见 cards 最多每页 30 条；分页后替换已累计 cards，并另同步 priority sections；小米 14 完成搜索约 3KB setData、响应后 21–44ms | 多页累积需继续观察；当前无需虚拟化或合并优化   |
| scheduling-config `handleRotationInput`      | 修复前每字符完整 `roleCards`；本轮 4×100 永久 fixture 53,364B。修复后精确路径 41B，4×2/4×100 相同                                 | MINI-G1-003 已修复；真机可见卡顿未直接确认     |
| scheduling-config `handleShiftInput`         | 每字符完整 `shiftDrafts` 数组                                                                                                     | 未纳入 MINI-G1-003；班种通常较少，真机影响待测 |
| manual matrix                                | 20×30 首次一次约 171,340B ViewModel；格点击只更新目标格和最多一个旧选择格；WXS 拖动/惯性 0 `setData`                              | 有界且已有真机通过；节点数不是新故障           |
| workbench 月/周/列表                         | 面板数组在数据到达或原生 swiper 完成后更新，不在滑动帧逐帧 `setData`                                                              | 排除高频滚动 bridge 热点                       |
| gesture-probe `handleTouchMove`              | 诊断 B 区每次 touchmove 更新计数；生产矩阵/滚轮使用 WXS 视图层                                                                    | diagnostic-only，排除为业务性能问题            |

按文件静态调用数最高的是 group-settings 88、workbench 77、swap/duty 各 66、leave 51、manual 44、
scheduling-config 41。逐调用点检查后，没有因“数量多”直接立项；多数是独立表单、状态机和低频操作。

### 生命周期与资源清理表

| 资源/页面                          | 注册或开始                                  | 清理/失效                                                                        | 结论               |
| ---------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- | ------------------ |
| workbench 60s 未读轮询             | `index.ts:943-960`                          | onHide/onUnload 调 `stopNotificationPolling`，并提升 notification/request serial | 通过               |
| directory 搜索防抖、图标 timer     | `controller.ts:434-442,907-956,1496`        | detach/invalidate 清 timer；回调检查 `_detached`                                 | 通过               |
| directory window resize            | `controller.ts:434-435,575-599`             | detach `offWindowResize`，重复注册前先注销                                       | 通过               |
| workflow picker 定位 timer         | `workflow-picker/index.ts:163-166,381-391`  | detached 清理                                                                    | 通过               |
| workflow host infoMessage 2s timer | `controller-host.ts:updateInfoMessageTimer` | task token + detached/Page unload/A→B 统一清理                                   | 已修复并有永久回归 |
| directory card 拨号动效 timer      | `directory-entry-card/index.ts:33-34,57-64` | detached 与重触发均清理                                                          | 通过               |
| test-tools 网络类型 500ms timer    | `test-tools/index.ts:300-341,1035-1051`     | promise settle 清 timer；Page `_active` 阻止卸载后 setData                       | 通过               |
| insights 四面板                    | attached 发请求                             | detached/onUnload 提升 `_requestSerial`                                          | 通过               |
| profile-workspace                  | attached/observer                           | detached 同时提升 account/overview serial                                        | 通过               |
| workflow 组件/直达页业务请求       | attached/onLoad 发请求                      | attachment/controller token + 统一 dispose + 每 await task guard                 | MINI-G1-001 已修复 |

未发现业务 `setInterval`、EventChannel、全局事件订阅或重复 observer 注册。App 的 `onError`/
`onUnhandledRejection` 属 App 生命周期；directory 的 resize 是本轮唯一页面级全局监听并已成对注销。

### 异步请求与竞态调用链

```text
工作台月窗
onLoad/onShow -> loadWorkbench -> listGroups
  -> getRequestedMonths(5)
  -> active readMonth -> calendar(month) + holidays(year) -> ready setData
  -> 4 adjacent readMonth -> 4 calendar(month) + 4 identical holidays(year) -> background setData

通讯录搜索
input -> path setData -> 500ms debounce -> stable query key
  -> completed/in-flight reuse
  -> transport capability/session gate -> pageSize 30
  -> instance + contextSerial + querySerial + baseQueryKey + cursor checks
  -> card projection -> setData callback -> nextTick diagnostic

工作流生命周期（修复后）
host attach -> attachment token
  -> install controller A -> controller token A -> task captures A/token A -> await
  -> detach/unload/group empty/A->B -> dispose deletes token A
  -> install controller B -> distinct token B -> task B -> await
  -> A late resolve/reject: task A invalid, zero state/event/callback/UI side effect
  -> B normal resolve: task B current, result updates normally
```

Directory 原有 instance guard 继续由定向测试保护；workflow host 现在通过独立永久回归达到同类失效
契约。该结论只覆盖共享 host 的 leave/swap/duty 三个组件和三个直达 Page，不外推到其他未审计页面。

### 重复请求与缓存候选表

下表除 MINI-G1-002 外均未达到新增问题立项门槛，只作为后续测量入口，不追加编号或严重度。

| 路径                            | 结果                       | 证据/边界                                                                                                              |
| ------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 同年五个月 holidays             | 已确认重复                 | 5 次请求、1 个唯一 URL；MINI-G1-002                                                                                    |
| workbench 与预载 swap 的 groups | 观察项（未立项）           | workbench 已 `listGroups`，swap mounted 后独立 controller 再 `listGroups`；参数相同但控制器职责独立，未测真实时序/耗时 |
| platform-accounts refresh       | 观察项（未立项）           | 无显式 in-flight/serial；首次 setData 会隐藏按钮，真实重复点击窗口未知                                                 |
| directory search                | 排除                       | base/page query key、Map in-flight、完成结果复用；相同确认 0 新请求                                                    |
| directory 双模式 facets         | 排除“相同请求”             | internal/employee 参数不同；前台复核有单一 `_foregroundRefreshPromise`                                                 |
| capability                      | 排除                       | store 复用 `inFlight`，加载后非 force 直接返回 snapshot                                                                |
| workbench 24h cache             | 未发现跨账号/群组复用      | key=`ownerId:groupId:month`，decoder 校验 group/month；403 清群组缓存；不缓存手机号                                    |
| directory preferences           | 未发现跨账号/群组/模式复用 | key=`ownerId:groupId:kind`；只保存 entry ID/使用计数，不保存条目正文                                                   |
| avatar                          | 未发现跨账号/版本复用      | ownerId key + avatarVersion/file path 校验                                                                             |

### 长列表与搜索性能路径

| 页面/列表                         | 初始/分页                                                 | key 与更新                                                          | 审计结论                                           |
| --------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------- |
| directory                         | 首批 30，显式 load-more；旧卡片在新查询期间只作禁交互快照 | `id` 稳定；服务端搜索，本地只对返回/累计页分组制卡                  | 首搜本地瓶颈排除；很多页累计的虚拟化需求待真实数据 |
| notifications                     | 30/页，cursor 手动追加                                    | `id` 稳定；serial 检查                                              | 当前有界首屏；多页长期累积待运行证据               |
| insights events                   | 50/页，cursor 手动追加                                    | `id/key` 稳定；serial 检查                                          | 当前有界首屏；不因无虚拟列表直接立项               |
| visitor logs                      | cursor 分页                                               | `id` 稳定                                                           | 当前未发现重复首屏或 key 问题                      |
| scheduling roles×members          | 全部岗位各自渲染全部成员，无分页                          | role/member `id` 稳定；标量输入已按目标路径更新，成员关系变化才重建 | MINI-G1-003 已修复输入热路径                       |
| platform accounts / group members | 完整数组，无明确 cursor/pageSize                          | `id` 稳定                                                           | MINI-G1-004；先测实际规模                          |
| manual matrix                     | 正常 7×7=49；最大 20×30=600                               | membership/cell key 稳定；点击最多 2 个 cell path                   | 有界专用二维矩阵，不按普通长列表处理               |

通讯录没有在小程序主线程对完整人员库做拼音建索引、全量复制或全量排序；关键词和筛选发送服务端。首次
进入会并行取得 internal/employee facets，并按本地收藏/常用 ID 做有界 lookup 预热，但不下载完整目录。
小米 14 三次独立 App 首搜 10,016/685/799ms；正常两次响应后 21/44ms，一次异常的服务端主查询约
9.7 秒。由此排除稳定客户端首搜退化，但服务端长尾仍未解决，继续按既有阈值观察。

### 1,445 / 1,506 节点归属与结论

| 指标         | 1,445                                                                                                                | 1,506                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 页面         | 主包诊断 PoC `pages/manual-matrix-poc/index`                                                                         | scheduling 分包正式手排 `pages/manual/index` 的 editor 状态                   |
| WXML         | `manual-matrix-poc/index.wxml:69-153`                                                                                | `manual/index.wxml:50,104-115`                                                |
| 数据源       | `createManualMatrixPocViewModel('maximum')` 固定 fixture                                                             | API scheduling config + 当前模板/成员/日期，经 `syncEditor/createMatrixModel` |
| 正常/最大    | PoC 正常 7×7=49；最大 20×30=600                                                                                      | 业务可低于上限；硬上限 20 人×30 天=600                                        |
| 形成原因     | 600 个 cell view 各至少含一个内容 text，已超过 1,200；再加 20 row、30 date、30 holiday、20 member overlay、壳层/徽标 | 同一矩阵结构外再加编辑阶段、选择器、提示和 action dock，故比 PoC 多 61        |
| 是否首屏     | 不是 App 首屏；只有显式打开 PoC maximum 路由时为该页首绘                                                             | 不是 App 首屏；进入 scheduling 分包并加载/选择最大模板后为该页 editor 首绘    |
| 是否频繁重建 | 拖动/惯性由 WXS `setStyle`，0 setData；静止只回写坐标摘要；点格最多 2 path                                           | 滚动同样不重建；成员/周期/模板变化会有界重建，点格局部更新                    |

当前 verify 报告 ViewModel 171,340B、desktop model 0.47ms、tap 0.22ms；这些只证明逻辑门禁。历史目标
Android 已对 20×30 双轴滚动、冻结层、进度条、点格和撤销明确通过，并接受进入后约 500ms 内抢操作的
短卡。因此节点数保留为 no-growth warning 和审计入口，排除为本轮新的 P1/P2；若将来匹配 SHA 真机
重新出现 >1s 数据到渲染或持续滚动卡顿，再评估成员行虚拟化，不能只凭 1,445/1,506 下结论。

### 已排除问题与证据

- 通讯录旧请求覆盖新请求、卸载后写入、错误释放新 loading：44 项 controller 定向测试含 detach、
  capability wait、群组切换、分页和 in-flight/完成复用，全部通过；全量 Mini 也通过。
- 通讯录首次搜索本地主线程全量拼音/索引/排序：源码没有完整库下载或本地搜索索引；真实正常首搜的
  返回后阶段为 21–44ms。只排除稳定客户端瓶颈，不声称服务端长尾解决。
- `setData` 循环热路径：AST 未发现 for/while/do 内 setData；矩阵/滚轮 WXS 热路径 0 setData。
  diagnostic-only gesture probe 的逻辑层计数不归为业务问题。
- 矩阵节点数直接等于卡顿：排除；见上表的有界结构、局部更新和历史真机证据。
- 冷构建固定 5 秒等于用户侧慢：排除。当前 clean worktree 全量 111 files/580 tests 在 70.78s 完成；
  这是测试套件总时长，不能作为小程序页面 TTI。
- test-tools 的 Grid/Flex、4 处换行、`:last-of-type`、Skyline Warning、真机验收和 automator null：
  已关闭，本轮只做基线存在性核对，没有重新展开或建立新发现。
- 绑定状态 503：本轮没有取得绑定调用链、请求参数或响应，未与页面状态/性能关联。
- 主包 1.5 MiB：当前 main 1,677,999B，只保留既有 warning，不在本轮分析或重复立项。

### 自动证据与工具链偏差

| 命令/探针                             | 结果                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`      | 1,459 包全部本地复用、0 下载；7m49.3s；锁文件未变                                             |
| packages build                        | 7 个 workspace packages build 通过                                                            |
| 修复前永久红灯                        | `workflow-controller-lifecycle.test.mjs` 行为测试 7/7 失败；最新主线尚无等价修复              |
| 修复后生命周期定向                    | 13/13 通过；含 8 个原行为场景、3 个 async/await 合同、显式 `.then` 与重复 dispose 合同        |
| 相关 host/controller                  | 9 files / 62 tests 通过                                                                       |
| `MINI-G1-002` 永久红→绿               | 未改业务源码 3/3 红；修复后 3/3 绿；同年 `5→1`，跨年 `5→2`，失败后重试 `6→2`                  |
| workbench 相关                        | 4 files / 40 tests 通过                                                                       |
| `MINI-G1-003` 永久红→绿               | 夹具修正后未改业务源码纯净 3 项红；最小修复后 controller 6/6 绿                               |
| scheduling-config 相关                | 所有含该路由/面板的 16 files / 75 tests 通过                                                  |
| 标准 Mini 全量（最终候选）            | 113 files / 612 tests / 0 failure；标准命令自动发现扩展后的永久合同                           |
| production build                      | 通过；276 files                                                                               |
| `pnpm miniprogram:verify`（最终候选） | 通过；2/2 Worklet；总包 5,121,615B；main 1,677,998B；matrix 1445/1506                         |
| 包体前后                              | total `5,121,436→5,121,615`（+179B）；organization +180B；main -1B 为元数据噪声；无新 warning |
| 收口门禁                              | TypeScript、任务文件 Prettier/ESLint、diff、状态策略 3/3、`smoke:check-core` 全部通过         |
| 原临时生命周期探针                    | 2/2 复现 detach late setData 与 serial collision；已删除、未入 Git，已由永久测试替代          |
| 临时 scheduling payload 探针          | 1/1 通过；4×100 一字符 56,171B、Node 0.48ms；已删除                                           |
| 临时 holidays 探针                    | 最终 1/1 通过；5 请求/1 URL；初始 3 月假设先红并纠正；已删除                                  |

根据上一批已记录的 fresh-worktree package exports 约束，本轮 frozen install 后先在当前 worktree 构建
7 个 workspace packages，再运行 Mini TypeScript；首轮即通过。没有借用主工作区 dist，没有环境假红，
也没有为预构建修改工具、源码或锁文件。

### 本轮未覆盖与停止条件

- 未新增当前 SHA 的微信开发者工具 Console/Network、原生页面录屏或小米 14 体验版证据；iOS 与其他
  Android 仍未验证。
- 未审计主包/分包边界、依赖重复或资源体积；未改 SQL/索引/缓存/查询计划，也未重新调查服务端长尾。
- 未审计全量视觉/安全区/键盘/Skyline 兼容；已关闭 test-tools 问题不重开。
- 本轮只修复 `MINI-G1-003`；`MINI-G1-004`、XMB、test-tools、班种输入、包体矩阵 warning 和其他页面
  未修改。未上传体验版、未提审、未正式发布，未改 allowlist/production/数据库。

最终候选完整验证后再次 fetch 最新主线；有漂移则语义整合并复跑受影响门禁。修复分支可先普通推送，
主线只做一次最终普通 fast-forward；核对远端 SHA、clean 工作树和无未推送提交后停止，不自行开始其他
问题。若继续第 1 组，唯一下一候选可记录为 `MINI-G1-004`，但本轮不执行；包体积与分包边界仍是另一
审计问题组，不与之混做。

## 2026-09-01 test-tools Skyline 修复语义核验与最终收口

### 提交关系与结论

- 历史真机验收源码 `d23a78a9d0f9769102957ecefd6f6781a37f06d2` 与通讯录纠偏提交
  `a9021c4ebc0398b42c99a23a06a0db8b7dcc3dd4` 的 merge-base 均为 `a2326618`；`a9021c4e`
  已进入主线，`d23a78a9` 未进入主线，只保留为 `.74` 历史验收证据。
- `a9021c4e` 的通讯录诊断功能本身继续保留，但其 test-tools 文件仍继承旧基线：四处
  `overflow-wrap:anywhere`、两组 Grid/四处 `grid-template-columns`、一处 `:last-of-type` 及缺失的
  兼容回归合同均存在。因此当前实现属于“本轮重新向前修复”，不是回退通讯录，也不是整体覆盖旧文件。
- 当前源码 checkpoint 为 `a2cdd0651783538a0aa6a566d30922391752d528`：仅修改 test-tools WXML、
  WXSS 和直接测试；通讯录下次启动标记、诊断字段、隐私上限、复制报告和目录 controller 保持不变。

### 当前不变量与自动证据

- 四处长文本使用 `word-break:break-all`；目标 Grid 与 `grid-template-columns` 成对清除；截图文字使用
  `.scenario-screenshot`。报告按钮为可换行 Flex 且各 `flex:1;min-width:0`；场景链接
  `flex:1;min-width:0`，正常/异常固定 54px；320px 下报告按钮纵向、链接独占一行。
- 定向测试先在当前主线得到 15/16 红灯，修复后 17/17；动态调用确认同一
  `handleScenarioResult` 对 `passed/issue` 立即更新，WXML 事件绑定、`disableScroll:false` 和页面纵向
  滚动架构不变。320/390/412 宽度、固定按钮余量、长文本和无横溢由当前合同测试覆盖。
- 当前 SHA：Mini 111 files/580 tests、TypeScript、276-file production build、Mini verify、CI dry-run、
  ESLint/Prettier/core smoke 均通过。verify：package 5,114,546 B，Worklet 2/2，矩阵 1445/1506，
  manifest `65494ddc…80d0`；dry-run manifest `1b91f003…d473`。
- 当前源码和新 dist 对 `display:grid|grid-template-columns|overflow-wrap:anywhere|:last-of-type` 扫描均
  为 0，四处 `word-break:break-all` 均存在。构建标识
  `0.1.0-p10.20260901.76@a2cdd06`、描述 `p10-test-tools-skyline-a2cdd06`、`buildDirty=false`。

### 开发者工具、上传和证据边界

- 当前 SHA 在真实微信开发者工具 Stable `2.02.2608040`、基础库 3.17.1、Skyline、develop 下编译并
  打开 test-tools；390px 截图显示 `.76@a2cdd06`。fresh Console 与截图后 Console 的应用 error 均为
  0，目标 9 条页面级 Warning 为 0；仅两条独立 `tagNameStyleIsolation` 环境提示。
- 已知 `getPageMetaByWebviewId(...)=null` 是 automator/inspectee 环境问题，不是源码故障；本轮未重复
  触发，也未据此修改业务代码。基础库灰度/线上最低版本提示继续作为独立环境事项。
- `.76@a2cdd06` 已从 exact clean 源码经标准 `pnpm miniprogram:upload-experience` 上传：191 code files、
  ZIP 2,446,002 B、manifest `e50d001d…f027`。上传动作本身未提交审核、未正式发布、未灰度，也未改
  production、allowlist、数据库、备份或服务器 release。
- 用户随后报告当前体验版无法进入；公网对照确认 `.76` 为 HTTP 426 `CLIENT_VERSION_UNSUPPORTED`，
  已放行 `.75` 为 HTTP 200。经用户当次“继续”授权，21:42 +08:00 使用 root-owned add-only 工具追加
  `0.1.0-p10.20260901.76`。首个 SSH banner 尝试在命令到达前超时，远端实际只执行一次 `ensure`。
- `ensure` 只重建 API/Web，MySQL 保持运行；预热 TLS EOF/502 在内置 1/30、2/30 等待后恢复。独立
  trusted `verify`、公网 `.76/.75=200` 七维全 true、动态未知版本 426 与 health 200 均通过；live release
  保持 `a2326618…`。未再次上传、未提审/发布、未创建生产备份或同步服务器 release。
- 历史 `.74@d23a78a` 已由用户在小米 14 按 test-tools 清单确认无异常；该真机证据不能改写为当前
  `.76@a2cdd06` 已真机验证。当前准确结论是：主线已重新向前恢复历史真机验收的不变量，并通过当前
  SHA 的自动化与真实开发者工具回归。
- 后续 docs-only 收口提交 SHA 与体验版源码 SHA 必然不同；docs-only 提交只记录证据，不得描述为
  `.76` 体验版源码，也不触发再次上传或任何 production 操作。

### 留待后续问题组

- 主包 1.5 MiB 提示进入包体积审计；矩阵节点 1445/1506 进入“页面状态、异步链路与列表性能”。
- 既有首次冷构建固定时限波动不能直接作为用户侧性能问题；绑定状态 503 只有再次复现并取得直接
  证据时才重新调查。test-tools Skyline Warning 清理在本轮完成并关闭。

## 普通用户版结论

本轮把诊断重型实现从 App 和重复的通讯录入口中移出，增加一次性的“下次 App 启动首次搜索诊断”，
并把字节估算、序列化耗时、warm resume、profile 开关和截断语义写清。诊断记录仍只在当前 App 会话
内；正式 release 清除一次性标记且不创建诊断槽。统一 transport、鉴权、capability、重试、错误映射
和请求复用保持不变。

同一 Mini 命令连续两次均为 111 files/578 tests/0 skipped。包体相对 clean 基线总包净减 165,694 B，
main 净减 1,524 B（其中 `app.js` 净减 7,977 B），organization 净减 177,993 B。用户已在
`.75@24a847f` 的小米 14 上确认半屏高度、关闭/回弹、内部滚动与固定清除入口四项原生交互通过；
仓库规则禁止代理操作微信开发者工具，因此原生 Console/Network 输出仍未采集。

性能方面，后续证据已推翻“单个孤立样本”：`xmb` 页面会话首搜至少两次出现 9–10 秒服务端主查询，
同一 `xmb` 也曾 331ms 完成，中文姓名和完整拼音保持约 235–240ms。已排除稳定的客户端首次搜索退化，
但首字母查询结构与数据库/服务冷态或资源等待的组合根因仍未确定，当前进入服务端根因分析。

### 上传结果（2026-09-01）

- 用户批准的唯一版本 `0.1.0-p10.20260901.75` 首次直接 SDK 调用虽返回成功，但用户确认平台最新
  仍为 `.74`，因此不把该响应作为有效上传。20:27:38 +08:00 从 exact clean SHA 使用仓库标准
  `pnpm miniprogram:upload-experience` 重传成功；描述 `p10-preupload-diagnostics-24a847f`，AppID
  `wx56a7a21f974fd9af`，production API 为 `hosp.schedule.eylinhome.top`。
- 上传前重新生成 `dist`，HEAD/洁净度、profile、显示标识和本地标记扫描均通过；manifest 精确为
  `be28692545891baf083dda498b4c45587e144d7e6601b4dd62f9d80f5dcf129f`。
- 标准 CLI 官方编译返回 191 code files、上传 ZIP 2,445,701 B；本地 production 包审计为
  5,114,602 B。CLI 完成行再次返回 `.75` 与批准 manifest；平台最新版本显示仍待用户刷新确认。
- `.75` 初始 capability 为 HTTP 426；用户随后单独授权可信 add-only allowlist。20:10:36 +08:00
  追加完成，API/Web 重建，首个 TLS EOF 在内置健康等待中恢复；`.75`/`.73` 公网均为 200 且七维
  全 true，动态未知版本仍为 426，可信 `verify` 通过。
- live release 保持 `a23266182122c6e2fcb5ca5aba5d8857ef781910`；未重建 MySQL、未创建生产备份、
  未同步服务器 release。未调用微信开发者工具、未提审、正式发布或开始阶段 B 优化。
- 用户确认本项目开发版即体验版，不存在额外网页“设为体验版”步骤；后续只核对平台/小程序显示的
  版本，再进入小米 14 数据采集。

### `.75@24a847f` 小米 14 首批启动诊断

- 用户回传 5 条人员模式完成记录，构建字段精确为 `.75@24a847f`；5 个 request ID 均与 production
  API 脱敏完成日志匹配并返回 HTTP 200，服务端完成时间分别为 9,942.9、365.6、405.9、632.6、
  403.9ms，与客户端 Server-Timing 一致。
- 记录按时间倒序展示，真正的页面会话首次搜索是 `#5`：总计 10,016ms、首字节 9,982ms、服务端
  9,942ms、主查询 9,696ms。后续 4 次中位为总计 471ms、首字节 438ms、服务端 404.5ms、主查询
  209.5ms；首次分别约为 21.3/22.8/24.6/46.3 倍。
- 首次主查询占总耗时 96.8%、占服务端 97.5%；计数 184ms、权限 19ms、别名 21ms、数据库连接等待
  1ms，均不是该次长尾主因。服务端外首字节差值 40ms，响应后到下一渲染周期 21ms，诊断序列化
  0ms，客户端转换/卡片/setData 不是瓶颈。
- 一次性启动标记、新 `App.onLaunch`、非 warm resume 和页面会话首次均正确记录。App 启动到搜索确认
  6,878ms，叠加搜索后约 16,894ms 才到下一渲染周期；页面加载到该周期约 14,732ms。这里是 App
  启动诊断，不宣称操作系统进程冷启动。
- API 报告 `cold=false`；`instanceAge=600000ms` 来自客户端 10 分钟安全上限，只能解释为 API 实例
  至少存活 10 分钟，不能解释为恰好 10 分钟，也不能代表数据库缓存已热。
- 当前只有 1 个独立 App 启动后的首次样本，且 5 条均为“完成结果复用否/进行中复用否”；因此证据
  高置信定位到一次服务端 rows/main-query 长尾，但尚不能区分可重复的首次查询问题、查询词选择性或
  数据库/OS 页缓存的一次性预热。下一步先重复 2 个独立启动的同查询首搜，不直接改索引或缓存。

### `.75@24a847f` 小米 14 第二批启动诊断

- 第二批 5 个 request ID 也逐一匹配 production `/employee-directory` HTTP 200，API 完成时间为
  618.4、667.7、164.4、291.2、406.2ms，与报告 Server-Timing 一致；其中 1 条被后续搜索替代，
  服务端仍完成但页面只保留 362B 诊断状态、没有提交旧结果，生命周期隔离符合设计。
- 新 App 启动后的真正首搜是倒序列表 `#5`：总计 685ms、首字节 649ms、服务端 617ms、主查询
  412ms；相比首批异常低 93.2%/93.5%/93.8%/95.8%，10 秒长尾没有复现。服务端外首字节差值
  32ms、响应后到下一渲染周期 21ms、诊断序列化 0ms，客户端与网络口径继续稳定。
- 当前 App 启动到首搜确认 5,949ms，到下一渲染周期约 6,634ms；通讯录页面加载到该周期约 4,590ms。
  首个通讯录页面约在 App 启动后 2,044ms 加载，与首批约 2,162ms 接近，App/页面启动本身没有 10 秒差异。
- `#4` 也是“页面会话第 1 次”，但其 App 启动累计确认时间为 17,863ms，且同一内存报告仍含 `#5`；
  它表示同一 App 运行会话中第二次挂载通讯录，而不是第二次独立 `App.onLaunch`。该页会话首搜同样
  仅 725ms（服务端 667ms、主查询 438ms）。
- 综合两批，目前只有 2 个独立 App 启动首搜样本：10,016ms 与 685ms。高置信结论从“首搜必慢”
  收敛为“一次不可重复的服务端 rows/main-query 长尾”；更像查询/数据库页缓存或偶发资源竞争，尚无
  证据支持客户端改造或立即加索引。再取 1 个独立启动同查询样本后决定停止观察或升级调查。

### `.75@24a847f` 小米 14 第三次独立启动与性能收口

- 第三次报告只有 1 条记录，满足独立运行会话判据：页面会话第 1 次、一次性标记自动开启、新
  `App.onLaunch`、非 warm resume、无完成/进行中复用。request ID 对应 production HTTP 200，API
  日志实测 705.3ms，与报告 705ms 一致。
- 该次 total/TTFB/server/main=799/741/705/505ms；服务端外差值 36ms、响应后到下一渲染周期 44ms、
  诊断序列化 0ms。服务端占总计 88.2%，主查询占总计 63.2%，仍是最大阶段但处于亚秒范围。
- App 启动到搜索确认 6,713ms、到下一渲染周期约 7,512ms；页面加载到该周期约 5,946ms。确认时间
  包含用户操作，不能当作自动首屏启动指标；本次页面约在 App 启动后 1,566ms 加载。
- 三次独立 App 首搜为 10,016/685/799ms，中位 total/TTFB/server/main=799/741/705/505ms；第三次
  相比首批异常低 92.0%/92.6%/92.9%/94.8%。由此排除当前构建存在稳定的客户端首次搜索退化；同时
  确认首批发生过一次服务端 rows/main-query 约 9.7 秒长尾，后续两次独立 App 启动未复现。
- 三次测试集中在十几分钟内，没有覆盖服务端或数据库长时间冷态，不能据此估算长尾发生率，也不能
  确定是查询计划、锁等待、I/O、系统负载、备份/导入任务或其他因素；该长尾未标记为彻底解决。
- 正常首搜约 0.7–0.8 秒，本轮不再优化。正常样本中的精确计数查询约 180–200ms；如以后还要压缩
  正常延迟，应先单独确认页面是否需要精确总数，再另行评估，不能与本次 10 秒长尾混为一谈。
- 保留 total >2,000ms 或 main query >1,500ms 的观察阈值。自然使用再次超限时，按 request ID 调查
  查询计划、锁等待、I/O、系统负载及备份或导入任务；当前不改客户端、SQL、索引、缓存、API 或预热策略。
- 非阻塞待办：诊断中的 `instanceAgeMs` 在 600000ms 封顶时，后续报告应显示 `≥600000ms` 或“已封顶”，
  不能作为精确值；该显示问题不单独发版。

### `.75@24a847f` `xmb` 长尾复现与只读服务端根因分析

- 新证据按用户输入顺序确认：慢 `2b12f7ee…` main/total=9,696/10,016ms；慢
  `125ca48c…` main/server/total=8,932/9,176/9,276ms；快 `23b3bec8…` main/total=331/734ms。
  中文姓名与完整拼音 main 分别 240/235ms，工号为 605ms。`xmb` 已至少两慢一快，旧“单个孤立
  样本、停止调查”结论作废。
- 当前 API 脱敏日志把新慢请求对应到 13:49:22.245–13:49:31.422 UTC 的单次 HTTP 200，把快请求
  对应到 13:51:33.479–13:51:34.016 UTC 的单次 HTTP 200；route/group/API 容器一致。API 容器于
  13:41:30 UTC 重建、MySQL 自 2026-08-26 起持续运行且 restart/OOM 均为 0。旧慢请求也发生在一次
  API/Web 重建约 28 分钟后；`cold=false` 只表示 API 进程 uptime ≥60s，不代表数据库或索引页已热。
- 非数字搜索由同一 rank CASE 处理，没有顶层独立 initials executor；但 alias 表确实生成并查询
  `pinyin_initials`；production 当前发布员工批次存在且仅存在 1 个精确 `xmb` initials alias。精确 alias、
  姓名前缀、拼音前缀、任意包含和 fulltext 都在同一查询中。精确命中只会对当前外层 entry 短路，不能让
  整条查询跳过其他 entry 的模糊判断、相关度排序和分页。
- 本地按生产 builder 生成的非数字 main/count SQL 形状 SHA-256 为 `aac9a31f…a99`/
  `a66ec024…830`；`xmb` 慢/快值、参数类型、过滤和排序相同。MySQL 使用 mysql2 text query，不存在
  PostgreSQL 式 custom/general prepared plan 分歧；历史时点未保存 plan snapshot，因此只能证明当前
  同值计划和归一化 SQL digest 相同，不能声称历史实际计划已逐请求取回。相关列均为
  `utf8mb4_0900_ai_ci`；rank 后稳定排序键为 campus/entry display order 和 entry id，三次 `xmb` 一致。
- production `EXPLAIN FORMAT=TREE` 显示主查询先按 batch 索引读约 1,200 个 employee entry，再对可见
  候选逐行执行 exact/source-prefix/pinyin-prefix/contains 相关子查询并按派生 rank 排序，limit 31。
  rank 同一 CASE 进入过滤、投影和排序路径；contains 只能按 entry 回读 alias 后执行 `INSTR`。
- 同一 MySQL 主查询 digest `da4929ad…159` 累计 117 次，平均/最大 746.4/9,877.4ms，检查
  6,619,675 行、返回 1,045 行、排序扫描 117 次；临时表和磁盘临时表均为 0。聚合 lock time 仅
  98.6ms（平均约 0.84ms/次），不能解释 9 秒。对应 count digest 平均/最大 223.1/472.6ms，平均检查
  约 43.1k 行；count 少了 rank 重复计算和排序，且总在 main 之后执行，因此还会受 main 预热影响。
- MySQL buffer pool 为 128MiB；alias 表数据/索引估计约 41.6/60.9MB，整个数据库工作集更大。全局累计
  buffer 命中率很高，但 statement/wait history-long 未启用，无法把物理读取、I/O 等待或 CPU 竞争回溯到
  三个 request ID。两慢一快的时序和相关随机页访问使冷页/资源等待成为高概率因素，但尚未直接证实。
- 数据库 `max_execution_time=0`、锁等待阈值 50s；客户端成功请求超时 12s，服务端查询层无重试。
  两个慢请求均为单次 HTTP 200，性能摘要也记录近 9.9s 的数据库语句，不符合 10s 重试/超时边界。
  `cache=none` 是硬编码的“无应用结果缓存”标识，不排除 InnoDB buffer pool、OS page cache 或索引页预热。
- 两个慢请求窗口没有 backup 或 directory import；每分钟的 export/duty/notification job 均为空或极短，
  第二个慢请求没有与其重叠，旧慢请求只与约 0.15s notification job 重叠。没有重启/OOM 证据；历史 CPU/
  块设备时序当前不可得（host 未安装/保留 `sar` 历史），故资源竞争不能完全排除。
- 输入侧是 `bindinput` 后静默 500ms 自动搜索，`bindconfirm` 另行确认。未到期 timer 会清理，相同进行中/
  完成查询会复用；但已发出的 `wx.request` 不保留 abort 句柄，新 serial 只阻止旧响应提交页面。
  因而长度 6 与长度 1 记录均是实际服务器请求：分别说明输入中停顿至少 500ms，且当前没有 ASCII/数字
  最小自动搜索长度。第二次 `0468` 若真正进入 search 必定记录为“长度4、工号”，现有证据更像未确认且
  未静默 500ms 就被下一输入取消；缺少输入事件 trace，仍标记尚未确认。定向 controller 44/44 通过。
- 本轮只执行代码/Schema 审计、production 脱敏日志与只读 MySQL 状态/`EXPLAIN`；未执行重查询复现、
  `EXPLAIN ANALYZE`、清缓存、重启、索引/SQL/API/客户端修改、备份、部署或体验版上传。
- 候选 1（推荐先做）：把 production 等价 schema/数据快照放入受控隔离环境，固定 MySQL 8.4/128MiB
  buffer 配置，轮换 `xmb`/中文姓名/完整拼音并分别采集冷/热 `EXPLAIN ANALYZE`、页读取和等待事件。
  风险是快照隐私治理及隔离硬件与 production 不完全等价，但 production 运行风险最低。
- 候选 2：语义等价地把 exact/prefix/contains/fulltext 改成先产生候选 entry/rank、按 entry 取最大 rank，
  再与权限/batch 联结并按原稳定键排序分页；精确 alias 作为索引化候选种子，未命中仍回退。不能直接
  “exact 命中就只返回 exact”，否则会改变当前结果、总数和排序。风险在 rank、去重、count、cursor 语义，
  必须先用生产等价数据做逐结果对照；是否加复合索引只能由改写后的 plan 决定。
- 候选 3（与服务端长尾分开）：确认产品策略后，ASCII/数字改为确认后才搜，或至少禁止单字符自动请求并
  保留单汉字能力；继续严格清理 timer，并评估持有 RequestTask 后的安全 abort。风险是改变实时搜索手感，
  且只能减少无效负载，不能消除一次合法 `xmb` 查询自身的 9–10 秒长尾。

### `.75@24a847f` 小米 14 半屏原生验收

- 用户明确回报四项全部通过：弹层高度约半屏；横条下滑达到阈值可关闭且短拖未达阈值会回弹；
  列表内部滚动不会误关闭弹层；“清除全部筛选”保持固定可见。
- 该结论是当前构建在小米 14 Android 微信体验版上的原生交互证据，不以 Web 黄金图代替，也不外推为
  iOS、全部安卓或全平台兼容。代理受仓库规则限制未采集微信开发者工具 Console/Network 输出。
- 半屏交互验收仍收口；性能结论已由后续 `xmb` 证据重新打开为服务端根因分析，不启动阶段 B 客户端
  优化，不再次上传或操作 allowlist、production、数据库备份与服务器 release。

## 2026-09-01 体验版上传前纠偏审计

- 测试数量：旧报告 561/560 的唯一差异是用户脏主树未提交测试
  `renders member rows without combining wx:else and wx:for on one element`；clean `5fff288f` 不含该项，
  也没有条件注册、环境 skip、生成文件或本任务漏提交测试造成差异。
- 架构：App 仅保留定长会话槽；删除旧 platform bridge 和 organization `search-diagnostics`。
  component/独立 Page 共同引用一个 organization controller 和一个诊断 bridge；报告、复制和截断文案
  只进入 diagnostics 分包。通用 transport 只保留可选观察钩子和通用上下文失效检查。
- 启动诊断：develop/trial 可持久化一次性 schema/armedAt/expiresAt 标记；新的 `App.onLaunch` 立即
  消费，首次 `onShow` 不记 warm，后续恢复记 warm resume。release 清除标记且不启用；记录跨页面但
  不落 storage。
- 指标与隐私：响应/setData 大小由诊断开启时的 `JSON.stringify` 估算，耗时单列，不混入卡片构建；
  setData callback 和 nextTick 分别称“数据提交完成”“下一渲染周期完成”。原始 response、header、
  profile、URL 参数和搜索内容不入仓库或报告。
- 硬上限：request/error/performance/directory 为 20/10/12/20 条，单条 4096 B，复制 24576 B，
  Header 值 4096 字符，request ID 64 个白名单字符。超限值丢弃或安全截断并标记。
- capability/lifecycle：新增尚未初始化、加载失败、等待中卸载、等待中群组变化的组合回归；既有
  无权限零请求、相同请求共享、失败锁释放和旧响应隔离继续通过。transport 仍是最终安全门禁。
- 半屏：外层只按实时 `windowHeight × 50%`；安全区只作内部 padding，`box-sizing`、flex 收缩、
  监听解除、WXS 阈值/回弹和列表滚动边界均有静态或 Node 证据。
- 历史措辞：阶段 A 代码曾提交并推送；当时 production 只同步 release 元数据，API/Web 制品和容器
  未变化。`.72/.73` 为历史上传；纯小程序/文档变更不能通过服务器 release 同步被描述为“部署给体验用户”。
- 操作边界：本轮没有上传、production 部署、生产数据库备份或服务器 release 同步。以后若获准部署，
  rollback candidate 必须从服务器当前 live release 读取。

## 1. 基线边界与工作树

采集开始时 `HEAD=59b1f3c5`，工作台无外层滑动宿主修复已在 `fe12db53` 提交并完成既有发布流程。
以下内容是开始前已存在的用户未提交内容，本轮未覆盖、未暂存、未修复：

- `apps/miniprogram/project.config.json`
- `apps/miniprogram/scripts/group-settings-page.test.mjs`
- `apps/miniprogram/src/subpackages/organization/components/group-settings-panel/index.wxml`
- `.agents/`、Web UI2 草稿、根 `src/`、`runtime/`、工作簿等既有未跟踪内容

因此本报告的包体和自动测试反映“当前工作树”。正式发布比较必须再从指定 clean commit 重测。
阶段 0 的构建只刷新 ignored 的 `apps/miniprogram/dist/`，没有改业务源码。

## 2. 实际读取的 Skill 与可用执行面

### 已成功读取

- `miniprogram-development`：小程序结构、构建、调试/预览和发布边界。
- `previewer`：体验上传前置、结果真实性与失败处理边界；执行面由仓库规则收敛为 Node
  `miniprogram-ci`，没有调用其微信开发者工具路径。
- `wechatide-skill`、`initializer`、`compiler`、`debugger`：此前用于确认环境、编译和
  Console/Network 取证边界；仓库政策继续禁止调用执行面。

当前环境还列出了 `automator`、`project-config`、`cloudbase-operator`、`cloudbase-platform` 等相关
Skills。本项目未使用 CloudBase，也没有自动化微信开发者工具或修改公众平台配置；本轮只加载
`previewer` 的发布规则，并通过仓库 Node `miniprogram-ci` 完成已批准的体验上传。

测试工具批次新增实际读取：`brainstorming`（确认安全方案与影响）、`miniprogram-development` 及变更
安全/调试参考、`frontend-design`（设备体检单视觉方向）、`systematic-debugging`（定位 Storybook
隐藏控件、favicon 404 与状态行数门禁）和 `previewer`（上传授权与失败边界）；体验上传执行面按仓库
规则收敛为 Node `miniprogram-ci`。

### 微信开发者工具和 MCP

- 以下四项是阶段 0 当时的执行面记录，已被本文顶部 2026-09-01 当前 SHA 证据补充；不得当成
  test-tools 收口轮次的现状。
- 阶段 0 时 PATH 中可发现 `wechatide.cmd`，但未执行，也没有把“命令存在”写成“工具已就绪”。
- 阶段 0 会话没有暴露可直接调用的微信小程序/CloudBase MCP 工具，并按当时仓库政策未操作 GUI/CLI。
- 阶段 0 实际使用仓库 Node/TypeScript/Vitest/esbuild/包体脚本；后续上传使用 Node `miniprogram-ci`。

### 工具限制导致的未验证项

本段只记录阶段 0 当时的未验证项：开发者工具编译、Console/Network、页面启动/切换、真实请求数、
白屏、软键盘、原生 Skyline 布局和小米 14 体验版当时均为“当前工具无法测量，暂未验证”。当前
test-tools Console/Skyline/390px 与历史 `.74` 小米 14 证据以本文顶部收口章节为准。

## 3. 技术栈与工程结构

| 项目       | 当前事实                                                              | 证据                                      |
| ---------- | --------------------------------------------------------------------- | ----------------------------------------- |
| 技术栈     | 原生微信小程序；TypeScript、WXML、WXSS、JSON、WXS                     | `apps/miniprogram/package.json`、`src/`   |
| 小程序目录 | `apps/miniprogram`                                                    | `project.config.json`                     |
| 源码目录   | `apps/miniprogram/src/`                                               | `scripts/build-tools.mjs`                 |
| 构建目录   | ignored 的 `apps/miniprogram/dist/`                                   | `miniprogramRoot: "dist/"`                |
| 构建器     | esbuild，CJS/ES2020、压缩、tree-shake；另跑 `tsc --noEmit`            | `scripts/build-tools.mjs`                 |
| renderer   | 全局 WebView（2026-09-19 起为唯一渲染器；此前的 Skyline 配置已删除）  | `src/app.json`、ADR-0007                  |
| 组件框架   | `glass-easel`                                                         | `src/app.json`                            |
| WebView    | 唯一渲染器，不按基础库版本分叉                                        | `src/app.json`、小程序架构文档            |
| 懒加载     | `requiredComponents`                                                  | `src/app.json`                            |
| 导航栏     | 全局 `navigationStyle: "custom"`                                      | `src/app.json`                            |
| tabBar     | 无原生 `app.json.tabBar`；工作台自绘五入口                            | `pages/workbench/index.wxml`              |
| 后端       | 自建 Fastify + MySQL + Drizzle + Zod API                              | 根 README、`apps/api/package.json`        |
| 云开发     | 未发现 `wx.cloud`、`cloudfunctionsRoot` 或 CloudBase envId            | 小程序源码/配置搜索                       |
| 状态       | App `globalData` + Page/Component data + controller；无 Pinia/Redux   | `src/app.ts`、页面 controller             |
| 请求       | 统一 `wx.request`/`wx.downloadFile`；Bearer、401 恢复、幂等和有限重试 | `src/platform/`                           |
| 缓存       | 私有 storage；会话、群组/月度工作台缓存；24h 只读缓存，无离线写队列   | `private-storage.ts`、`workbench-read.ts` |

阶段 0 当时本地配置显示基础库 3.17.1，但含用户未提交变化，因此当时不能作为 clean Git 或实体机
证据。当前收口轮次已由 clean worktree 的临时 private 配置和真实 Console 独立确认基础库 3.17.1。

## 4. 主包、分包与页面

主包 9 页，`app.json.pages` 首项 `pages/identity/index` 是默认启动页：

- identity、profile、workbench、index
- calendar PoC、manual-matrix PoC、gesture probe
- identity/unbind、admin-bind/preview

五个普通分包共 16 页，均未设置 `independent`，因此没有独立分包：

| 分包                       | 页面                                                                            |
| -------------------------- | ------------------------------------------------------------------------------- |
| `subpackages/scheduling`   | manual、backfill                                                                |
| `subpackages/organization` | group-settings、scheduling-config、invite-visitor、platform-accounts、directory |
| `subpackages/workflows`    | leave、swap、duty                                                               |
| `subpackages/insights`     | visitor-access、insights、notifications、exports、notification-settings         |
| `subpackages/diagnostics`  | test-tools（develop/trial；release 失败关闭）                                   |

## 5. 修改前编译、错误和警告基线

| 检查                     | 结果         | 耗时/数量                                     | 说明                                                                                                |
| ------------------------ | ------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm miniprogram:build` | 通过         | 2.60s；268 files                              | production 静态构建；esbuild 配置为 silent，命令未输出 error/warning，但不能推断 DevTools Console=0 |
| Mini TypeScript          | 通过         | 3.57s；0 error                                | `pnpm --filter @schedule/miniprogram typecheck`                                                     |
| Mini 自动测试            | 通过         | Vitest 80.11s；107 files/517 tests；0 failure | `pnpm miniprogram:test`                                                                             |
| Mini 完整静态验证        | 通过并有预警 | 7.10s；3 个预警                               | `pnpm miniprogram:verify`                                                                           |
| 根 workspace TypeScript  | 通过         | 19.48s；10 projects                           | `pnpm typecheck`                                                                                    |
| ESLint                   | 未通过       | 约 30.0s；1 error/0 warning                   | `wx-request-executor.ts:141:9` 的 `prefer-const`；阶段 0 未修复                                     |
| Prettier format check    | 未通过       | 16.30s；387 files                             | 既有全仓格式差异；未运行写格式化                                                                    |
| DevTools Console         | 暂未验证     | error/warning 均无数据                        | 当轮仓库禁止代理调用（2026-09-17 起解禁），尚未测量                                                 |

Mini 静态验证的 3 个预警：

1. 主包超过内部 1.5 MiB 预警线，但未到 1.8 MiB 阻断线或官方 2 MiB 硬限制。
2. manual-matrix PoC 展开宿主 1,445 nodes，目标 `<1000`。
3. `subpackages/scheduling/pages/manual` 展开宿主 1,506 nodes，目标 `<1000`；600 个逻辑格场景目前按 best-effort 记录。

验证还确认 Worklet source/output 为 2/2，构建确定性 manifest 为
`9fb6e50e376c19305618790f9ea9055cdf6bc541ed89c8e5cd66a5d9986003f4`。桌面逻辑测得
matrix ViewModel 171,340 bytes、构建 0.49ms、tap 0.23ms；这些只代表桌面逻辑计时，不能当作小米 14
渲染或点击性能。

## 6. 包体积基线

命令：`pnpm miniprogram:package-audit`，exit 0，1.42s。

| 范围         |     bytes | MiB（约） | 门禁状态         |
| ------------ | --------: | --------: | ---------------- |
| 主包         | 1,636,609 |     1.561 | 内部预警；未阻断 |
| scheduling   |   420,884 |     0.401 | 通过             |
| organization | 1,171,597 |     1.117 | 通过             |
| workflows    |   821,914 |     0.784 | 通过             |
| insights     | 1,056,800 |     1.008 | 通过             |
| 总包         | 5,107,804 |     4.871 | 通过             |

按扩展名聚合：JS 4,356,322 bytes（67 个）、WXML 343,219（55）、WXSS 314,588（58）、JSON
60,159（59）、WXS 26,298（4）、SVG 7,218（26）；产物中没有 PNG/JPG/font 文件。

### 最大的 20 个构建文件

|   # | `dist/` 相对路径                                                |   bytes |
| --: | --------------------------------------------------------------- | ------: |
|   1 | `pages/workbench/index.js`                                      | 201,817 |
|   2 | `subpackages/scheduling/pages/manual/index.js`                  | 185,201 |
|   3 | `subpackages/organization/pages/group-settings/index.js`        | 184,669 |
|   4 | `subpackages/workflows/pages/swap/index.js`                     | 179,511 |
|   5 | `subpackages/workflows/components/workflow-swap-panel/index.js` | 179,152 |
|   6 | `subpackages/workflows/pages/duty/index.js`                     | 176,165 |
|   7 | `subpackages/workflows/pages/leave/index.js`                    | 175,637 |
|   8 | `components/profile-workspace/index.js`                         | 173,568 |
|   9 | `pages/profile/index.js`                                        | 171,325 |
|  10 | `subpackages/organization/pages/directory/index.js`             | 169,054 |
|  11 | `subpackages/organization/components/directory-panel/index.js`  | 168,738 |
|  12 | `subpackages/organization/pages/scheduling-config/index.js`     | 168,138 |
|  13 | `subpackages/scheduling/pages/backfill/index.js`                | 166,207 |
|  14 | `subpackages/insights/pages/notification-settings/index.js`     | 165,159 |
|  15 | `subpackages/insights/pages/notifications/index.js`             | 165,156 |
|  16 | `subpackages/insights/components/notifications-panel/index.js`  | 164,840 |
|  17 | `subpackages/insights/pages/insights/index.js`                  | 161,285 |
|  18 | `subpackages/insights/pages/exports/index.js`                   | 159,470 |
|  19 | `subpackages/organization/pages/invite-visitor/index.js`        | 158,830 |
|  20 | `subpackages/organization/pages/platform-accounts/index.js`     | 155,505 |

精确内容重复扫描只发现很小的 JSON/WXML/WXSS 组，最大单组可节省 1,056 bytes；未发现完全相同的
大型 JS 或图片重复。esbuild metafile 中累计输入贡献最大的是生成的 `calendar-schemas.ts`，跨多个入口
合计 2,579,338 bytesInOutput；这是跨入口重复打包贡献指标，不是一个实际物理文件的大小。是否优化需在
后续专项审计中结合依赖图证明，本阶段不下结论、不修改。

## 7. 测试与验收方式

- Vitest：Mini 唯一全量入口 `vitest run --dir scripts --fileParallelism=false`。
- `miniprogram-simulate`：组件树、props、events、state；不能证明原生视觉或手感。
- `tsc --noEmit`、WXML/WXSS/JSON/source/output、Worklet、页面边界、handler、确定性、包体和静态性能门禁。
- PNG + mask 自有视觉比较器；只有真实截图时才有验收意义。
- 未采用 Minium 或 MiniTest。
- 微信开发者工具由用户人工操作；小米 14 体验版是主真机标准。

## 8. 当前问题清单

### MINI-DIR-001（P1）：筛选可在 facets 未就绪时打开为空，完整选项树长期进入视图状态

- 普通解释：用户点筛选会看到没有任何内容的弹层；数据加载完成后，页面又会把科室和人员两套完整筛选树长期留在视图层，增加传输和渲染负担。
- 技术原因：`handleOpenFilters` 没有 facets 就绪门禁；`syncFilterSections` 在双模式加载后立即生成完整 options 并写入 page data，关闭弹层不释放。
- 位置：`apps/miniprogram/src/subpackages/organization/components/directory-panel/controller.ts`、`index.wxml`。
- 证据：`git log -S`/`git blame` 指向 `1de042b5`/`6b5b30fb`；固定 fixture 初始 `setData` 13,386 B、最大 5,495 B，开弹层 5,560 B，关闭后驻留 72 选项，重复确认新增 1 请求。
- 影响：筛选主流程不可用；双模式完整树和重复请求可能放大低端/繁忙设备卡顿，但真实帧率当前无法测量。
- 修复建议：按已批准的通讯录专项设计拆分逻辑/视图状态、查询键和活动弹层，先红测试后实现。
- 风险：中等；涉及异步竞态、分页复用、滚动恢复和权限上下文，禁止无测试的大范围重构。
- 置信度：高。
- 状态：已实现、自动验证并同步 production release；待小米 14 匹配体验版验证。
- 验证：定向/全量自动测试、固定性能 fixture、Web Storybook 黄金；小米 14 匹配体验版仍需人工验收。

修复后固定 fixture 初始 `setData` 为 6 次/4,053 B、最大 1,206 B，分别是旧版 30.3%/21.9%；
关闭驻留选项和重复确认请求均为 0。首次打开中位数 0.31 ms（旧版 0.30 ms），主体建立 1.49 ms
（旧版 2.61 ms）。Mini 全量 108 files/539 tests、Web 通讯录黄金 10 files/51 tests 通过；原生
Console/Network/帧率与小米 14 仍无当前构建证据，不能据此宣称真机通过。

### MINI-DIR-002（P1）：拨号返回清空结果、筛选头部不可固定且工号数字尾部不可检索

- 普通解释：筛选弹层只能点按钮关闭，清除入口会被滚走；拨号返回后搜索视图消失；完整工号可搜，省略字母前缀或前导零不可搜。
- 技术原因：顶部横条没有手势，清除节点位于 `scroll-view`；`c2a57441` 把每次前台刷新序号纳入通讯录上下文签名，无真实上下文变化也重置运行态；纯数字搜索分支只查电话。
- 位置：Mini `directory-panel` 的 `index.wxml/index.wxss/controller.ts/filter-sheet-drag.wxs`，API `directory-query.ts`，导入 `directory-import-core.ts`。
- 证据：旧实现新增 Mini 场景 5 红、导入 1 红、API 2 红；生产发布批次只读验证 `D0468/d0468/0468/468` 均命中目标各 1 条。
- 影响：拨号主流程丢失用户上下文；长筛选列表清除入口不可达；员工按常用数字尾号检索失败。
- 修复：专用横条 WXS 下拉/回弹且与完成共用关闭路径，固定标题和清除区；前台只后台复核 facets，版本未变零视图写入；用现有工号列/alias 索引支持 3 位以上数字尾部。
- 风险：中等；涉及原生手势、前台生命周期和数字查询排序，但没有新增 API/contracts/迁移，权限、批次、稳定排序和游标条件不变。
- 置信度：高。
- 状态：代码 `7952f1d1` 已推送并完成生产备份/部署；`.71@7952f1d` 已上传并通过 allowlist/full verifier，小米 14 待验证。
- 验证：exact-clean Mini 110 files/554 tests、root 244 files/1,139 tests；MySQL 集成因本机数据库不可用跳过。数据库查询路径中位数 50.12→48.36ms（-3.5%），P95 62.17→57.34ms；端到端 HTTP、原生动画和小米 14 当前工具无法测量。

### MINI-DIR-003（P1）：筛选接近全屏，首次搜索缺少可复制的端到端分段证据

- 普通解释：筛选弹层太高，不利于单手操作；人员第一次搜索慢，但原先只能看到“慢”，不能判断时间花在请求前、网络、服务端、转换还是显示。
- 技术原因：`6b5b30fb` 引入 `92vh/840px` 的近全屏 Sheet；搜索链路只有通用请求摘要，没有搜索确认、上下文等待、卡片、`setData` 回调和下一渲染周期的关联记录。代码审计另确认 controller 在调用已受保护的 transport 前重复等待一次 `organization` capability。
- 位置：Mini `directory-panel` 的 `controller.ts/index.wxml/index.wxss/search-diagnostics.ts`，平台 `client-core-calendar.ts/wx-request-executor.ts/runtime-diagnostics*.ts`，测试工具页与对应 Web 辅助黄金。
- 证据：修改前 production 包 5,213,637 B；筛选 CSS 固定为 `92vh`、最大 840px。代码确认无筛选纯关键词搜索不等待完整 facets，进行中请求和已完成同查询已有会话复用；服务端、真机网络和渲染占比当前无证据。
- 影响：筛选单手体验不佳；没有阶段证据时，任何搜索链路大改、服务端预热或索引修改都有误判风险。
- 修复：按真实 `windowHeight/screenHeight/safeArea` 计算约半屏高度并监听横竖屏变化；保留横条、固定头部/清除、单一滚动区和滚动恢复。测试工具新增默认停止、最多 20 条、可复制 1/10 次的隐私安全诊断；profile 仅在记录中开启。只删除 controller 的一层明确重复能力等待，transport/executor 门禁保留。
- 风险：低到中；诊断只写 App 内存，不改变 API/contracts/数据库/索引/搜索排序/筛选语义。请求 profile 和额外计时在停止记录时关闭。
- 置信度：半屏实现与小米 14 当前构建交互验收高；首次搜索长尾归因中等，按阈值继续被动观察。
- 状态：阶段 A 代码 `73811f1f` 已提交并推送；当时 production 只同步 release 元数据，API/Web 制品和容器没有变化。用户登记 `38.190.176.204` 后，同一 `.72@5fff288` 重试成功并通过正式 allowlist、七维 capability、unknown=426 与公网 full verifier；`.72` 现为历史上传版本。
- 验证：历史阶段 A Mini 110 files/561 tests；production verify/source/package/performance/determinism/CI dry-run、全端 build/typecheck、Web 辅助黄金和 core smoke 通过。后续 `.75@24a847f` 已取得小米 14 半屏四项原生交互通过及三次独立启动诊断；这些结论不外推到其他设备或平台。

### 阶段 0 保留输入

阶段 0 只记录基线，不执行完整静态审计，因此尚未把发现扩展为 P0～P3 问题清单。已知的 lint error、
格式检查失败、主包预警和两个节点数预警保留为下一阶段输入，不在本轮修复，也不据此推断用户实际卡顿。

启动、首页、关键页面、网络竞态、生命周期和交互体验都需要后续按范围取证；拿不到数据时继续标记
“当前工具无法测量，暂未验证”。

## 9. 本轮变更边界

- 新增测试工具分包、构建元数据、环境门禁、只读内存摘要、报告生成、环境矩阵回归与 Web 辅助黄金。
- 旧手势探针未删除；从测试工具“交互检查”进入，同时给旧直达路径增加 release 失败关闭。
- 统一请求函数只增加异常吞掉的摘要调用；重试条件/次数、认证恢复、Header/body、返回、异常和时序不变。
- 既有 App 错误/Promise 错误入口只在 develop/trial 把固定码和 SHA-256 指纹写入有界内存；未新增监听。
- 未新增依赖，未修改 API、contracts、数据库、权限、认证、业务 `setData` 或无关业务页面。
- 未处理既有全仓 lint/format；未调用微信开发者工具；本批体验版已上传，但未提审、未正式发布。
- 实现 checkpoint `18498a8b` 以显式路径提交并推送；既有无关用户内容保持排除。
- 生产备份 `68902f0f-a5eb-4a56-963a-e78829862086` 后按哈希可信复用同步同一 release；完整 verifier 通过。
- `.70` 已原子追加客户端白名单；预热一次 TLS EOF/一次 502 自动恢复，随后 allowlist verify、未知版本 426、七维能力和公网完整 verifier 通过。

## 10. 测试工具批次证据

### 10.1 环境、安全与运行时边界

`git log -S` 和 `git blame` 确认 `712aa4ee` 在 2026-08-28 引入写死的
`testCenterEnabled: true` 和直达旧手势探针。新回归对旧 HEAD 明确红灯，当前环境矩阵如下：

| 环境    | “更多”入口 | 直接测试工具页 | 旧手势探针 | App 诊断仓库 |
| ------- | ---------- | -------------- | ---------- | ------------ |
| develop | 显示       | 允许           | 允许       | 创建         |
| trial   | 显示       | 允许           | 允许       | 创建         |
| release | 隐藏       | 返回工作台     | 返回工作台 | 不创建       |

请求摘要最多 20 条、错误 10 条、性能 12 条，只在 App 内存中存在。没有新增
`onNetworkStatusChange`、`onMemoryWarning` 或其他监听，没有 monkey patch `wx.request`/`setData`。
请求函数继续按原条件执行 capability、401 恢复、GET/幂等写重试、状态返回和异常传播；现有
`wx-json-transport`、遥测、工作台和全量回归保持通过。

诊断分包产物经过额外敏感模式扫描：未发现 Bearer、Authorization 赋值、Cookie/openid/session_key
赋值、11 位手机号、UUID 或凭证模式。页面不读取 storage value；报告仅使用固定构建字段、设备/屏幕、
脱敏路由、耗时/状态、错误指纹和用户结构化勾选。

### 10.2 修改前后包体

同一用户工作树、production profile、同一包体脚本结果：

| 范围         | 修改前 bytes | 修改后 bytes | 变化 bytes | 结果                          |
| ------------ | -----------: | -----------: | ---------: | ----------------------------- |
| 主包         |    1,637,688 |    1,658,098 |    +20,410 | 保留既有 1.5 MiB 预警，未阻断 |
| scheduling   |      420,884 |      422,480 |     +1,596 | 通过                          |
| organization |    1,197,103 |    1,201,891 |     +4,788 | 通过                          |
| workflows    |      821,914 |      825,106 |     +3,192 | 通过                          |
| insights     |    1,056,800 |    1,061,589 |     +4,789 | 通过                          |
| diagnostics  |            0 |       35,710 |    +35,710 | 新增非首屏普通分包            |
| 总包         |    5,134,389 |    5,204,874 |    +70,485 | 通过                          |

主包只保留环境门禁、App 有界仓库和极小调用桥；报告格式化、设备卡片和交互清单在 diagnostics
分包。没有把旧手势探针迁移或复制进新分包，因此避免重复其 Worklet/WXS 产物。
最终上传追踪标签写入后的 clean dist 为 main 1,658,565、scheduling 422,516、organization
1,201,939、workflows 825,178、insights 1,061,697、diagnostics 35,728、total 5,205,623 B；
相对同口径复测多出的 749 B 仅是版本、提交和上传说明元数据。

### 10.3 自动验证与视觉辅助

| 检查                                                          | 结果                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------- |
| 定向安全/环境/请求/工作台/手势/构建                           | 8 files / 65 tests 通过                                             |
| Mini 全量                                                     | 109 files / 548 tests 通过                                          |
| 根测试                                                        | 243 files / 1,137 tests 通过；37 files / 355 tests 无数据库环境跳过 |
| 全端 typecheck/build                                          | 通过                                                                |
| Mini verify/source/performance/package/determinism/CI dry-run | 通过；clean 2/2 Worklet；总包 5,204,815 B                           |
| Storybook build 与黄金回归                                    | 通过；390/320/大字号无横向溢出，页面内按钮均 ≥44px                  |
| 任务 ESLint/Prettier                                          | 通过；既有 `prefer-const` 按用户要求不修改                          |
| `pnpm smoke:check-core`                                       | 通过；未涉及 Web 核心链路                                           |

390/320/大字号截图保存在 ignored `runtime/audit/test-tools-golden/`。首次视觉脚本误把 Storybook
注入的 0px 隐藏控件当成页面按钮，并记录 Storybook 外壳 `/favicon.ico` 404；限定到页面根节点并保留
favicon 证据后复测，实际页面 6 个按钮均 ≥44px、页面错误为 0。该黄金只能证明 Web 辅助布局与文案，
不能证明 WXML/WXSS、Skyline、微信客户端或小米 14 真机表现。

### 10.4 未验证与人工证据

本段是 `.70@18498a8` 当时的边界记录：当轮 DevTools/Console/原生截图尚未验证。其后
`.74@d23a78a` 已由用户完成小米 14 test-tools 验收；当前 `.76@a2cdd06` 已完成自动化与真实
DevTools 回归但未被描述为当前 SHA 真机通过。各 SHA 的证据不得互换。

后续唯一建议任务见 `docs/audit/STATUS.md`。

## 11. EXP-UX-001 体验版反馈批次

### 11.1 范围、证据和先红后绿

本批基于 fetch 后的 `origin/main@07decdbbf8bd4eaf7c34077392aea3b1fbc4eac2`，在独立
`codex/fix-exp-ux-001` worktree 执行；不重跑阶段 0，不执行 `MINI-G1-004`，不处理日期选择器、
事件记录或全局图标重构。用户提供的五张小米 14 体验版截图作为问题证据：#1 是内嵌换班 sheet
被底栏遮挡，#2 是同一空下拉再次点击仍保持打开，#3 是通讯录筛选 sheet 的正常交互参考，#4
是请假直达页遗留底栏，#5 是加扣班直达页遗留底栏。截图内当前构建 SHA、trial、renderer、基础库、
微信版本和构建时间无法由当前工具读取，因此不能把截图写成当前修复 tip 的真机验收结论。

业务源码修改前新增 `apps/miniprogram/scripts/exp-ux-001.test.mjs`。在旧实现上实际得到 7 项红灯：
同实例 selector/空 selector/A-B 复点 toggle、Page unload 清理、共享 sheet 注册、旧导航、P 标签；
共享 WXS 的拖动阈值合同 1 项先通过。修复后定向 EXP 合同为 9 tests passed，连同受影响的 host、
生命周期、P7、请假、加扣班、换班测试为 52 tests passed；Mini 全量为 114 files / 621 tests passed。

### 11.2 换班 sheet 根因与前后层级

截图 #1 的根因是多因素组合，而不是单纯缺一个大 `z-index`：旧换班 panel 的 `sheet-layer` 是组件
局部 `position:absolute; z-index:40; inset:0`，其 panel 受 workflow/workbench 局部高度和 overflow
约束；首页 `bottom-nav` 是页面级 fixed 层，使用 `--ui-z-index-navigation`（当前为 50）。旧 request/
admin 操作区还放在正文 `scroll-view` 内，所以导航覆盖了内容/按钮后，用户无法靠正文继续滚到被遮住区域。
旧实现和相关引入点由 `git log -S`/`git blame` 定位到 `80ddadf0`（native request sheet）与
`bc32a4f1`（P7 panel bottom-nav / picker open path）。

修复后的 request、管理员直换、撤销三种换班弹层均复用既有 `components/ui/ui-sheet`：

- `ui-sheet__layer` 为 `position:fixed; z-index:400`，高于仍由真正首页 Tab 使用的 z50 导航；不改导航层级，
  也不改变首页 Tab。
- panel 使用既有 `height:78vh; max-height:660px`，顶部约在可用视口四分之一附近，整体约占四分之三；
  content 使用 `padding-bottom:calc(16px + env(safe-area-inset-bottom))`，同时保留 footer 与设备底部
  安全区的点击空间。
- handle/header 位于共享 drag region；标题和完成/关闭入口不进入正文滚动。request/admin 的
  `workflow-sheet-scroll` 为 `min-height:0; flex:1`，preview/冲突留在正文，操作按钮移到其后的
  `workflow-sheet-footer`（`flex:none`），因此按钮不会随正文滚走或被底栏覆盖。撤销原因正文与确认按钮
  也分离到同一 footer。
- 共享 `drag-dismiss.wxs` 仍只接收顶部 drag region：横向/非向下拖动不关闭，短拖或 cancel 回弹；
  距离阈值为 96px、快速滑动阈值为 28px / 0.65 velocity，轴向起判 8px、纵横比 1.2，关闭只调用一次。
  忙碌提交/撤销时关闭手势禁用，完成、取消、遮罩和业务忙碌保护的既有语义保留。

这些是静态源码、WXS 单测和构建验证结论；弹窗触摸手感、正文/下拉内部滚动与 Xiaomi 14 safe-area 仍需
下一版实体设备验证。

### 11.3 workflow picker 审查与统一合同

共用实现为 `subpackages/workflows/components/workflow-picker/index.{ts,wxml,wxss}`，调用页面/面板为：

- `workflow-leave-panel`：请假类型、日期、审批策略等 picker；
- `workflow-swap-panel`：月份、我的班次、目标成员/班次及管理员直换字段；
- `workflow-duty-panel`：月份、成员、班次及策略字段。

三者均使用同一个 `workflow-picker`，没有页面自复制的 custom select/combobox。workbench 自己的角色/
班次/成员筛选是独立页面壳层 dropdown，已有字段互斥和外部点击关闭；原生 `<picker>` 仍仅用于既有
排班/组织/导出页面，不共享本次 workflow picker 的 handler，故不扩大修改。

旧 `handleOpen` 只关闭其他实例后继续进入打开分支，缺少 `this.data.open` 分支；`git log -S`/`git blame`
确认该路径来自 `bc32a4f1`。现改为已打开时只执行一次 `closePicker` 并立即返回；未打开时仍先关闭同作用域其他
实例、只发一次 `pickerrequestopen`、保留上下展开计算；选项选择、外部点击、sheet 关闭、context dispose
和 Page unload 都关闭并清理 timer/wheel generation。空选项也经过同一 toggle，因此满足关闭→打开、复点→关闭、
A→B、选择后关闭、卸载清理和同作用域单层合同。

### 11.4 二级页面旧导航源码删除

静态审查发现完全相同根因的旧 `<view class="bottom-nav">` 只存在于三个 workflow panel；真正的
`pages/workbench` 首页导航不是本批删除对象。为保持同一壳层根因闭环，以下三页一并做低风险清理：

- `workflow-leave-panel/index.wxml`：删除日历/请假/换班/加扣班/更多五项旧导航节点；
  `controller.ts` 删除 `handleUnavailable`、`handleSwapNav`、`handleDutyNav`。
- `workflow-swap-panel/index.wxml`：删除同一五项旧导航节点；`controller.ts` 删除
  `handleUnavailable`、`handleLeaveNav`、`handleDutyNav`。
- `workflow-duty-panel/index.wxml`：删除同一五项旧导航节点；`controller.ts` 删除
  `handleUnavailable`、`handleLeaveNav`、`handleSwapNav` 及其仅供跳转的 `navigateWorkflowPage` 辅助函数。

`workflow-leave-panel/index.wxss` 中旧 `.bottom-nav`、`.bottom-nav-item`、active/disabled/compact 样式
及三份共用旧导航样式已删除；swap/duty 的同名覆盖也删除。三个 panel 的内容底部由旧的
`calc(64px + env(safe-area-inset-bottom))` 改为必要的 `calc(16px + env(safe-area-inset-bottom))`；
嵌入态 20px 保留为 panel 内部安全间距。controller 中仍为 64px 的 `pageScrollStyle`/header height
只计算顶部自定义 header，不是底部导航占位，路由和 `handleBack` 未动。

三个 direct Page JSON 原本就只有真实的 `workflow-picker` usingComponent，没有导航专用 usingComponent；
删除后仍通过 `/subpackages/workflows/pages/{leave,swap,duty}/index` 的 `Page(createWorkflowPageDefinition(...))`
打开，左上角返回和系统侧滑返回保留。源码只读审查未发现其他非 Tab 页面挂载完全相同的 `.bottom-nav`；
workbench 的真正首页 Tab 保留。共享 web icon assets 仍被首页使用，未错误删除。

### 11.5 P… 标签来源、删除和包体证据

标签真实来源是模板静态 `<text class="phase-chip">P5/P7/P8/P9</text>`，不是 build variable、debug
状态、公共调试组件或运行态字段。共定位 13 个节点：scheduling P5×2、workflow P7×3、organization
P8×4、insights P9×4。对应 standalone/合并 badge 的 `.phase-chip` 样式也从源码移除；导出卡片原本
复用该 class 的真实 `CSV` 格式徽标改为 `format-chip`，其业务显示保留。

最终源码搜索 `rg 'phase-chip' apps/miniprogram/src` 无结果；production build 后搜索 `dist` 也没有
`phase-chip` 或这些右上角 P5/P7/P8/P9 标签。`src/platform/build-info.ts`、测试工具
`buildRows[0].value`、编译 SHA/版本/profile/time metadata 和 P1 诊断页左侧说明均保留；没有把内部版本追踪
信息改成用户可见 phase tag，也没有用透明/移屏/恒 false 隐藏。

同一 production profile、同一 package-audit 口径的真实结果：

| 范围 | 修改前 bytes | 修改后 bytes | 变化 |
| --- | ---: | ---: | ---: |
| main | 1,677,999 | 1,677,999 | 0 |
| subpackages/scheduling | 425,917 | 425,318 | -599 |
| subpackages/organization | 1,054,228 | 1,053,334 | -894 |
| subpackages/workflows | 839,488 | 832,966 | -6,522 |
| subpackages/insights | 1,071,963 | 1,071,781 | -182 |
| subpackages/diagnostics | 52,021 | 52,021 | 0 |
| total | 5,121,616 | 5,113,419 | **-8,197** |

`pnpm miniprogram:verify` 同样报告 `packageBytes=5113419`；manifest 含每次构建时间、会随 verify 重新生成，
不作为稳定包体指标。既有主包 1.5 MiB warning 和矩阵 1445/1505 warning 保持原类别，未扩大本轮审计。
包体确实减少 8,197 bytes；不宣称额外清理共享导航 asset 或必然
减少更多。

### 11.6 验证边界和下一版最小真机步骤

已完成的自动化层级包括 EXP 定向合同、bottom-sheet/ui-sheet、workflow picker、workflow page/controller/
lifecycle、P7 相关测试、Mini 全量、Mini TypeScript、production build、`miniprogram:verify`、source audit、
包体审计、根仓库 TypeScript、ESLint、全仓 Prettier、`pnpm test` 和 `git diff --check`；微信开发者工具 GUI/CLI
按当时仓库政策未调用（2026-09-17 起该禁令解除，见 ADR-0006）。`pnpm smoke:browser` 已实际运行，但第一次因 5173 未监听失败；按正式启动方式重试时该
worktree 缺少本地 `.env`，API 无法启动，未进入产品断言，端口也已确认无残留；该环境结果不替代 production
verifier。

### 11.7 体验上传、production release 和 allowlist（2026-09-02）

- 最终 production 源码 tip 为 `3897581e7a8d5734ef5910e2dd8854a92c246062`。由于生产 live release
  `50ac2d07a3412c6d76a3494b1150868276f4781c` 来自另一条已部署历史且数据库已经是 schema 53，将该 production
  父线合入 EXP tip；这样保留目录查询能力，并使 `rollbackCandidate=50ac2d07` 合法。最终 ECS manifest 的
  schema 范围为 52..53，应用/控制面/schema/retained archive 哈希与当前生产一致，因此采用 trusted reuse，未
  迁移数据库、未重建 API/Web 容器。
- 发布前通过可信备份 job 创建生产加密备份：`bd5f74d6-4b06-4330-878b-9c1f87c6ee9f`，daily、55 表、
  206,133 行、91,326,356B；reuse 前后及正式域名 full verifier 均通过，当前 production release 为上述
  `3897581e`。
- `0.1.0-p10.20260902.80` 从同一 production profile、同一源码 tip 的 clean worktree 经官方 Node
  `miniprogram-ci` 上传成功：191 code files、ZIP `2,451,857B`、upload manifest
  `a0b6a3ce4ed762f6151932ebbf83f74cdfa9dead63dee398b50b380eeae4deaf`。首次代理/直连均因 TUN/IPv6 出口被
  微信 `-10008 invalid ip` 拒绝；未成版、未改 allowlist。最终仅在进程级把 `servicewechat.com` 绑定到真实
  IPv4 后成功，未修改 hosts、VPN 或系统配置。
- 使用正式域名、`aliyun_schedule` 私钥和 `StrictHostKeyChecking=yes` 执行可信
  `schedule-client-version-allowlist ensure`；`.80` 已追加并通过 API/Web 健康、七维 capability、legacy 和
  动态未知版本 HTTP 426 探针，随后 `verify` 与 `ECS_PUBLIC_IP=120.77.220.79` full verifier 通过。临时远端
  manifest 已删除。
- 以上是体验上传与生产服务器部署证据，不是微信提审或小程序正式发布；小米 14 真机触摸、安全区、内部滚动、
  系统返回和 Skyline 体验仍待用户用 `.80` 人工复核。

下一版 Xiaomi 14 最小验收：

1. 用最终 commit 的 production/trial 构建（当次明确授权后）打开首页第三个“换班”，确认 sheet 顶部约四分之一、
   footer/完成可点击、正文能独立上下滚动，内容和按钮不进入底部导航/安全区。
2. 从把手短拖/cancel 后确认平滑回弹，达到距离或速度阈值只关闭一次；从正文、picker 列表上下滑动不关闭。
3. 逐一验证“我的班次”等选择器复点关闭、A→B 切换、暂无可选项复点关闭、选项选择后关闭和 sheet 关闭后不残留。
4. 从“更多”进入请假、加扣班，确认无旧底栏，左上角返回和系统侧滑返回正常，正文延伸到安全区。
5. 抽查所有页面右上角不再出现 P…；测试工具的内部 build/version 诊断仍可用但不在页面右上角渲染 phase tag。

这五步是下一版实体设备人工验收清单，不把当前 Node/静态构建结果写成真机手势已通过。

## 12. EXP-UX-002 请假与加扣班弹窗外壳续修

### 12.1 范围、证据和旧实现红灯

本批从 fetch 后的 `origin/main@359966f7240d2f557b24dd0c1ac61979d6bb829` 建立独立
`codex/fix-exp-ux-002` worktree，承接 #4 请假、#5 加扣班两张 Xiaomi 14 体验版截图中仍未闭合的弹窗
问题。截图构建 SHA、trial、renderer、基础库、微信版本和构建时间当前工具无法读取，因此仍只作为反馈
现象证据，不写成当前修复 tip 的实体设备验收。

修改业务源码前先把 `apps/miniprogram/scripts/exp-ux-002.test.mjs` 接入标准 `--dir scripts` 入口，并在
旧源码上运行：4 个合同全部失败。失败分别证明请假/加扣班没有注册或使用 `ui-sheet`、直达 Page manifest
没有声明 include 所需的 `ui-sheet`、表单缺少共享 scroll/footer 分离，以及工作流共享 sheet 布局未覆盖旧
本地实现。修复后该合同 4/4 通过；连同既有 P7、ui-sheet、直达页合同的定向运行是 5 files / 33 tests
passed，`pnpm miniprogram:test` 为 115 files / 625 tests passed。

### 12.2 #4/#5 根因与修复后的层级、可视高度和手势

两张截图的根因不是业务 controller 或路由，而是请假和加扣班 direct Page include 的五个弹窗仍各自落在
panel 内的旧本地外壳：`sheet-layer` 为组件局部 `position:absolute; z-index:40`，请假新建表单使用
`height:auto; max-height:78vh`、审批使用 `height:88%`，操作按钮又放在正文 scroll-view 内；加扣班撤销
还没有共享滚动区和顶部拖动区。该层级既受页面容器/overflow 影响，也无法保证脱离首页导航和 Xiaomi 14
底部安全区；旧手势没有进入共享 `drag-dismiss.wxs`。`git log -S`/`git blame` 将旧请假表单定位到
`9fae3869`，旧工作流表单路径定位到 `80ddadf0`/`bc32a4f1`；上一批 `3b1cbd1b` 只迁移了内嵌换班，
没有修改这五个 direct Page 业务弹窗。

本批请假新建、请假审批、加扣班发起、管理员直达、加扣班撤销全部改为已有 `components/ui/ui-sheet` 的
slot 内容，没有复制新组件或改 API/controller 业务语义：

- 修复前是局部 absolute/z40，与页面级底栏竞争；修复后统一为 `ui-sheet__layer` fixed/z400，高于首页
  Tab 导航 z50，也不需要任意增大导航 z-index。
- 修复前高度按内容或 88% 变化，按钮可能随正文滚动；修复后统一 `height:78vh; max-height:660px`，
  顶部约在可用高度四分之一，面板约占四分之三。
- 修复前正文和操作区混在一个 scroll-view；修复后正文是 `workflow-sheet-scroll`（`min-height:0;
  flex:1`），提交/审批/撤销按钮在独立 `workflow-sheet-footer`（`flex:none`）中，footer 始终在正文
  下方并位于 `calc(16px + env(safe-area-inset-bottom))` 点击空间之上。
- 标题、完成/关闭和把手都在共享顶部 drag region；正文、workflow picker 列表和 footer 不接管关闭手势。
  共享 WXS 保持 96px 位移，或至少 28px 且速度 0.65 的快速下滑阈值；短拖、向上/横向拖动和 cancel 回弹，
  busy 状态由 `swipe-dismiss="{{!busy}}"` 禁止关闭。现有完成、关闭、遮罩和业务 busy guard 未改。

三个 direct Page JSON（leave/swap/duty）均显式注册 `ui-sheet`；swap 仅作 include manifest 对齐，换班业务
模板不变。既有 workflow picker 与 controller 生命周期保持原路径。源码只读审查中仍可见通讯录筛选的独立
`directory-panel` sheet 类名，它是截图 #3 的业务参考，不与本批五个 workflow modal 共用实现，故未扩大迁移。

### 12.3 自动验证、包体和真机边界

当前修复 tip 的实际门禁结果：

- `pnpm miniprogram:build`：production 276 files written；`pnpm miniprogram:verify` 通过，
  `packageBytes=5,109,717`，source/output worklets `2/2`。主包 `1,677,998B` warning 和矩阵
  `1445/1505` warning 均为已有类别，没有新增 warning 类别。
- 同一 production package-audit 口径相对上一批 clean `5,113,419B` 为 `5,109,717B`，实际少
  `3,702B`；其中 workflows 从 `832,966B` 到 `829,265B`，少 `3,701B`。这是本次实际测量结果，
  不是对未来构建的包体承诺；build manifest 的时间字段仍不作为稳定 hash 指标。
- Mini TypeScript、Mini 全量、source audit、全仓 Prettier、ESLint、`git diff --check` 和
  `pnpm smoke:check-core` 均通过。标准入口已自动发现 `exp-ux-002.test.mjs`。
- 这些证据来自源码静态检查、Node 自动化、WXS 合同和 production build；按仓库政策未调用微信开发者工具，
  未上传体验版，未部署 production，不能替代 Xiaomi 14 的真实触摸、Skyline 渲染和底部安全区结果。

下一版 Xiaomi 14 最小验收只针对本批：从“更多”分别进入请假和加扣班，打开新建/发起、审批/管理员直达及撤销
弹窗；确认顶部约四分之一、footer/关闭按钮不被底栏或安全区遮挡，长正文可独立滚动；从把手短拖和 cancel
确认平滑回弹，达到阈值只关闭一次，正文或 picker 内滑动不误关；busy 时不能下滑关闭；最后确认左上角返回和
系统侧滑返回仍正常。这些步骤保持“待用户复核”，不把自动化通过写成真机手势通过。

## 13. EXP-ICON-004 Web/小程序图标同源审计（2026-09-03）

本批从最新 `origin/main@8e6a4a320a69fee9f1ca0471d8f9b140e3d4dd39` 建立独立 worktree，审查了 Web
`WorkbenchNavIcon`、`LucideMinimalActionIcon`、TDesign 直引用、CSS/JS 动效、PWA 图标，以及小程序
工作台、顶部/底部导航、更多、通讯录、日历、事件、工作流、导出、通知、访客、身份和页面返回控件。
未发现生产 sprite 或图标字体；发现多份 `web-*.svg`、CSS 手绘 bar/person/chevron、文字 `×/‹/›`
和语义错配，按 P1/P2/P3 记录于 `docs/audit/exp-icon-004-icon-parity-audit.md`。

修复新增 `packages/ui-icons`：catalog 保存真实 Web/TDesign path、linecap/join、来源/许可证和
content hash；motion 保存 duration/delay/easing/iteration/direction/fill/reduced-motion；Web 经
`SharedIcon` 渲染，小程序生成 44 个 `ui-*.svg` 并使用 wrapper/part asset 适配外部 image 限制。
底部导航、顶部 bell/profile、更多每一行、通讯录按钮、筛选/关闭/下拉、日历/事件/身份等旧资源引用已收敛，
26 个确认无引用的旧 `web-*.svg` 已删除；没有改变业务接口、权限、路由或数据流。

B1 的实际证据包括失败先行 parity contract 4 项红灯后 4/4 绿、Mini 全量 119 files/646 tests、Web
定向 34 tests、Mini/Web TypeScript、Web build、Mini production build/verify、source/package/performance/
determinism、Prettier、ESLint；候选 packageBytes `5,168,783`，相对基线 `5,151,893` 增加 `16,890B`
（约 0.33%）。这些均为静态/Node 证据；`pnpm smoke:browser` 因本地 API 3000 未运行停留登录页，未写成浏览器通过。
本轮未调用微信开发者工具。用户确认后，`1ffab10c` 已由 managed exact-clean release worktree 以 production profile
上传体验版 `0.1.0-p10.20260903.81`（描述 `exp-icon-004-b1-1ffab10`、196 code files、ZIP `2,486,095 B`、
local upload manifest `a68c1706742b26fb5ac9cd0572793423003c4c837fd2590aab52ac3bcf804eb6`）。首次代理/TUN IPv6
出口被微信 `-10008 invalid ip` 拒绝，随后用既有进程级 IPv4 DNS 兼容脚本重试成功；上传 IP 白名单路径可用。
服务器端随后按用户授权执行可信 client-version allowlist `ensure`；目标版本已存在并通过验证，未重建容器，随后独立 `verify` 与完整
ECS verifier 通过（公网 IP 主动探测因未设置 `ECS_PUBLIC_IP` 跳过）。这不是本批代码的 Git/ECS 部署；未提交审核、未正式发布、未部署
本批代码，体验版和 Xiaomi 14 复核门禁与清单见专门审计报告和 `docs/audit/STATUS.md`。

## 14. EXP-ICON-004-B1.1 动效真机反馈修复（2026-09-03）

用户报告 `.81` 的日历动效和通讯录人员模式按钮与 Web 不一致。`git log -S`/`git blame` 与静态比对确认：
日历 B1 仍保留 Mini 私有 420ms 点击弹跳，并用 `scaleX(.35)` 模拟 Web dash draw；人员 motion 的
520ms/easing/位移/目的状态触发已经一致，差异是 Mini 生成资产 stroke 2（Web 1.8）和未选中色
`#6B7785`（Web `#586678`）。

B1.1 没有修改 path 或业务状态：日历新增由相同 `calendar-base`/`calendar-check` 生成的 secondary 资产，
删除私有点击状态和几何缩放，只保留 active-only 1800ms canonical opacity 兼容循环；人员资产经同一 manifest
以 1.8 stroke 生成，Web/Mini 样式及生成器共同消费 `directoryModeInactive #586678` token。外链 SVG
内部 dashoffset 仍是平台限制，不以 Canvas、逐帧 `setData` 或页面私有 SVG 绕过。

新契约在旧实现上 `3 failed / 1 passed`，修复后 4/4；Mini 定向 38/38、最终全量 120 files/650 tests，
Web/token 定向 42/42，共享包/Web/Mini typecheck、Web build、Mini production build/source/package/
performance/determinism/verify、format/lint 与 `smoke:check-core` 均通过。production package 为
`5,169,730 B`、main `1,731,703 B`，相对 B1 只增加 `947 B / 915 B`；本批 SVG 源资产净增 863 B。
一次与 Web build 并行的 Mini 全量运行出现 5 个构建型测试默认 5 秒超时；延长超时证明断言通过，缓存预热后
按原命令串行重跑 120/650 全绿，未修改无关测试时限。

本批未运行微信开发者工具、未上传新体验版、未连接或部署 production。下一候选必须重新取得精确上传批准，
并在 Xiaomi 14 核对日历颜色/循环/重复点击滚动复位、人员 1.8 线宽/颜色/520ms destination-only 动效与 reduced-motion。

## 15. 2026-09-15 测试工具真实读取 Skyline 渲染引擎版本

用户要求消除“更多 → 测试工具”里“Skyline 版本：当前微信版本不支持单独读取”的硬编码。核对官方文档后确认：微信自
基础库 2.26.2 起提供 `wx.getSkylineInfo`，返回 `isSupported`、`version`（形如 `1.4.22`）与 `reason`（合法值
`client not supported`、`baselib not supported`、`a-b test not enabled`、`SwitchRender option set to webview`），
审计主计划 §8B 本已要求“Skyline 支持与版本（API 支持时）”。原实现的“没有可靠 API”理由不成立。

改动只在测试工具页读取与对应契约测试内：`isSupported` 映射上述官方原因文案，`reason` 未识别时只写“不支持（原因未识别）”，
`version` 显示真实版本号；缺少 API、`fail` 回调或 500 ms 超时统一失败关闭为“当前微信版本不支持读取”，不猜测、不阻塞页面
（与网络类型并行读取）。未改 WXML/WXSS、页面配置、渲染器契约或业务语义，也未新增依赖。

证据：基线 `4179f05a`，独占 general-4 依赖复用、无安装。新契约先失败后通过：RED 2 失败/17 通过，GREEN 19/19；Mini 全量
1184 通过/16 跳过；Mini production verify 通过（包体 `4,580,887 B`、Worklet 2/2、Manifest `7400f685…c407`，保留既有
主包与矩阵内部预警）；`format:check`、受影响文件 prettier/eslint、Mini typecheck 与 `smoke:check-core` 通过。

2026-09-16 用户授权上传体验版并 add-only 放行后，原检查点 `c7a96a0b` 按体验版累计血缘要求整合到当时最新 tag
`145@6e31eed8` 上形成候选；未改动、未覆盖并行线的任何更新。候选定向 22/22、Mini 完整 174 文件 1213 项通过/16 跳过、
typecheck 通过；两处继承门禁失败仍存在且与本次改动无关：`pnpm icon:parity:check` 的 `generated manifest and Mini SVG
directory are not bidirectionally closed`（`ui-loading-primary/muted.svg` 由并行线 `70c51353` 加入却未进入
`packages/ui-icons` canonical manifest，在并行线 tip `09e63980` 与本候选均复现）与 `pnpm miniprogram:verify` 的手排矩阵
`1507>1506` no-growth 上限。本轮不改动并行线的图标系统与手排预算，按用户指示继续交付并在交付记录中标注归属。

本批未操作微信开发者工具；“Skyline 版本”字段的真实取值仍属“当前工具无法测量”，需要小米 14 体验版人工复核。


## 2026-09-20 数据缓存与服务器专项

用户批准联系人持久缓存与推送优先同步。本轮 LOAD-01–10 发现、修复、基线、测试与边界见 [专项报告](loading-cache-server-20260920.md)。服务器目前无重复业务容器或重启；Mini 改动保留现有 WebView 布局。原生小米 14 验收待新体验版同构建证据。

## 2026-09-29：工作流与统计统一整改

本轮依据用户批准方案处理LS-01–04，请假硬条件、禁排恢复、有效事件统计及三端界面已实现；引入点、具体证据与风险记录见[轮次报告](leave-statistics-20260929.md)。验证分层为Node、本地MySQL、浏览器几何/冒烟及Agent开发者工具；小米14同构建和生产验证未完成，不声称跨平台通过。当前阶段与唯一下一任务以[STATUS](STATUS.md)为准。

## 2026-09-30：日历列表切换开销（CAL-LIST-01–03）

已定位首页/匿名访客三月人员节点与隐藏视图建模，最小修复为共用屏幕范围内容补齐和按当前模式建模。Node合成护士首次节点24059→3899，医生3899→1127；全量Mini1328通过/23跳过，production verify/包体/预算/确定性通过。开发者工具只取得部分合成结构，手机切换时间与小米14无感体验暂未验证。引入点、风险、先红后绿、包体取舍及版本交付见[轮次记录](calendar-list-switch-20260930.md)，当前唯一下一任务见[STATUS](STATUS.md)。

## 2026-10-01：列表末尾留白与首搜等待边界

CAL-FOOTER-001：共享滚动内容漏掉尾部padding，导致成员/访客末卡贴导航；8个桌面CSS场景先0px红灯、补丁后8px通过，保持原导航/安全区及列表行为。DIR-COLD-001：用户采用拼音/数字键盘确认，已排除500ms汉字自动输入等待和facets前置等待；当前生产/手机分段待数据，不增加全库预加载或推测性SQL/缓存。两页Agent工具WXSS编译通过，修改后实体视觉和首搜提速暂未验证。引入点、基线、风险和后续证据见[轮次报告](calendar-footer-directory-first-search-20261001.md)，当前唯一下一任务见[STATUS](STATUS.md)。

## 2026-10-01：护士列表节点与电话绘制（CAL-06–09）

用户确认`.226@67d2fff`首次及重复切换卡顿。两页共用整卡等高占位、三月首屏准备与本次建模同日班种状态复用；电话沿用生成SVG，经构建内嵌WXSS绘制，操作/几何不变。Node护士3899→943节点、首次访客128331→51731B；7项新回归先红后绿，完整Mini1351通过/23跳过与根verify、production verify/预算/确定性/干跑通过。20组桌面CSS几何/像素差0、两页Agent WXML/WXSS编译通过；当前构建原生运行与小米14无感仍暂未验证。引入点、风险、回退与候选交付见[轮次报告](calendar-list-response-20261001.md)，唯一下一任务见[STATUS](STATUS.md)。

交付45863f70已推送、`.227@45863f7`Node上传并按当次授权只增放行；原117全保留，总118，独立及完整生产验证通过。干净同口径总包+727B，构建1827ms。仅配置控制重建API/Web、MySQL未变，无应用部署或迁移/备份；当前待同构建手机复核，不写无感或验收通过。

2026-10-01用户在`.227@45863f7`交付后确认“切换已较前流畅，该任务完成”，沿用小米14体验版上下文，记为用户定性确认改善并关闭本批次，替代上述待复核状态。无新实测耗时；电话图标同步、快滚/各入口与renderer/基础库/微信版本未单独反馈，保留测量边界，不外推完全无感或跨平台。本次仅文档验收检查点`docs(audit): record calendar list acceptance`，不连接生产或重新上传；本批次无剩余必需工作，通讯录首搜仍暂缓等待用户数据。

## 2026-11-05 首次加载排查

本轮发现MINI-COLD-START-001（P2，高置信）：完全空缓存仍串行等待变更检查；最小补丁与回归见[轮次报告](calendar-cold-start-20261105.md)。线上160次排班请求26次超过1秒，服务器具体瓶颈仍未确认；不将Node测试视作手机性能结果。
