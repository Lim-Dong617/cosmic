import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  allocateQuantityPlanToChapters,
  auditCosmicTableQuality as auditClientRows,
  canonicalFunctionKey,
  deduplicateFunctionObjects,
  disambiguateSubProcessDesc as disambiguateClientSub,
  inheritMissingFunctionLevels,
  isReferenceOnlyChapterTitle,
  orderCosmicTableData as orderClientRows,
  sanitizeSubProcessDesc as sanitizeClientSub,
} from "./client/src/cosmic-quality.js";

const require = createRequire(import.meta.url);
const ExcelJS = require("exceljs");
const {
  COSMIC_CLIPPED_ENDING_RE,
  COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE,
  auditCosmicTableQuality,
  canonicalFunctionNameKey,
  disambiguateSubProcessDesc,
  hasCompoundProcessConjunction,
  keepLastDuplicateHeadingPositions,
  orderCosmicTableData: orderServerRows,
  sanitizeCosmicTableData,
  sanitizeSubProcessDesc,
  stripUiJargonFromProcessName,
} = require("./server/cosmic-quality.js");
const prompts = require("./server/prompts.js");
const { buildCosmicAssessmentWorkbook } = require("./server/cosmic-template-export.js");

assert.equal(
  canonicalFunctionKey("查询漫入用户统计列表"),
  canonicalFunctionKey("查看漫入用户统计记录"),
);
assert.equal(
  canonicalFunctionNameKey("展示智能单板管理下拉菜单"),
  canonicalFunctionNameKey("展开智能单板管理下拉菜单"),
);
assert.notEqual(
  canonicalFunctionKey("执行无线参数优化计划"),
  canonicalFunctionKey("批量执行无线参数优化计划"),
);

const deduped = deduplicateFunctionObjects([
  { functionName: "查询漫入用户统计列表", sourceChapter: "7. 漫入用户统计" },
  { functionName: "查看漫入用户统计记录", sourceChapter: "7 漫入用户统计" },
  { functionName: "查看漫入用户统计记录", sourceChapter: "2. 首页综合监控大屏" },
]);
assert.deepEqual(
  deduped.map((item) => item.functionName),
  ["查询漫入用户统计列表", "查看漫入用户统计记录"],
);

const quantityPreserved = deduplicateFunctionObjects([
  { functionName: "查询漫入用户统计列表", sourceChapter: "7. 漫入用户统计" },
  { functionName: "查看漫入用户统计记录", sourceChapter: "7 漫入用户统计" },
], { semantic: false });
assert.equal(quantityPreserved.length, 2);

const splitModuleTargets = allocateQuantityPlanToChapters([
  { title: "模块A 子章1", level3: "模块A", charCount: 100 },
  { title: "模块A 子章2", level3: "模块A", charCount: 100 },
  { title: "模块B", level3: "模块B", charCount: 100 },
], [
  { level3: "模块A", target: 6 },
  { level3: "模块B", target: 4 },
], 10);
assert.deepEqual(splitModuleTargets, [3, 3, 4]);
assert.equal(splitModuleTargets.reduce((sum, value) => sum + value, 0), 10);

const parentChapterTargets = allocateQuantityPlanToChapters([
  { title: "告警管理", level2: "告警管理", charCount: 100 },
], [
  { level2: "告警管理", level3: "无线告警", target: 6 },
  { level2: "告警管理", level3: "有线告警", target: 4 },
], 10);
assert.deepEqual(parentChapterTargets, [10]);

const leveled = inheritMissingFunctionLevels([
  {
    functionName: "编辑优化计划",
    sourceChapter: "8. 无线参数优化计划",
    level1: "8 无线参数优化计划",
    level2: "8.2 优化计划表单",
    level3: "8.2.1 优化计划新增/编辑面板",
  },
  {
    functionName: "查询总用户数",
    sourceChapter: "2. 首页综合监控大屏",
    level1: "2 首页综合监控大屏",
  },
  {
    functionName: "查询业务量",
  },
]);
assert.deepEqual(
  leveled.map(({ level1, level2, level3 }) => ({ level1, level2, level3 })),
  [
    {
      level1: "8 无线参数优化计划",
      level2: "8.2 优化计划表单",
      level3: "8.2.1 优化计划新增/编辑面板",
    },
    { level1: "2 首页综合监控大屏", level2: "", level3: "" },
    { level1: "2 首页综合监控大屏", level2: "", level3: "" },
  ],
);

assert.equal(isReferenceOnlyChapterTitle("10. 功能拆分建议"), true);
assert.equal(isReferenceOnlyChapterTitle("11. 验收核对清单"), true);
assert.equal(isReferenceOnlyChapterTitle("8. 无线参数优化计划"), false);

const lines = [
  "目录",
  "1. 系统公共功能",
  "2. 首页综合监控大屏",
  "注：目录按一级功能模块编排",
  "1. 系统公共功能",
  "正文一",
  "2. 首页综合监控大屏",
  "正文二",
];
assert.deepEqual(
  keepLastDuplicateHeadingPositions(lines, [1, 2, 4, 6]),
  [4, 6],
);

const outOfOrderRows = [
  { dataMovementType: "E", functionalProcess: "后确认功能", level1: "1 模块" },
  { dataMovementType: "R", functionalProcess: "", level1: "1 模块" },
  { dataMovementType: "E", functionalProcess: "先确认功能", level1: "8 模块" },
  { dataMovementType: "X", functionalProcess: "", level1: "8 模块" },
];
assert.deepEqual(
  orderClientRows(outOfOrderRows, [
    { functionName: "先确认功能" },
    { functionName: "后确认功能" },
  ]).filter((row) => row.dataMovementType === "E").map((row) => row.functionalProcess),
  ["先确认功能", "后确认功能"],
);
assert.deepEqual(
  orderServerRows(outOfOrderRows)
    .filter((row) => row.dataMovementType === "E")
    .map((row) => row.functionalProcess),
  ["后确认功能", "先确认功能"],
);

// === 中国移动 COSMIC 领导示范规范回归测试 ===
// 1. 去 UI 化命名与并列动作识别
assert.equal(stripUiJargonFromProcessName("查询18列分页调度清单"), "查询调度清单");
assert.equal(stripUiJargonFromProcessName("展示顶部六项指标卡"), "查询指标统计结果");
assert.equal(stripUiJargonFromProcessName("打开审批详情弹窗"), "查看审批详情");
assert.equal(stripUiJargonFromProcessName("查询华为5G基站告警列表"), "查询华为5G基站告警列表");
assert.equal(hasCompoundProcessConjunction("查询与导出调度清单"), true);
assert.equal(hasCompoundProcessConjunction("新增并审批调度工单"), true);
assert.equal(hasCompoundProcessConjunction("查询监控与告警清单"), false);

// 2. 子过程描述禁词（含“审核查阅/审核查询”隐含“核查”陷阱）、半截残词修复与 <=15 字自然压缩（服务端与客户端对称）
const dirtySubCases = [
  { input: "记录审核查阅志", dmt: "W", expected: "记录待审查询日志" },
  { input: "接收审核查询请求", dmt: "E", expected: "接收审结查询请求" },
  { input: "接收池内调度触发令", dmt: "E", expected: "接收池内调度触发信号" },
  { input: "记录调度导出审计志", dmt: "W", expected: "记录调度导出审计日志" },
  { input: "接收工单查看令", dmt: "E", expected: "接收工单查看请求" },
  { input: "读取调度合单计算规则与历史工单统计分析明细数据", dmt: "R" },
];
for (const tc of dirtySubCases) {
  const srv = sanitizeSubProcessDesc(tc.input, { dmt: tc.dmt });
  const cli = sanitizeClientSub(tc.input, { dmt: tc.dmt });
  if (tc.expected) {
    assert.equal(srv, tc.expected);
    assert.equal(cli, tc.expected);
  }
  assert.ok(srv.length > 0 && srv.length <= 15, `server subProcess > 15: ${srv}`);
  assert.ok(cli.length > 0 && cli.length <= 15, `client subProcess > 15: ${cli}`);
  assert.equal(COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(srv), false, `server forbidden verb: ${srv}`);
  assert.equal(COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(cli), false, `client forbidden verb: ${cli}`);
  assert.equal(COSMIC_CLIPPED_ENDING_RE.test(srv), false, `server clipped ending: ${srv}`);
  assert.equal(COSMIC_CLIPPED_ENDING_RE.test(cli), false, `client clipped ending: ${cli}`);
}

// 3. 长度安全的跨过程子过程去重
const existingSubs = new Set(["读取基站资源台账明细"]);
const dedupSrvSub = disambiguateSubProcessDesc("读取基站资源台账明细", "定时生成华为5G池内待调度方案", existingSubs, { dmt: "R" });
const dedupCliSub = disambiguateClientSub("读取基站资源台账明细", "定时生成华为5G池内待调度方案", existingSubs, { dmt: "R" });
assert.notEqual(dedupSrvSub, "读取基站资源台账明细");
assert.ok(dedupSrvSub.length <= 15 && !COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(dedupSrvSub));
assert.notEqual(dedupCliSub, "读取基站资源台账明细");
assert.ok(dedupCliSub.length <= 15 && !COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(dedupCliSub));

// 4. ERRWX (规则双读) 与 ERWWX (双表落库) 5-CFP 质检 + 脏数据一键净化
const sampleCosmicTable = [
  // ERRWX: 5 CFP
  {
    level1: "1 调度管理", level2: "1.1 待调度工单生成", level3: "1.1.1 池内方案生成",
    functionalUser: "发起者：系统 接收者：系统", triggerEvent: "时钟触发",
    functionalProcess: "定时生成池内待调度方案", subProcessDesc: "接收池内方案定时触发令",
    dataMovementType: "E", dataGroup: "池内方案定时信号", dataAttributes: "触发时间、批次号",
  },
  {
    level1: "1 调度管理", level2: "1.1 待调度工单生成", level3: "1.1.1 池内方案生成",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "读取基站统计分析明细数据记录", dataMovementType: "R",
    dataGroup: "基站台账表", dataAttributes: "基站编号、所属资源池、配置量、实占量",
  },
  {
    level1: "1 调度管理", level2: "1.1 待调度工单生成", level3: "1.1.1 池内方案生成",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "读取池内调度计算校验规则配置信息", dataMovementType: "R",
    dataGroup: "池内规则配置表", dataAttributes: "规则编号、闲置阈值、安全水位、优先级",
  },
  {
    level1: "1 调度管理", level2: "1.1 待调度工单生成", level3: "1.1.1 池内方案生成",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "保存池内待调度方案结果", dataMovementType: "W",
    dataGroup: "池内待调度方案表", dataAttributes: "方案编号、调出基站、调入基站、调配量",
  },
  {
    level1: "1 调度管理", level2: "1.1 待调度工单生成", level3: "1.1.1 池内方案生成",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "返回池内方案生成处理果", dataMovementType: "X",
    dataGroup: "池内方案生成响应", dataAttributes: "批次号、方案数、处理状态、完成时间",
  },
  // ERWWX: 5 CFP
  {
    level1: "2 审核管理", level2: "2.1 待审核工单管理", level3: "2.1.1 审批通过",
    functionalUser: "发起者：审核人员 接收者：系统", triggerEvent: "用户触发",
    functionalProcess: "审批通过池内调度工单", subProcessDesc: "接收审核查询请求",
    dataMovementType: "E", dataGroup: "审批通过请求", dataAttributes: "工单编号、审批人、意见、时间",
  },
  {
    level1: "2 审核管理", level2: "2.1 待审核工单管理", level3: "2.1.1 审批通过",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "读取待审调度工单记录", dataMovementType: "R",
    dataGroup: "基站台账表", dataAttributes: "工单编号、调出基站、调入基站、当前状态",
  },
  {
    level1: "2 审核管理", level2: "2.1 待审核工单管理", level3: "2.1.1 审批通过",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "更新工单状态并记录审核查阅志", dataMovementType: "W",
    dataGroup: "调度工单审批主表", dataAttributes: "工单编号、审批状态、审批人、审批时间",
  },
  {
    level1: "2 审核管理", level2: "2.1 待审核工单管理", level3: "2.1.1 审批通过",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "写入资源配额锁库台账", dataMovementType: "W",
    dataGroup: "配额锁库台账表", dataAttributes: "锁库编号、工单编号、基站编号、锁定配额",
  },
  {
    level1: "2 审核管理", level2: "2.1 待审核工单管理", level3: "2.1.1 审批通过",
    functionalUser: "", triggerEvent: "", functionalProcess: "",
    subProcessDesc: "返回审批通过响应结果", dataMovementType: "X",
    dataGroup: "审批通过响应", dataAttributes: "工单编号、最新状态、锁库状态、响应时间",
  },
];

const preAudit = auditCosmicTableQuality(sampleCosmicTable);
assert.equal(preAudit.passed, false);
assert.ok(preAudit.violations.forbiddenVerbSubProcesses.length >= 3);
assert.ok(preAudit.violations.clippedEndingSubProcesses.length >= 2);
assert.ok(preAudit.violations.insufficientAttributeRows.length >= 1);
assert.ok(preAudit.violations.duplicateDataGroups.length >= 1);

const { tableData: sanitizedRows, diagnostics } = sanitizeCosmicTableData(sampleCosmicTable);
assert.equal(diagnostics.passed, true, `Expected clean pass, got: ${diagnostics.summary.join("; ")}`);
assert.equal(diagnostics.score, 100);
assert.equal(diagnostics.patternBreakdown.ERRWX, 1);
assert.equal(diagnostics.patternBreakdown.ERWWX, 1);
assert.equal(diagnostics.fiveCfpRuleOrDualWriteCount, 2);
assert.equal(diagnostics.avgCfp, 5);
assert.equal(sanitizedRows[0].functionalUser, "发起者：定时触发器 接收者：本系统");
assert.equal(sanitizedRows[5].functionalUser, "发起者：审核人员 接收者：审核人员");
const clientAudit = auditClientRows(sanitizedRows);
assert.equal(clientAudit.passed, true);
assert.equal(clientAudit.fiveCfpCount, 2);

// 5. 提示词覆盖领导五大核心规范
assert.ok(prompts.FUNCTION_EXTRACTION_PROMPT.includes("四段式数据闭环"));
assert.ok(prompts.FUNCTION_EXTRACTION_PROMPT.includes("去UI化"));
assert.ok(prompts.COSMIC_SPLIT_PROMPT.includes("ERRWX"));
assert.ok(prompts.COSMIC_SPLIT_PROMPT.includes("ERWWX"));
assert.ok(prompts.COSMIC_SPLIT_PROMPT.includes("审核查阅"));
assert.ok(prompts.COSMIC_MODULE_RECOGNITION_PROMPT.includes("业务生命周期阶段"));
assert.ok(prompts.COVERAGE_VERIFICATION_PROMPT.includes("四段式数据闭环"));
assert.ok(prompts.buildCosmicSplitPrompt(true, true).includes("默认先匹配增强版经验模板"));

// 6. 评估模板导出：多个一级模块不得合并成单一单元格
const wb = buildCosmicAssessmentWorkbook(ExcelJS, sanitizedRows, "测试评估模板");
const ws = wb.getWorksheet("功能点拆分表");
assert.equal(ws.getCell(4, 3).value, "1 调度管理");
assert.equal(ws.getCell(9, 3).value, "2 审核管理");
assert.notEqual(ws.getCell(4, 3).master.address, ws.getCell(9, 3).master.address);

console.log("cosmic quality tests passed");
