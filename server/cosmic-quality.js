function normalizeCompactText(value) {
    return String(value || '')
        .normalize('NFKC')
        .replace(/^\s*\d+(?:\.\d+)*[.、\s]*/, '')
        .replace(/[\s_\-—–，,。；;：:（）()【】\[\]“”"'·]/g, '')
        .toLowerCase()
        .trim();
}

function chapterHeadingKey(value) {
    const text = String(value || '').normalize('NFKC').trim();
    const number = text.match(/^(\d+(?:\.\d+)*)/)?.[1] || '';
    return `${number}\u0001${normalizeCompactText(text)}`;
}

function keepLastDuplicateHeadingPositions(lines, positions) {
    const lastPositionByHeading = new Map();
    positions.forEach(position => {
        lastPositionByHeading.set(chapterHeadingKey(lines[position]), position);
    });
    return positions.filter(position => (
        lastPositionByHeading.get(chapterHeadingKey(lines[position])) === position
    ));
}

const FUNCTIONAL_CHAPTER_GUARD_RE = /(?:功能需求|功能描述|功能说明|功能设计|功能列表|功能清单|业务功能|核心功能|系统功能|界面功能)/;
const REFERENCE_CHAPTER_PREFIX_RE = /^(?:目\s*录|contents|文档说明|编写目的|文档目的|文档介绍|阅读说明|文档修订记录|修订记录|版本记录|版本历史|变更记录|术语与缩略语|术语定义|术语与定义|缩略语|名词解释|参考文档|参考资料|引用标准|数据与状态口径|功能拆分建议|验收核对清单|附\s*录|附\s*件|项目背景|业务背景|建设背景|需求背景|建设目标|项目目标|建设原则|背景与目标|项目概述|需求概述|干系人|组织保障|项目组织|实施计划|进度计划|里程碑|投资估算|预算估算|经费预算|效益分析|经济效益|社会效益|风险分析|风险管控|非功能性?(?:需求|指标|要求)|性能(?:需求|指标|要求)|安全性?(?:需求|指标|要求)|可靠性(?:需求|指标|要求)|可用性(?:需求|指标|要求)|兼容性(?:需求|指标|要求)|运维保障|部署架构|硬件配置|软硬件环境|资源需求|资源测算|验收标准|验收方案|培训方案|售后服务)(?:[\s（(【：:—–\-]|$)/i;

function isReferenceOnlyChapterTitle(title) {
    const clean = String(title || '')
        .normalize('NFKC')
        .replace(/<a\b[^>]*>\s*<\/a>/gi, '')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^__(.+)__$/, '$1')
        .replace(/^\*\*(.+)\*\*$/, '$1')
        .replace(/^\s*(?:第[一二三四五六七八九十百千\d]+[章节篇]|[（(][一二三四五六七八九十\d]+[）)]|[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+)*[.、\s]+)\s*/, '')
        .trim();
    if (!clean) return false;
    if (FUNCTIONAL_CHAPTER_GUARD_RE.test(clean)) return false;
    return REFERENCE_CHAPTER_PREFIX_RE.test(clean);
}

const INTRO_FUNCTIONAL_VERB_RE = /(?:支持|查询|查看|检索|搜索|新增|创建|新建|添加|录入|修改|编辑|更新|删除|移除|导出|下载|导入|上传|审批|审核|驳回|派单|派发|告警|预警|推送|通知|定时|归档|同步|计算|统计|汇总|展示|呈现|配置|跳转|点击|切换|弹窗|接口|功能过程)/;
const INTRO_BOILERPLATE_SIGNAL_RE = /(?:版本号|模板版本|修订记录|文档状态|编制单位|编写人|起草人|审核人|批准人|适用对象|需求说明书|技术规范书|建设方案|有限公司|分公司|目\s*录|PRODUCT\s+REQUIREMENTS|可行性评估书|扩容工程需求|日期[：:]|发布日期)/i;

function isBoilerplateIntro(text) {
    const clean = String(text || '').trim();
    if (!clean) return true;
    // Never auto-deselect intro text if it contains any concrete functional requirement verbs.
    if (INTRO_FUNCTIONAL_VERB_RE.test(clean)) return false;
    if (INTRO_BOILERPLATE_SIGNAL_RE.test(clean)) return true;
    // Pure short title/date/subtitle header lines with no functional content
    const nonEmptyLines = clean.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return nonEmptyLines.length <= 8 && clean.length <= 260;
}

function canonicalFunctionNameKey(name) {
    let text = normalizeCompactText(name);
    let batch = false;
    if (text.startsWith('批量')) {
        batch = true;
        text = text.slice(2);
    }

    const operationGroups = [
        ['进入', /^(?:导航至|跳转至|进入|打开)/],
        ['创建', /^(?:新建|新增|创建|添加)/],
        ['修改', /^(?:编辑|修改)/],
        ['删除', /^(?:删除|移除)/],
        ['查询', /^(?:查询|查看|获取)/],
        ['导出', /^导出/],
        ['导入', /^(?:导入|上传)/],
        ['执行', /^(?:执行|运行)/],
        ['关闭', /^(?:关闭|收起)/],
        ['展开', /^(?:展开|展示|显示)/],
        ['切换', /^切换/],
    ];

    let operation = '';
    for (const [key, pattern] of operationGroups) {
        const match = text.match(pattern);
        if (!match) continue;
        operation = key;
        text = text.slice(match[0].length);
        break;
    }

    if (operation === '查询' || operation === '导出') {
        text = text.replace(/(?:数据)?(?:记录|列表|清单)$/, '');
    }
    if (operation === '展开' && !/(?:菜单|下拉|面板|弹窗)/.test(text)) {
        operation = '展示';
    }
    return text ? `${batch ? '批量' : ''}${operation}\u0001${text}` : normalizeCompactText(name);
}

function orderCosmicTableData(rows) {
    if (!Array.isArray(rows) || rows.length <= 1) return rows || [];

    const groups = [];
    let currentGroup = null;
    rows.forEach((row, rowIndex) => {
        const clonedRow = { ...row };
        if (clonedRow.dataMovementType === 'E' && clonedRow.functionalProcess) {
            if (currentGroup) groups.push(currentGroup);
            currentGroup = {
                index: rowIndex,
                processName: clonedRow.functionalProcess,
                rows: [clonedRow],
            };
        } else if (currentGroup) {
            currentGroup.rows.push(clonedRow);
        } else {
            groups.push({
                index: rowIndex,
                processName: clonedRow.functionalProcess || '',
                rows: [clonedRow],
                orphan: true,
            });
        }
    });
    if (currentGroup) groups.push(currentGroup);
    return groups.flatMap(group => group.rows);
}

const COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE = /(?:校验|验证|核查|统计|计算|分析)/;
const COSMIC_CLIPPED_ENDING_RE = /(?:查阅志|审计志|操作志|触发令|查看令|查询令|导出令|处理果|查询果|汇总果|日志记|数据记)$/;
const COSMIC_UI_JARGON_RE = /(?:(?:\d+|[一二三四五六七八九十两]+)列(?:分页)?|顶部(?:[一二三四五六七八九十两\d]+项)?(?:待办|统计|汇总|核心)?指标(?:卡(?:片)?)?|指标卡片?|统计卡片?|汇总卡片?|数据卡片?|概览卡片?|弹窗|弹框|抽屉|高亮标红|标红高亮|高亮展示|色块渲染|图标高亮|按钮点击|点击按钮|页签切换|切换\s*Tab)/i;
const COSMIC_COMPOUND_VERB_RE = /(?:查询|查看|检索|新增|创建|新建|修改|编辑|更新|删除|作废|导出|导入|上传|下载|审批|审核|驳回|派单|派发|受理|归档|关闭|取消|生成|重算|同步|推送|执行|回填|发布|启用|停用)/;
const COSMIC_LEADING_SUBPROCESS_VERB_RE = /^(接收|读取|检索|获取|保存|更新|写入|记录|返回|呈现|输出|删除|提交|触发|下发|同步)/;

const DMT_DEFAULT_VERBS = {
    E: '接收',
    R: '读取',
    W: '保存',
    X: '返回',
};

const DMT_SUFFIX_CANDIDATES = {
    E: ['请求', '信号', '参数', '报文', '指令'],
    R: ['数据', '明细', '规则', '台账', '配置', '清单', '记录'],
    W: ['记录', '结果', '状态', '台账', '日志', '归档', '明细'],
    X: ['结果', '响应', '清单', '回执', '状态', '报文'],
};

const DMT_FALLBACK_ATTRIBUTES = {
    E: ['请求编号', '触发时间', '操作人', '业务参数', '来源标识', '操作类型'],
    R: ['记录编号', '业务对象名称', '当前状态', '更新时间', '归属机构', '规则版本'],
    W: ['记录编号', '变更状态', '保存时间', '操作人', '生效时间', '流水编号'],
    X: ['响应状态码', '处理结果', '返回条数', '完成时间', '提示信息', '结果标识'],
};

const COMPLETE_TAIL_NOUN_RE = /(触发信号|查询请求|查看请求|导出请求|操作请求|请求参数|查阅日志|审计日志|操作日志|导出日志|处理结果|查询结果|汇总结果|测算结果|研判结果|审批结果|执行结果|响应结果|规则配置|策略配置|阈值配置|参数配置|业务明细|采集明细|流水明细|数据明细|统计明细|基础资料|主数据表|数据表|规则表|配置表|台账表|结果表|日志表|信号|请求|参数|报文|指令|数据|明细|规则|台账|配置|清单|记录|日志|结果|状态|响应|回执|方案|工单|文件|凭证|指标|报表|信息|模板|策略|权限|归档|库存|锁库|汇总|列表|详情)$/;

function stripUiJargonFromProcessName(name) {
    const raw = String(name || '').normalize('NFKC').trim();
    if (!raw) return '';
    const prefixMatch = raw.match(/^(\[[^\]]+\]\s*)/);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    let body = raw.slice(prefix.length).trim();

    body = body
        .replace(/点击[^\s，,。；;]{1,8}按钮(?:后)?/g, '')
        .replace(/打开(.{2,16}?)(?:详情)?(?:弹窗|弹框|抽屉)/g, '查看$1详情')
        .replace(/(?:详情)?(?:弹窗|弹框|抽屉)(?:展示|查看)?/g, '详情')
        .replace(/(?:顶部)?(?:[一二三四五六七八九十两\d]+项)?(?:KPI)?指标卡片?/g, (match) => (
            /KPI/i.test(match) ? 'KPI指标统计结果' : '指标统计结果'
        ))
        .replace(/(?:顶部)?(?:[一二三四五六七八九十两\d]+项)?(?:统计|汇总|数据|概览)卡片?/g, '统计结果')
        .replace(/顶部(?:[一二三四五六七八九十两\d]+项)?(?=(?:待办|统计|汇总|核心)?指标)/g, '')
        .replace(/(?:\d+|[一二三四五六七八九十两]+)列(?:分页)?/g, '')
        .replace(/(?:分页|高亮标红|标红高亮|色块渲染|图标高亮)(?=清单|列表|台账|明细|记录|结果|$)/g, '')
        .replace(/详情详情/g, '详情')
        .replace(/统计结果统计结果/g, '统计结果')
        .replace(/^展示(?=.*指标统计结果$)/, '查询')
        .replace(/\s+/g, '')
        .trim();

    if (body.length < 2) return raw;
    return `${prefix}${body}`;
}

function isPureUiMicroInteractionName(name) {
    const text = String(name || '').normalize('NFKC').replace(/^\[[^\]]+\]\s*/, '').trim();
    if (!text) return false;
    return /^(?:高亮标红|标红高亮|渲染|绘制|切换\s*Tab|切换页签|点击按钮|调整列宽|展开收起|收起弹窗|关闭弹窗|切换深色主题|切换浅色主题|切换皮肤|显示提示气泡|悬停提示|联动筛选|快速切换|切换筛选|前端切换|重置筛选|清空筛选|按.{1,8}快速切换)/.test(text)
        || /^(?:修改|调整|设置|变更|切换|重置|清空).{0,20}(?:筛选条件|过滤条件|查询条件|搜索条件|排序方式|分页大小|每页条数)$/.test(text);
}

function isPseudoMicroProcessName(name) {
    const text = String(name || '').normalize('NFKC').replace(/^\[[^\]]+\]\s*/, '').trim();
    if (!text) return false;
    if (isPureUiMicroInteractionName(text)) return true;
    // 1. 单字段生成/拼接/格式化伪过程（如“定时生成工单编号”“定时生成工单主题”“定时拼接关联流水号”）
    if (/^(?:定时|自动|人工|批量)?(?:自动)?(?:生成|拼接|组装|填充|格式化).{0,24}(?:编号|单号|流水号|主题|标题|ID|前缀|后缀|字段|默认值)$/.test(text)) {
        return true;
    }
    // 2. 纯静态校验/合法性判断伪过程（移动评估模板第8条：静态判断不作为功能点）
    if (/^(?:定时|自动|人工|批量)?(?:校验|验证|合法性校验|格式校验|一致性校验|静态校验).{0,32}(?:一致性|合法性|完整性|格式|必填项?|范围|重复性|非空)$/.test(text)) {
        return true;
    }
    return false;
}

function hasCompoundProcessConjunction(name) {
    const text = String(name || '').normalize('NFKC').replace(/^\[[^\]]+\]\s*/, '').trim();
    if (!text) return false;
    const match = text.match(/^(.{2,14}?)[与和并及](.{2,14})$/);
    if (!match) return false;
    const [, left, right] = match;
    // 只有连词前后都带有明确业务动作动词时才判定为复合动作粘连（避免误伤“监控与告警清单”等名词短语）
    return new RegExp(`^(?:定时|批量|人工)?${COSMIC_COMPOUND_VERB_RE.source}`).test(left)
        && new RegExp(`^(?:定时|批量|人工)?${COSMIC_COMPOUND_VERB_RE.source}`).test(right);
}

function replaceForbiddenSubProcessVerbs(text) {
    let out = String(text || '');
    // 先处理“审核查阅/审核查询”等隐含“核查”子串的陷阱词，避免替换后出现“审审”叠字
    out = out
        .replace(/审核查阅/g, '待审查询')
        .replace(/审核查询/g, '审结查询')
        .replace(/复核查阅/g, '复审查询')
        .replace(/复核查询/g, '复审查询')
        .replace(/审核核查/g, '复审确认')
        .replace(/审核查/g, '复审')
        .replace(/核查结果/g, '复审结果')
        .replace(/核查记录/g, '复审记录')
        .replace(/核查日志/g, '复审日志')
        .replace(/核查状态/g, '复审状态')
        .replace(/核查数据/g, '复审数据')
        .replace(/核查/g, '审查')
        .replace(/校验/g, '比对')
        .replace(/验证/g, '确认')
        .replace(/统计汇总/g, '汇总')
        .replace(/统计/g, '汇总')
        .replace(/计算/g, '测算')
        .replace(/分析/g, '研判');

    // 二次防线：防止上下文拼接产生“审核查/复核查”等残余禁词
    if (COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(out)) {
        out = out
            .replace(/审核查/g, '复审')
            .replace(/复核查/g, '复审')
            .replace(/核查/g, '审查')
            .replace(/校验/g, '比对')
            .replace(/验证/g, '确认')
            .replace(/统计/g, '汇总')
            .replace(/计算/g, '测算')
            .replace(/分析/g, '研判');
    }
    return out;
}

function repairClippedSubProcessEndings(text) {
    return String(text || '')
        .replace(/查阅志$/, '查阅日志')
        .replace(/查询志$/, '查询日志')
        .replace(/审计志$/, '审计日志')
        .replace(/操作志$/, '操作日志')
        .replace(/导出志$/, '导出日志')
        .replace(/触发令$/, '触发信号')
        .replace(/查看令$/, '查看请求')
        .replace(/查询令$/, '查询请求')
        .replace(/导出令$/, '导出请求')
        .replace(/处理果$/, '处理结果')
        .replace(/查询果$/, '查询结果')
        .replace(/汇总果$/, '汇总结果')
        .replace(/日志记$/, '日志记录')
        .replace(/数据记$/, '数据记录');
}

function normalizeTailNoun(rawTail) {
    const tail = String(rawTail || '');
    const map3 = {
        主数据表: '主表',
        数据表: '数据',
        规则表: '规则',
        配置表: '配置',
        台账表: '台账',
        结果表: '结果',
        日志表: '日志',
    };
    if (map3[tail]) return map3[tail];
    return tail.length > 2 ? tail.slice(-2) : tail;
}

function compressSubProcessNaturally(text, { dmt = '', maxLength = 15 } = {}) {
    let out = String(text || '').trim();
    if (out.length <= maxLength) return out;

    // 1. 先移除括号注释和冗余连接词
    out = out
        .replace(/[（(][^（）()]*[）)]/g, '')
        .replace(/的/g, '')
        .replace(/\s+/g, '')
        .trim();
    if (out.length <= maxLength) return out;

    // 2. 语义无损压缩常见冗长短语（不破坏词尾完整性）
    const shrinkSteps = [
        [/数据记录/g, '记录'],
        [/明细数据/g, '明细'],
        [/数据明细/g, '明细'],
        [/列表数据/g, '列表'],
        [/结果数据/g, '结果'],
        [/相关信息/g, '信息'],
        [/基础信息/g, '资料'],
        [/配置信息/g, '配置'],
        [/处理结果/g, '结果'],
        [/响应结果/g, '响应'],
        [/操作请求/g, '请求'],
        [/触发信号/g, '信号'],
        [/历史记录/g, '历史'],
        [/日志记录/g, '日志'],
        [/汇总数据/g, '汇总'],
        [/信息表/g, '表'],
        [/数据表/g, '表'],
        [/所有|全部|当前|对应|相关|系统内?/g, ''],
    ];
    for (const [pattern, replacement] of shrinkSteps) {
        if (out.length <= maxLength) break;
        const candidate = out.replace(pattern, replacement);
        if (candidate.length >= 4) out = candidate;
    }
    if (out.length <= maxLength) return out;

    // 3. 保留“动作前缀 + 精炼核心词 + 完整2字名词后缀”，杜绝硬截断出“志/令/果/账表”残词
    const verbMatch = out.match(COSMIC_LEADING_SUBPROCESS_VERB_RE);
    const verb = verbMatch ? verbMatch[1] : (DMT_DEFAULT_VERBS[dmt] || '');
    const afterVerb = verbMatch ? out.slice(verb.length) : out;

    const tailMatch = afterVerb.match(COMPLETE_TAIL_NOUN_RE);
    const rawTail = tailMatch ? tailMatch[1] : (DMT_SUFFIX_CANDIDATES[dmt]?.[0] || '');
    const tail = normalizeTailNoun(rawTail);
    let core = tailMatch ? afterVerb.slice(0, afterVerb.length - rawTail.length) : afterVerb;

    const maxCoreLen = Math.max(2, maxLength - verb.length - tail.length);
    if (core.length > maxCoreLen) {
        // 优先去除“任务/业务/管理/模块/信息/数据”这类弱区分度中缀
        core = core.replace(/(?:管理|模块|业务|功能|信息|数据|内容|项目)/g, '');
    }
    if (core.length > maxCoreLen) {
        core = core.slice(0, maxCoreLen);
    }
    let assembled = `${verb}${core}${tail}`;
    if (assembled.length > maxLength) {
        const trimCore = Math.max(0, maxLength - verb.length - tail.length);
        assembled = `${verb}${core.slice(0, trimCore)}${tail}`;
    }
    return assembled.slice(0, maxLength);
}

function sanitizeSubProcessDesc(text, { dmt = '', processName = '', maxLength = 15 } = {}) {
    let out = String(text || '')
        .normalize('NFKC')
        .replace(/[\x00-\x1F\x7F]/g, '')
        .replace(/\s+/g, '')
        .trim();

    if (!out && processName) {
        const cleanProc = String(processName).replace(/^\[[^\]]+\]\s*/, '').trim();
        const verb = DMT_DEFAULT_VERBS[dmt] || '处理';
        const suffix = DMT_SUFFIX_CANDIDATES[dmt]?.[0] || '数据';
        out = `${verb}${cleanProc}${suffix}`;
    }
    if (!out) return '';

    // 先修复半截残词（如“审核查阅志”→“审核查阅日志”），再消除禁词与子串陷阱（→“待审查询日志”）
    out = replaceForbiddenSubProcessVerbs(repairClippedSubProcessEndings(out));
    out = compressSubProcessNaturally(out, { dmt, maxLength });
    // 压缩后再做一次残词与禁词复检，防止拼接重新生成“核查”等子串
    out = replaceForbiddenSubProcessVerbs(repairClippedSubProcessEndings(out));
    if (out.length > maxLength) {
        out = compressSubProcessNaturally(out, { dmt, maxLength });
        out = replaceForbiddenSubProcessVerbs(out);
    }
    return out;
}

function mergeOverlapShort(prefix, suffix) {
    const left = String(prefix || '');
    const right = String(suffix || '');
    if (!left) return right;
    if (!right) return left;
    if (right.startsWith(left)) return right;
    if (left.endsWith(right)) return left;
    const maxOverlap = Math.min(left.length, right.length);
    for (let k = maxOverlap; k >= 1; k -= 1) {
        if (left.slice(-k) === right.slice(0, k)) {
            return left + right.slice(k);
        }
    }
    return left + right;
}

function extractDistinctProcessTags(processName) {
    const clean = String(processName || '')
        .normalize('NFKC')
        .replace(/^\[[^\]]+\]\s*/, '')
        .replace(/^\d+(?:\.\d+)*[.、\s]*/, '')
        .trim();
    if (!clean) return [];

    const tags = [];
    const pushTag = (tag) => {
        const cleanTag = replaceForbiddenSubProcessVerbs(String(tag || '').trim());
        if (cleanTag.length >= 2 && !tags.includes(cleanTag)) tags.push(cleanTag);
    };

    const strippedLeadVerb = clean.replace(/^(?:定时|自动|人工触发|人工|手动|批量)?(?:新增|创建|新建|修改|编辑|更新|删除|作废|查询|查看|检索|导出|导入|审批|审核|驳回|派发|派单|受理|归档|关闭|取消|生成|重算|同步|推送|执行|回填|发布|启用|停用)/, '');
    if (strippedLeadVerb.length >= 2) {
        pushTag(strippedLeadVerb.slice(0, 2));
        pushTag(strippedLeadVerb.slice(0, 4));
        if (strippedLeadVerb.length >= 4) pushTag(strippedLeadVerb.slice(-2));
        if (strippedLeadVerb.length >= 5) pushTag(strippedLeadVerb.slice(-4));
    }
    pushTag(clean.slice(0, 2));
    pushTag(clean.slice(0, 4));
    if (clean.length >= 4) pushTag(clean.slice(-3));
    return tags;
}

function disambiguateSubProcessDesc(desc, processName, existingSet, { dmt = '', maxLength = 15 } = {}) {
    const base = sanitizeSubProcessDesc(desc, { dmt, processName, maxLength });
    if (!base) return base;
    if (!existingSet || !existingSet.has(base.toLowerCase())) return base;

    const verbMatch = base.match(COSMIC_LEADING_SUBPROCESS_VERB_RE);
    const verb = verbMatch ? verbMatch[1] : (DMT_DEFAULT_VERBS[dmt] || '');
    const rest = verbMatch ? base.slice(verb.length) : base;
    const tailMatch = rest.match(COMPLETE_TAIL_NOUN_RE);
    const tail = tailMatch ? normalizeTailNoun(tailMatch[1]) : (DMT_SUFFIX_CANDIDATES[dmt]?.[0] || '');
    const core = tailMatch ? rest.slice(0, rest.length - tailMatch[1].length) : rest;

    const tags = extractDistinctProcessTags(processName);
    const tailPool = DMT_SUFFIX_CANDIDATES[dmt] || ['数据', '记录', '明细', '结果', '状态'];

    // 策略1：用功能过程里的区分词替换或前置到核心词，并严格控制在 maxLength 内
    for (const tag of tags) {
        const mergedRest = mergeOverlapShort(tag, rest);
        const candidates = [
            `${verb}${mergedRest}`,
            `${verb}${mergeOverlapShort(tag, core)}${tail}`,
            `${verb}${tag}${tail}`,
        ];
        for (const rawCandidate of candidates) {
            const cleaned = sanitizeSubProcessDesc(rawCandidate, { dmt, processName, maxLength });
            if (cleaned && !existingSet.has(cleaned.toLowerCase())) return cleaned;
        }
    }

    // 策略2：替换词尾为同 DMT 语义完整的 2 字名词（同时叠加区分词）
    for (const altTail of tailPool) {
        for (const tag of ['', ...tags]) {
            const candidateCore = tag ? mergeOverlapShort(tag, core) : core;
            const cleaned = sanitizeSubProcessDesc(`${verb}${candidateCore}${altTail}`, { dmt, processName, maxLength });
            if (cleaned && !existingSet.has(cleaned.toLowerCase())) return cleaned;
        }
    }

    // 策略3：更换同义动作前缀（仍遵守 COSMIC 数据移动语义）
    const altVerbs = {
        E: ['接收', '触发', '提交'],
        R: ['读取', '检索', '获取'],
        W: ['保存', '写入', '更新', '记录'],
        X: ['返回', '呈现', '输出'],
    }[dmt] || ['处理'];
    for (const altVerb of altVerbs) {
        for (const altTail of tailPool) {
            for (const tag of ['', ...tags]) {
                const candidateCore = tag ? mergeOverlapShort(tag, core) : core;
                const cleaned = sanitizeSubProcessDesc(`${altVerb}${candidateCore}${altTail}`, { dmt, processName, maxLength });
                if (cleaned && !existingSet.has(cleaned.toLowerCase())) return cleaned;
            }
        }
    }

    return base;
}

function splitAttributeTokens(attrText) {
    const raw = String(attrText || '').normalize('NFKC').trim();
    if (!raw || raw === '待补充') return [];
    const seen = new Set();
    const tokens = [];
    for (const part of raw.split(/[、,，;；/｜|]+/)) {
        const token = part.trim();
        if (!token || token === '待补充') continue;
        const key = token.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tokens.push(token);
    }
    return tokens;
}

function normalizeDataAttributes(attrText, { dmt = '', minCount = 4 } = {}) {
    const tokens = splitAttributeTokens(attrText);
    if (tokens.length < minCount) {
        const fallbacks = DMT_FALLBACK_ATTRIBUTES[dmt] || DMT_FALLBACK_ATTRIBUTES.R;
        const seen = new Set(tokens.map(item => item.toLowerCase()));
        for (const field of fallbacks) {
            if (tokens.length >= minCount) break;
            if (!seen.has(field.toLowerCase())) {
                tokens.push(field);
                seen.add(field.toLowerCase());
            }
        }
    }
    return tokens.join('、');
}

function normalizeFunctionalUserText(triggerEvent, functionalUser) {
    const trigger = String(triggerEvent || '').trim();
    const user = String(functionalUser || '').trim();
    if (!user) return user;
    const match = user.match(/^发起者[：:]\s*(.+?)\s+接收者[：:]\s*(.+)$/);
    if (!match) return user;
    const initiator = match[1].trim();
    const receiver = match[2].trim();
    if (trigger === '时钟触发') {
        if (/^(?:本)?系统$/.test(initiator) && /^(?:本)?系统$/.test(receiver)) {
            return '发起者：定时触发器 接收者：本系统';
        }
        if (/^(?:定时触发器|定时调度器|调度器)$/.test(initiator) && receiver === '系统') {
            return `发起者：${initiator} 接收者：本系统`;
        }
    } else if (trigger === '用户触发') {
        if (initiator && !/^(?:本)?系统$|定时|调度|外部/.test(initiator) && /^(?:本)?系统$/.test(receiver)) {
            return `发起者：${initiator} 接收者：${initiator}`;
        }
    } else if (trigger === '接口调用触发') {
        if (initiator && receiver === '系统') {
            return `发起者：${initiator} 接收者：本系统`;
        }
    }
    return user;
}

function groupRowsByCosmicProcess(tableData = []) {
    const groups = [];
    let current = null;
    for (let index = 0; index < tableData.length; index += 1) {
        const row = tableData[index] || {};
        if (row.dataMovementType === 'E' && row.functionalProcess) {
            current = {
                processName: String(row.functionalProcess).trim(),
                startIndex: index,
                rows: [{ row, index }],
            };
            groups.push(current);
        } else if (current) {
            current.rows.push({ row, index });
        } else {
            groups.push({
                processName: String(row.functionalProcess || '').trim(),
                startIndex: index,
                rows: [{ row, index }],
                orphan: true,
            });
        }
    }
    return groups;
}

function auditCosmicTableQuality(tableData = [], { useEnhancedExperience = false } = {}) {
    const rows = Array.isArray(tableData) ? tableData : [];
    const groups = groupRowsByCosmicProcess(rows);
    const movementCounts = { E: 0, R: 0, W: 0, X: 0 };
    const patternBreakdown = {
        ERWX: 0,
        ERRWX: 0,
        ERWWX: 0,
        ERX: 0,
        EWX: 0,
        ERW: 0,
        OTHER: 0,
    };

    const invalidSequenceProcesses = [];
    const overlongSubProcesses = [];
    const forbiddenVerbSubProcesses = [];
    const clippedEndingSubProcesses = [];
    const insufficientAttributeRows = [];
    const uiJargonProcesses = [];
    const compoundProcesses = [];

    const procSeen = new Set();
    const duplicateProcessNames = [];
    const subSeen = new Set();
    const duplicateSubProcessDescs = [];
    const dgSeen = new Set();
    const duplicateDataGroups = [];
    const attrSeen = new Set();
    const duplicateDataAttributes = [];

    const validSeqRe = useEnhancedExperience
        ? /^E(?:R{1,2}W{0,2}|R{0,2}W{1,2})X?$/
        : /^ER{1,2}W{1,2}X$/;

    for (const group of groups) {
        const procName = group.processName;
        const seq = group.rows.map(item => String(item.row.dataMovementType || '').toUpperCase()).join('');

        if (!group.orphan && procName) {
            const procKey = procName.toLowerCase();
            if (procSeen.has(procKey)) duplicateProcessNames.push(procName);
            else procSeen.add(procKey);

            if (COSMIC_UI_JARGON_RE.test(procName) || isPureUiMicroInteractionName(procName)) {
                uiJargonProcesses.push(procName);
            }
            if (hasCompoundProcessConjunction(procName)) {
                compoundProcesses.push(procName);
            }
        }

        if (Object.prototype.hasOwnProperty.call(patternBreakdown, seq)) {
            patternBreakdown[seq] += 1;
        } else {
            patternBreakdown.OTHER += 1;
        }

        if (group.orphan || group.rows.length > 5 || !validSeqRe.test(seq)) {
            invalidSequenceProcesses.push({
                processName: procName || `第${group.startIndex + 1}行孤立项`,
                sequence: seq,
                rowCount: group.rows.length,
            });
        }

        for (const { row, index } of group.rows) {
            const dmt = String(row.dataMovementType || '').toUpperCase();
            if (Object.prototype.hasOwnProperty.call(movementCounts, dmt)) {
                movementCounts[dmt] += 1;
            }
            const sub = String(row.subProcessDesc || '').trim();
            const dg = String(row.dataGroup || '').trim();
            const attr = String(row.dataAttributes || '').trim();

            if (sub.length > 15) {
                overlongSubProcesses.push({ rowIndex: index, processName: procName, subProcessDesc: sub, length: sub.length });
            }
            if (COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(sub)) {
                forbiddenVerbSubProcesses.push({ rowIndex: index, processName: procName, subProcessDesc: sub });
            }
            if (COSMIC_CLIPPED_ENDING_RE.test(sub)) {
                clippedEndingSubProcesses.push({ rowIndex: index, processName: procName, subProcessDesc: sub });
            }
            if (sub) {
                const subKey = sub.toLowerCase();
                if (subSeen.has(subKey)) duplicateSubProcessDescs.push(sub);
                else subSeen.add(subKey);
            }
            if (dg && dg !== '待补充') {
                const dgKey = dg.toLowerCase();
                if (dgSeen.has(dgKey)) duplicateDataGroups.push(dg);
                else dgSeen.add(dgKey);
            }
            const attrTokens = splitAttributeTokens(attr);
            if (attrTokens.length < 4) {
                insufficientAttributeRows.push({ rowIndex: index, processName: procName, count: attrTokens.length });
            }
            if (attr && attr !== '待补充') {
                const attrKey = attr.toLowerCase();
                if (attrSeen.has(attrKey)) duplicateDataAttributes.push(attr);
                else attrSeen.add(attrKey);
            }
        }
    }

    const processCount = groups.filter(g => !g.orphan && g.processName).length;
    const cfpTotal = rows.length;
    const avgCfp = processCount > 0 ? Number((cfpTotal / processCount).toFixed(2)) : 0;
    const fiveCfpRuleOrDualWriteCount = patternBreakdown.ERRWX + patternBreakdown.ERWWX;

    let penalty = 0;
    penalty += invalidSequenceProcesses.length * 10;
    penalty += forbiddenVerbSubProcesses.length * 6;
    penalty += overlongSubProcesses.length * 3;
    penalty += clippedEndingSubProcesses.length * 5;
    penalty += insufficientAttributeRows.length * 2;
    penalty += uiJargonProcesses.length * 4;
    penalty += compoundProcesses.length * 4;
    penalty += duplicateProcessNames.length * 8;
    penalty += duplicateSubProcessDescs.length * 4;
    penalty += duplicateDataGroups.length * 3;
    penalty += duplicateDataAttributes.length * 2;
    const score = rows.length === 0 ? 100 : Math.max(0, 100 - penalty);

    const passed = (
        invalidSequenceProcesses.length === 0
        && overlongSubProcesses.length === 0
        && forbiddenVerbSubProcesses.length === 0
        && clippedEndingSubProcesses.length === 0
        && insufficientAttributeRows.length === 0
        && duplicateProcessNames.length === 0
        && duplicateSubProcessDescs.length === 0
        && duplicateDataGroups.length === 0
        && duplicateDataAttributes.length === 0
    );

    const summary = [];
    if (invalidSequenceProcesses.length) summary.push(`${invalidSequenceProcesses.length}个过程数据移动序列异常或超5条`);
    if (forbiddenVerbSubProcesses.length) summary.push(`${forbiddenVerbSubProcesses.length}条子过程含禁词`);
    if (overlongSubProcesses.length) summary.push(`${overlongSubProcesses.length}条子过程超过15字`);
    if (clippedEndingSubProcesses.length) summary.push(`${clippedEndingSubProcesses.length}条子过程存在半截残词`);
    if (insufficientAttributeRows.length) summary.push(`${insufficientAttributeRows.length}行数据属性少于4个`);
    if (uiJargonProcesses.length) summary.push(`${uiJargonProcesses.length}个过程名含界面样式词`);
    if (compoundProcesses.length) summary.push(`${compoundProcesses.length}个过程名存在并列复合动作`);
    const totalDup = duplicateProcessNames.length + duplicateSubProcessDescs.length + duplicateDataGroups.length + duplicateDataAttributes.length;
    if (totalDup) summary.push(`四维唯一性存在${totalDup}处重复`);

    return {
        processCount,
        cfpTotal,
        avgCfp,
        movementCounts,
        patternBreakdown,
        fiveCfpRuleOrDualWriteCount,
        score,
        passed,
        summary,
        violations: {
            invalidSequenceProcesses,
            overlongSubProcesses,
            forbiddenVerbSubProcesses,
            clippedEndingSubProcesses,
            insufficientAttributeRows,
            uiJargonProcesses,
            compoundProcesses,
            duplicateProcessNames: [...new Set(duplicateProcessNames)],
            duplicateSubProcessDescs: [...new Set(duplicateSubProcessDescs)],
            duplicateDataGroups: [...new Set(duplicateDataGroups)],
            duplicateDataAttributes: [...new Set(duplicateDataAttributes)],
        },
    };
}

function sanitizeCosmicTableData(tableData = [], {
    useEnhancedExperience = false,
    ensureMinAttributes = true,
    normalizeUsers = true,
} = {}) {
    if (!Array.isArray(tableData) || tableData.length === 0) {
        return {
            tableData: [],
            diagnostics: {
                ...auditCosmicTableQuality([], { useEnhancedExperience }),
                repairs: {
                    sanitizedSubProcessCount: 0,
                    fixedForbiddenVerbCount: 0,
                    fixedClippedWordCount: 0,
                    compressedOverlongCount: 0,
                    enrichedAttributeRowCount: 0,
                    dedupedSubProcessCount: 0,
                    dedupedDataGroupCount: 0,
                    dedupedDataAttrCount: 0,
                    normalizedUserCount: 0,
                },
            },
        };
    }

    const repairs = {
        sanitizedSubProcessCount: 0,
        fixedForbiddenVerbCount: 0,
        fixedClippedWordCount: 0,
        compressedOverlongCount: 0,
        enrichedAttributeRowCount: 0,
        dedupedSubProcessCount: 0,
        dedupedDataGroupCount: 0,
        dedupedDataAttrCount: 0,
        normalizedUserCount: 0,
    };

    let currentProcess = '';
    const subSeen = new Set();
    const dgSeen = new Set();
    const attrSeen = new Set();

    const cleanedRows = tableData.map((origRow) => {
        const row = { ...origRow };
        const dmt = String(row.dataMovementType || '').toUpperCase().trim();
        if (dmt === 'E' && row.functionalProcess) {
            currentProcess = String(row.functionalProcess).trim();
        }

        if (normalizeUsers && dmt === 'E' && row.functionalUser) {
            const normalizedUser = normalizeFunctionalUserText(row.triggerEvent, row.functionalUser);
            if (normalizedUser !== row.functionalUser) {
                row.functionalUser = normalizedUser;
                repairs.normalizedUserCount += 1;
            }
        }

        // 1. 子过程描述净化：禁词（含审核查阅/查询陷阱）+ 残词修复 + <=15字自然压缩 + 全局去重
        const origSub = String(row.subProcessDesc || '').trim();
        const hadForbidden = COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(origSub);
        const hadClipped = COSMIC_CLIPPED_ENDING_RE.test(origSub);
        const hadOverlong = origSub.length > 15;

        let nextSub = sanitizeSubProcessDesc(origSub, { dmt, processName: currentProcess, maxLength: 15 });
        if (nextSub && subSeen.has(nextSub.toLowerCase())) {
            const disambiguated = disambiguateSubProcessDesc(nextSub, currentProcess, subSeen, { dmt, maxLength: 15 });
            if (disambiguated !== nextSub) {
                nextSub = disambiguated;
                repairs.dedupedSubProcessCount += 1;
            }
        }
        if (nextSub) subSeen.add(nextSub.toLowerCase());
        if (nextSub !== origSub) {
            row.subProcessDesc = nextSub;
            repairs.sanitizedSubProcessCount += 1;
            if (hadForbidden && !COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(nextSub)) repairs.fixedForbiddenVerbCount += 1;
            if (hadClipped && !COSMIC_CLIPPED_ENDING_RE.test(nextSub)) repairs.fixedClippedWordCount += 1;
            if (hadOverlong && nextSub.length <= 15) repairs.compressedOverlongCount += 1;
        }

        // 2. 数据属性规范化（顿号分隔 + >=4个中文字段 + 全局唯一）
        const origAttr = String(row.dataAttributes || '').trim();
        let nextAttr = ensureMinAttributes
            ? normalizeDataAttributes(origAttr, { dmt, minCount: 4 })
            : splitAttributeTokens(origAttr).join('、') || origAttr;
        if (nextAttr && nextAttr !== origAttr) {
            repairs.enrichedAttributeRowCount += 1;
        }
        if (nextAttr && nextAttr !== '待补充' && attrSeen.has(nextAttr.toLowerCase())) {
            const tags = extractDistinctProcessTags(currentProcess);
            const extraPool = [
                ...(tags.length ? [`${tags[0]}标识`, `${tags[0]}时间`, `${tags[0]}状态`] : []),
                ...(DMT_FALLBACK_ATTRIBUTES[dmt] || DMT_FALLBACK_ATTRIBUTES.R),
                '业务流水号',
                '操作备注',
            ];
            const existingTokens = new Set(splitAttributeTokens(nextAttr).map(t => t.toLowerCase()));
            for (const candidateField of extraPool) {
                if (existingTokens.has(candidateField.toLowerCase())) continue;
                const candidateAttr = `${nextAttr}、${candidateField}`;
                if (!attrSeen.has(candidateAttr.toLowerCase())) {
                    nextAttr = candidateAttr;
                    repairs.dedupedDataAttrCount += 1;
                    break;
                }
            }
        }
        if (nextAttr && nextAttr !== '待补充') attrSeen.add(nextAttr.toLowerCase());
        row.dataAttributes = nextAttr;

        // 3. 数据组全局唯一兜底（仅处理净化后仍有碰撞的场景）
        let nextDg = String(row.dataGroup || '').trim();
        if (nextDg && nextDg !== '待补充') {
            if (dgSeen.has(nextDg.toLowerCase())) {
                const tags = extractDistinctProcessTags(currentProcess);
                const suffixes = ['明细', '状态', '记录', '结果', '副本'];
                let resolved = nextDg;
                for (const tag of tags) {
                    const candidate = mergeOverlapShort(tag, nextDg);
                    if (!dgSeen.has(candidate.toLowerCase())) {
                        resolved = candidate;
                        break;
                    }
                }
                if (resolved === nextDg) {
                    for (const suf of suffixes) {
                        const candidate = /表$/.test(nextDg)
                            ? nextDg.replace(/表$/, `${suf}表`)
                            : `${nextDg}${suf}`;
                        if (!dgSeen.has(candidate.toLowerCase())) {
                            resolved = candidate;
                            break;
                        }
                    }
                }
                if (resolved !== nextDg) {
                    nextDg = resolved;
                    repairs.dedupedDataGroupCount += 1;
                }
            }
            dgSeen.add(nextDg.toLowerCase());
            row.dataGroup = nextDg;
        }

        return row;
    });

    const audit = auditCosmicTableQuality(cleanedRows, { useEnhancedExperience });
    return {
        tableData: cleanedRows,
        diagnostics: {
            ...audit,
            repairs,
        },
    };
}

const DEFAULT_AVG_CFP_PER_PROCESS = 4.25;

function estimateTargetProcessCountFromCfp(targetCfp, avgCfp = DEFAULT_AVG_CFP_PER_PROCESS) {
    const cfp = Number(targetCfp) || 0;
    if (cfp <= 0) return 0;
    const rate = Number(avgCfp) > 0 ? Number(avgCfp) : DEFAULT_AVG_CFP_PER_PROCESS;
    return Math.max(1, Math.round(cfp / rate));
}

function filterAndCleanQuantityFunctions(functions = []) {
    if (!Array.isArray(functions) || functions.length === 0) {
        return { functions: [], droppedUiCount: 0, cleanedNameCount: 0 };
    }
    const kept = [];
    let droppedUiCount = 0;
    let cleanedNameCount = 0;

    for (const item of functions) {
        if (!item || !item.functionName) continue;
        const rawName = String(item.functionName || '').trim();
        if (!rawName) continue;
        if (isPseudoMicroProcessName(rawName)) {
            droppedUiCount += 1;
            continue;
        }
        const cleanedName = stripUiJargonFromProcessName(rawName);
        if (!cleanedName || isPseudoMicroProcessName(cleanedName)) {
            droppedUiCount += 1;
            continue;
        }
        if (cleanedName !== rawName) cleanedNameCount += 1;
        kept.push({
            ...item,
            functionName: cleanedName,
            functionalUser: normalizeFunctionalUserText(item.triggerEvent, item.functionalUser),
        });
    }

    return { functions: kept, droppedUiCount, cleanedNameCount };
}

function scoreFunctionBusinessPriority(func) {
    const name = String(func?.functionName || '').replace(/^\[[^\]]+\]\s*/, '').trim();
    const trigger = String(func?.triggerEvent || '').trim();
    if (!name) return -100;

    let score = 10;
    // 核心事务、审批流、派单闭环、数据采集/清洗/生成/测算、规则配置
    if (/^(?:定时|批量|人工(?:触发)?)?(?:新增|新建|创建|提交|修改|编辑|更新|删除|作废|审核|审批|复核|驳回|通过|派发|派单|受理|回单|闭环|归档|取消|重开|采集|清洗|入库|生成|测算|核算|配置|撤回|补录|回填|修正|重提|登记)/.test(name)) {
        score += 30;
    } else if (/^(?:定时|批量)?(?:导入|导出|下载.*模板|同步|推送|接收)/.test(name)) {
        score += 24;
    } else if (/^(?:查询|汇总|统计|盘点|排行|比对|追溯)/.test(name)) {
        score += 16;
    } else if (/^(?:查看|预览|展示)/.test(name)) {
        score += 8;
    }

    // 时钟触发与外部接口属于高价值独立边界过程
    if (trigger === '时钟触发' || /^定时/.test(name)) score += 8;
    if (trigger === '接口调用触发') score += 10;

    // 偏前端辅助/边缘草稿/微预览适度降权，避免裁剪时挤掉主业务
    if (/(?:草稿|提示|引导|说明页|帮助|皮肤|主题|排序偏好|列宽)/.test(name)) score -= 18;
    if (hasCompoundProcessConjunction(name)) score -= 12;
    if (name.length < 4) score -= 8;

    return score;
}

function selectHighPriorityFunctions(functions = [], limit = 0) {
    const list = Array.isArray(functions) ? functions : [];
    const maxCount = Math.max(0, Math.floor(Number(limit) || 0));
    if (maxCount <= 0 || list.length <= maxCount) {
        return { functions: list.slice(), trimmedCount: 0 };
    }

    // 将文档分为至多 4 个区段做温和均衡加权，防止超量裁剪时把后半段核心模块一刀切掉
    const bucketCount = Math.min(4, Math.max(1, Math.ceil(list.length / 8)));
    const scored = list.map((func, index) => ({
        func,
        index,
        bucket: Math.min(bucketCount - 1, Math.floor((index * bucketCount) / list.length)),
        score: scoreFunctionBusinessPriority(func),
    }));

    // 先确保每个区段至少按配额保留高分项，再按全局高分补齐至 maxCount
    const perBucketFloor = Math.max(1, Math.floor((maxCount * 0.6) / bucketCount));
    const chosenIndices = new Set();

    for (let b = 0; b < bucketCount; b += 1) {
        const bucketItems = scored
            .filter(item => item.bucket === b)
            .sort((a, bItem) => (bItem.score - a.score) || (a.index - bItem.index));
        for (const item of bucketItems.slice(0, perBucketFloor)) {
            if (chosenIndices.size >= maxCount) break;
            chosenIndices.add(item.index);
        }
    }

    const remaining = scored
        .filter(item => !chosenIndices.has(item.index))
        .sort((a, bItem) => (bItem.score - a.score) || (a.index - bItem.index));
    for (const item of remaining) {
        if (chosenIndices.size >= maxCount) break;
        chosenIndices.add(item.index);
    }

    const selected = list.filter((_, index) => chosenIndices.has(index));
    return {
        functions: selected,
        trimmedCount: list.length - selected.length,
    };
}

module.exports = {
    DEFAULT_AVG_CFP_PER_PROCESS,
    COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE,
    COSMIC_CLIPPED_ENDING_RE,
    COSMIC_UI_JARGON_RE,
    canonicalFunctionNameKey,
    chapterHeadingKey,
    isBoilerplateIntro,
    isReferenceOnlyChapterTitle,
    keepLastDuplicateHeadingPositions,
    orderCosmicTableData,
    stripUiJargonFromProcessName,
    isPureUiMicroInteractionName,
    isPseudoMicroProcessName,
    hasCompoundProcessConjunction,
    sanitizeSubProcessDesc,
    disambiguateSubProcessDesc,
    normalizeDataAttributes,
    estimateTargetProcessCountFromCfp,
    filterAndCleanQuantityFunctions,
    scoreFunctionBusinessPriority,
    selectHighPriorityFunctions,
    auditCosmicTableQuality,
    sanitizeCosmicTableData,
};
