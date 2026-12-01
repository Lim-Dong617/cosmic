const normalizeText = (value) => String(value || '')
    .normalize('NFKC')
    .replace(/^\s*\d+(?:\.\d+)*[.、\s]*/, '')
    .replace(/[\s_\-—–，,。；;：:（）()【】\[\]“”"'·]/g, '')
    .toLowerCase()
    .trim();

export const normalizeProcessOrderKey = (name) => String(name || '')
    .replace(/\[.*?\]\s*/g, '')
    .replace(/^[\d]+[.、\s]+/, '')
    .replace(/\s+/g, '')
    .toLowerCase()
    .trim();

const normalizeAllocationText = (value) => String(value || '')
    .normalize('NFKC')
    .replace(/^\s*\d+(?:\.\d+)*[.、\s]*/, '')
    .replace(/[\s_\-—–，,。；;：:（）()【】\[\]“”"'·]/g, '')
    .toLowerCase()
    .trim();

const distributeIntegerTarget = (total, indexes, chapters) => {
    const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
    if (safeTotal === 0 || indexes.length === 0) return new Map();
    const weights = indexes.map(index => Math.max(
        1,
        Number(chapters[index]?.charCount) || String(chapters[index]?.content || '').length || 1
    ));
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    const allocations = indexes.map((index, order) => {
        const raw = safeTotal * weights[order] / weightTotal;
        return { index, value: Math.floor(raw), fraction: raw - Math.floor(raw), weight: weights[order] };
    });
    let remainder = safeTotal - allocations.reduce((sum, item) => sum + item.value, 0);
    allocations
        .slice()
        .sort((left, right) => right.fraction - left.fraction || right.weight - left.weight || left.index - right.index)
        .forEach(item => {
            if (remainder <= 0) return;
            const original = allocations.find(candidate => candidate.index === item.index);
            original.value += 1;
            remainder -= 1;
        });
    return new Map(allocations.map(item => [item.index, item.value]));
};

/**
 * 把模块数量规划守恒地分配到实际章节。
 * 每个规划项只消费一次；同一模块命中多个章节时按正文长度拆分；
 * 一个父章节命中多个子模块时会累加这些子模块的目标。
 */
export const allocateQuantityPlanToChapters = (chapters = [], quantityPlan = [], fallbackTotal = 0) => {
    const chapterList = Array.isArray(chapters) ? chapters : [];
    if (chapterList.length === 0) return [];
    const targets = Array(chapterList.length).fill(0);
    const allIndexes = chapterList.map((_, index) => index);

    if (!Array.isArray(quantityPlan) || quantityPlan.length === 0) {
        const distributed = distributeIntegerTarget(fallbackTotal, allIndexes, chapterList);
        distributed.forEach((value, index) => { targets[index] += value; });
        return targets;
    }

    let unmatchedTotal = 0;
    quantityPlan.forEach((planItem, planIndex) => {
        const target = Math.max(0, Math.floor(Number(planItem?.target) || 0));
        if (target === 0) return;

        const indexedMatches = allIndexes.filter(index => chapterList[index]?.moduleIndex === planIndex);
        let matches = indexedMatches;

        if (matches.length === 0) {
            const planLevel3 = normalizeAllocationText(planItem?.level3);
            const planLevel2 = normalizeAllocationText(planItem?.level2);
            const scored = allIndexes.map(index => {
                const chapter = chapterList[index] || {};
                const chapterLevel3 = [chapter.level3, chapter.title]
                    .map(normalizeAllocationText)
                    .filter(Boolean);
                const chapterLevel2 = normalizeAllocationText(chapter.level2);
                let score = 0;
                if (planLevel3) {
                    if (chapterLevel3.some(value => value === planLevel3)) score = 100;
                    else if (chapterLevel3.some(value => value.length >= 4 && planLevel3.length >= 4 && (value.includes(planLevel3) || planLevel3.includes(value)))) score = 85;
                }
                if (score === 0 && planLevel2) {
                    if (chapterLevel2 === planLevel2 || chapterLevel3.some(value => value === planLevel2)) score = 60;
                    else if ([chapterLevel2, ...chapterLevel3].some(value => value.length >= 4 && planLevel2.length >= 4 && (value.includes(planLevel2) || planLevel2.includes(value)))) score = 45;
                }
                return { index, score };
            });
            const bestScore = Math.max(0, ...scored.map(item => item.score));
            if (bestScore > 0) matches = scored.filter(item => item.score === bestScore).map(item => item.index);
        }

        if (matches.length === 0 && chapterList[planIndex]?.moduleAligned) {
            matches = [planIndex];
        }
        if (matches.length === 0) {
            unmatchedTotal += target;
            return;
        }

        const distributed = distributeIntegerTarget(target, matches, chapterList);
        distributed.forEach((value, index) => { targets[index] += value; });
    });

    if (unmatchedTotal > 0) {
        const distributed = distributeIntegerTarget(unmatchedTotal, allIndexes, chapterList);
        distributed.forEach((value, index) => { targets[index] += value; });
    }
    return targets;
};

const normalizeScope = (func) => normalizeText(
    func?.sourceChapter || func?.level1 || ''
);

const splitOperationAndObject = (name) => {
    let text = normalizeText(name);
    let batch = false;
    if (text.startsWith('批量')) {
        batch = true;
        text = text.slice(2);
    }

    const operationGroups = [
        { key: '进入', pattern: /^(?:导航至|跳转至|进入|打开)/ },
        { key: '创建', pattern: /^(?:新建|新增|创建|添加)/ },
        { key: '修改', pattern: /^(?:编辑|修改)/ },
        { key: '删除', pattern: /^(?:删除|移除)/ },
        { key: '查询', pattern: /^(?:查询|查看|获取)/ },
        { key: '导出', pattern: /^导出/ },
        { key: '导入', pattern: /^(?:导入|上传)/ },
        { key: '执行', pattern: /^(?:执行|运行)/ },
        { key: '关闭', pattern: /^(?:关闭|收起)/ },
        { key: '展开', pattern: /^(?:展开|展示|显示)/ },
        { key: '切换', pattern: /^切换/ },
        { key: '排序', pattern: /^(?:排序|对.+?进行排序)/ },
    ];

    let operation = '';
    for (const group of operationGroups) {
        const match = text.match(group.pattern);
        if (!match) continue;
        operation = group.key;
        text = text.slice(match[0].length);
        break;
    }

    if (operation === '查询' || operation === '导出') {
        text = text.replace(/(?:数据)?(?:记录|列表|清单)$/, '');
    }
    if (operation === '展开' && !/(?:菜单|下拉|面板|弹窗)/.test(text)) {
        operation = '展示';
    }

    return {
        operation,
        object: text,
        batch,
    };
};

export const canonicalFunctionKey = (name) => {
    const parts = splitOperationAndObject(name);
    if (!parts.object) return normalizeText(name);
    return `${parts.batch ? '批量' : ''}${parts.operation}\u0001${parts.object}`;
};

const areLikelyDuplicateFunctions = (left, right, { semantic = true } = {}) => {
    const leftScope = normalizeScope(left);
    const rightScope = normalizeScope(right);
    if (leftScope && rightScope && leftScope !== rightScope) return false;
    if (!semantic) {
        return normalizeText(left?.functionName) === normalizeText(right?.functionName);
    }
    return canonicalFunctionKey(left?.functionName) === canonicalFunctionKey(right?.functionName);
};

export const deduplicateFunctionObjects = (functions = [], options = {}) => {
    const kept = [];
    for (const func of functions) {
        if (!normalizeText(func?.functionName)) continue;
        if (kept.some(existing => areLikelyDuplicateFunctions(existing, func, options))) continue;
        kept.push(func);
    }
    return kept;
};

export const inheritMissingFunctionLevels = (functions = []) => {
    let last = { level1: '', level2: '', level3: '', sourceChapter: '' };

    return functions.map(func => {
        const next = { ...func };
        const source = String(next.sourceChapter || '').trim();
        const sourceChanged = Boolean(
            source
            && last.sourceChapter
            && normalizeText(source) !== normalizeText(last.sourceChapter)
        );
        if (sourceChanged) {
            last = { level1: '', level2: '', level3: '', sourceChapter: source };
        }

        const hasLevel1 = Boolean(next.level1);
        const hasLevel2 = Boolean(next.level2);
        const hasLevel3 = Boolean(next.level3);

        if (hasLevel1) {
            const level1Changed = Boolean(
                last.level1
                && normalizeText(next.level1) !== normalizeText(last.level1)
            );
            next.level2 = hasLevel2 ? next.level2 : '';
            next.level3 = hasLevel3 ? next.level3 : '';
            if (level1Changed) {
                last.level2 = '';
                last.level3 = '';
            }
        } else if (hasLevel2) {
            next.level1 = last.level1;
            next.level3 = hasLevel3 ? next.level3 : '';
        } else if (hasLevel3) {
            next.level1 = last.level1;
            next.level2 = last.level2;
        } else if (!sourceChanged) {
            next.level1 = last.level1;
            next.level2 = last.level2;
            next.level3 = last.level3;
        }

        if (!next.sourceChapter && !sourceChanged) {
            next.sourceChapter = last.sourceChapter;
        }

        last = {
            level1: next.level1 || '',
            level2: next.level2 || '',
            level3: next.level3 || '',
            sourceChapter: next.sourceChapter || source || '',
        };
        return next;
    });
};

export const orderCosmicTableData = (rows, functions = []) => {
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

    const functionOrder = new Map();
    functions.forEach((func, index) => {
        const key = normalizeProcessOrderKey(
            func?.functionName || func?.functionalProcess || func
        );
        if (key && !functionOrder.has(key)) functionOrder.set(key, index);
    });
    const maxRank = Number.MAX_SAFE_INTEGER;

    return groups
        .sort((left, right) => {
            const leftRank = functionOrder.get(normalizeProcessOrderKey(left.processName)) ?? maxRank;
            const rightRank = functionOrder.get(normalizeProcessOrderKey(right.processName)) ?? maxRank;
            if (leftRank !== rightRank) return leftRank - rightRank;
            return left.index - right.index;
        })
        .flatMap(group => group.rows);
};

const FUNCTIONAL_CHAPTER_GUARD_RE = /(?:功能需求|功能描述|功能说明|功能设计|功能列表|功能清单|业务功能|核心功能|系统功能|界面功能)/;
const REFERENCE_CHAPTER_PREFIX_RE = /^(?:目\s*录|contents|文档说明|编写目的|文档目的|文档介绍|阅读说明|文档修订记录|修订记录|版本记录|版本历史|变更记录|术语与缩略语|术语定义|术语与定义|缩略语|名词解释|参考文档|参考资料|引用标准|数据与状态口径|功能拆分建议|验收核对清单|附\s*录|附\s*件|项目背景|业务背景|建设背景|需求背景|建设目标|项目目标|建设原则|背景与目标|项目概述|需求概述|干系人|组织保障|项目组织|实施计划|进度计划|里程碑|投资估算|预算估算|经费预算|效益分析|经济效益|社会效益|风险分析|风险管控|非功能性?(?:需求|指标|要求)|性能(?:需求|指标|要求)|安全性?(?:需求|指标|要求)|可靠性(?:需求|指标|要求)|可用性(?:需求|指标|要求)|兼容性(?:需求|指标|要求)|运维保障|部署架构|硬件配置|软硬件环境|资源需求|资源测算|验收标准|验收方案|培训方案|售后服务)(?:[\s（(【：:—–\-]|$)/i;

export const isReferenceOnlyChapterTitle = (title) => {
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
};

export const COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE = /(?:校验|验证|核查|统计|计算|分析)/;
export const COSMIC_CLIPPED_ENDING_RE = /(?:查阅志|审计志|操作志|触发令|查看令|查询令|导出令|处理果|查询果|汇总果|日志记|数据记)$/;
export const COSMIC_UI_JARGON_RE = /(?:(?:\d+|[一二三四五六七八九十两]+)列(?:分页)?|顶部(?:[一二三四五六七八九十两\d]+项)?(?:待办|统计|汇总|核心)?指标(?:卡(?:片)?)?|指标卡片?|统计卡片?|汇总卡片?|数据卡片?|概览卡片?|弹窗|弹框|抽屉|高亮标红|标红高亮|高亮展示|色块渲染|图标高亮|按钮点击|点击按钮|页签切换|切换\s*Tab)/i;
const COSMIC_LEADING_VERB_RE = /^(接收|读取|检索|获取|保存|更新|写入|记录|返回|呈现|输出|删除|提交|触发|下发|同步)/;
const COMPLETE_TAIL_RE = /(触发信号|查询请求|查看请求|导出请求|操作请求|请求参数|查阅日志|审计日志|操作日志|导出日志|处理结果|查询结果|汇总结果|测算结果|研判结果|审批结果|执行结果|响应结果|规则配置|策略配置|阈值配置|参数配置|业务明细|采集明细|流水明细|数据明细|基础资料|主数据表|数据表|规则表|配置表|台账表|结果表|日志表|信号|请求|参数|报文|指令|数据|明细|规则|台账|配置|清单|记录|日志|结果|状态|响应|回执|方案|工单|文件|凭证|指标|报表|信息|模板|策略|权限|归档|库存|锁库|汇总|列表|详情)$/;
const DMT_VERBS = { E: '接收', R: '读取', W: '保存', X: '返回' };
const DMT_TAILS = {
    E: ['请求', '信号', '参数', '报文', '指令'],
    R: ['数据', '明细', '规则', '台账', '配置', '清单', '记录'],
    W: ['记录', '结果', '状态', '台账', '日志', '归档', '明细'],
    X: ['结果', '响应', '清单', '回执', '状态', '报文'],
};

const replaceForbiddenVerbs = (text) => String(text || '')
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

const repairClippedEndings = (text) => String(text || '')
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

const normalizeTail = (rawTail) => {
    const map3 = { 主数据表: '主表', 数据表: '数据', 规则表: '规则', 配置表: '配置', 台账表: '台账', 结果表: '结果', 日志表: '日志' };
    if (map3[rawTail]) return map3[rawTail];
    return rawTail.length > 2 ? rawTail.slice(-2) : rawTail;
};

const compressNaturally = (text, dmt = '', maxLength = 15) => {
    let out = String(text || '').trim();
    if (out.length <= maxLength) return out;
    out = out.replace(/[（(][^（）()]*[）)]/g, '').replace(/的/g, '').replace(/\s+/g, '').trim();
    if (out.length <= maxLength) return out;
    const shrinks = [
        [/数据记录/g, '记录'], [/明细数据/g, '明细'], [/数据明细/g, '明细'], [/列表数据/g, '列表'],
        [/结果数据/g, '结果'], [/相关信息/g, '信息'], [/基础信息/g, '资料'], [/配置信息/g, '配置'],
        [/处理结果/g, '结果'], [/响应结果/g, '响应'], [/操作请求/g, '请求'], [/触发信号/g, '信号'],
        [/历史记录/g, '历史'], [/日志记录/g, '日志'], [/汇总数据/g, '汇总'], [/数据表/g, '表'],
        [/所有|全部|当前|对应|相关|系统内?/g, ''],
    ];
    for (const [pattern, rep] of shrinks) {
        if (out.length <= maxLength) break;
        const next = out.replace(pattern, rep);
        if (next.length >= 4) out = next;
    }
    if (out.length <= maxLength) return out;
    const verbMatch = out.match(COSMIC_LEADING_VERB_RE);
    const verb = verbMatch ? verbMatch[1] : (DMT_VERBS[dmt] || '');
    const afterVerb = verbMatch ? out.slice(verb.length) : out;
    const tailMatch = afterVerb.match(COMPLETE_TAIL_RE);
    const rawTail = tailMatch ? tailMatch[1] : (DMT_TAILS[dmt]?.[0] || '');
    const tail = normalizeTail(rawTail);
    let core = tailMatch ? afterVerb.slice(0, afterVerb.length - rawTail.length) : afterVerb;
    const maxCore = Math.max(2, maxLength - verb.length - tail.length);
    if (core.length > maxCore) core = core.replace(/(?:管理|模块|业务|功能|信息|数据|内容|项目)/g, '');
    if (core.length > maxCore) core = core.slice(0, maxCore);
    return `${verb}${core.slice(0, Math.max(0, maxLength - verb.length - tail.length))}${tail}`.slice(0, maxLength);
};

export const sanitizeSubProcessDesc = (text, { dmt = '', processName = '', maxLength = 15 } = {}) => {
    let out = String(text || '').normalize('NFKC').replace(/\s+/g, '').trim();
    if (!out && processName) {
        const cleanProc = String(processName).replace(/^\[[^\]]+\]\s*/, '').trim();
        out = `${DMT_VERBS[dmt] || '处理'}${cleanProc}${DMT_TAILS[dmt]?.[0] || '数据'}`;
    }
    if (!out) return '';
    out = replaceForbiddenVerbs(repairClippedEndings(out));
    out = compressNaturally(out, dmt, maxLength);
    out = replaceForbiddenVerbs(repairClippedEndings(out));
    if (out.length > maxLength) out = replaceForbiddenVerbs(compressNaturally(out, dmt, maxLength));
    return out;
};

const mergeOverlap = (left, right) => {
    if (!left) return right;
    if (!right) return left;
    if (right.startsWith(left)) return right;
    if (left.endsWith(right)) return left;
    for (let k = Math.min(left.length, right.length); k >= 1; k -= 1) {
        if (left.slice(-k) === right.slice(0, k)) return left + right.slice(k);
    }
    return left + right;
};

export const disambiguateSubProcessDesc = (desc, processName, existingSet, { dmt = '', maxLength = 15 } = {}) => {
    const base = sanitizeSubProcessDesc(desc, { dmt, processName, maxLength });
    if (!base || !existingSet || !existingSet.has(base.toLowerCase())) return base;
    const verbMatch = base.match(COSMIC_LEADING_VERB_RE);
    const verb = verbMatch ? verbMatch[1] : (DMT_VERBS[dmt] || '');
    const rest = verbMatch ? base.slice(verb.length) : base;
    const tailMatch = rest.match(COMPLETE_TAIL_RE);
    const tail = tailMatch ? normalizeTail(tailMatch[1]) : (DMT_TAILS[dmt]?.[0] || '');
    const core = tailMatch ? rest.slice(0, rest.length - tailMatch[1].length) : rest;

    const cleanProc = String(processName || '').replace(/^\[[^\]]+\]\s*/, '').replace(/^\d+(?:\.\d+)*[.、\s]*/, '').trim();
    const body = cleanProc.replace(/^(?:定时|自动|人工触发|人工|手动|批量)?(?:新增|创建|新建|修改|编辑|更新|删除|作废|查询|查看|检索|导出|导入|审批|审核|驳回|派发|派单|受理|归档|关闭|取消|生成|重算|同步|推送|执行|回填|发布|启用|停用)/, '');
    const tags = [...new Set([body.slice(0, 2), body.slice(0, 4), body.slice(-2), cleanProc.slice(0, 2), cleanProc.slice(0, 4)].map(replaceForbiddenVerbs).filter(t => t.length >= 2))];
    const tailPool = DMT_TAILS[dmt] || ['数据', '记录', '明细', '结果', '状态'];

    for (const tag of tags) {
        for (const raw of [`${verb}${mergeOverlap(tag, rest)}`, `${verb}${mergeOverlap(tag, core)}${tail}`, `${verb}${tag}${tail}`]) {
            const cleaned = sanitizeSubProcessDesc(raw, { dmt, processName, maxLength });
            if (cleaned && !existingSet.has(cleaned.toLowerCase())) return cleaned;
        }
    }
    for (const altTail of tailPool) {
        for (const tag of ['', ...tags]) {
            const cleaned = sanitizeSubProcessDesc(`${verb}${tag ? mergeOverlap(tag, core) : core}${altTail}`, { dmt, processName, maxLength });
            if (cleaned && !existingSet.has(cleaned.toLowerCase())) return cleaned;
        }
    }
    return base;
};

export const auditCosmicTableQuality = (tableData = [], { useEnhancedExperience = false } = {}) => {
    const rows = Array.isArray(tableData) ? tableData : [];
    const groups = [];
    let current = null;
    for (const row of rows) {
        if (row?.dataMovementType === 'E' && row?.functionalProcess) {
            current = { processName: String(row.functionalProcess).trim(), rows: [row] };
            groups.push(current);
        } else if (current) {
            current.rows.push(row);
        }
    }

    const patternBreakdown = { ERWX: 0, ERRWX: 0, ERWWX: 0, ERX: 0, EWX: 0, ERW: 0, OTHER: 0 };
    const validSeqRe = useEnhancedExperience ? /^E(?:R{1,2}W{0,2}|R{0,2}W{1,2})X?$/ : /^ER{1,2}W{1,2}X$/;
    let invalidSeq = 0;
    let overlong = 0;
    let forbiddenVerb = 0;
    let clippedEnding = 0;
    let insufficientAttr = 0;
    let uiJargon = 0;
    const subSeen = new Set();
    const dgSeen = new Set();
    let dupSub = 0;
    let dupDg = 0;

    for (const group of groups) {
        const seq = group.rows.map(r => String(r?.dataMovementType || '').toUpperCase()).join('');
        if (Object.prototype.hasOwnProperty.call(patternBreakdown, seq)) patternBreakdown[seq] += 1;
        else patternBreakdown.OTHER += 1;
        if (group.rows.length > 5 || !validSeqRe.test(seq)) invalidSeq += 1;
        if (COSMIC_UI_JARGON_RE.test(group.processName)) uiJargon += 1;

        for (const row of group.rows) {
            const sub = String(row?.subProcessDesc || '').trim();
            const dg = String(row?.dataGroup || '').trim();
            const attr = String(row?.dataAttributes || '').trim();
            if (sub.length > 15) overlong += 1;
            if (COSMIC_FORBIDDEN_SUBPROCESS_VERB_RE.test(sub)) forbiddenVerb += 1;
            if (COSMIC_CLIPPED_ENDING_RE.test(sub)) clippedEnding += 1;
            if (sub) {
                const key = sub.toLowerCase();
                if (subSeen.has(key)) dupSub += 1;
                else subSeen.add(key);
            }
            if (dg && dg !== '待补充') {
                const key = dg.toLowerCase();
                if (dgSeen.has(key)) dupDg += 1;
                else dgSeen.add(key);
            }
            const attrCount = attr && attr !== '待补充'
                ? attr.split(/[、,，;；/｜|]+/).map(s => s.trim()).filter(Boolean).length
                : 0;
            if (attrCount < 4) insufficientAttr += 1;
        }
    }

    const processCount = groups.length;
    const cfpTotal = rows.length;
    const avgCfp = processCount > 0 ? Number((cfpTotal / processCount).toFixed(2)) : 0;
    const fiveCfpCount = patternBreakdown.ERRWX + patternBreakdown.ERWWX;
    const penalty = invalidSeq * 10 + forbiddenVerb * 6 + overlong * 3 + clippedEnding * 5 + insufficientAttr * 2 + uiJargon * 4 + dupSub * 4 + dupDg * 3;
    const score = rows.length === 0 ? 100 : Math.max(0, 100 - penalty);
    const issues = [];
    if (invalidSeq) issues.push(`${invalidSeq}个过程序列异常/超5行`);
    if (forbiddenVerb) issues.push(`${forbiddenVerb}条子过程含禁词`);
    if (overlong) issues.push(`${overlong}条子过程超15字`);
    if (clippedEnding) issues.push(`${clippedEnding}条子过程有残词`);
    if (insufficientAttr) issues.push(`${insufficientAttr}行属性少于4个`);
    if (uiJargon) issues.push(`${uiJargon}个过程名含界面样式词`);
    if (dupSub || dupDg) issues.push(`重复项(子过程${dupSub}/数据组${dupDg})`);

    return {
        processCount,
        cfpTotal,
        avgCfp,
        patternBreakdown,
        fiveCfpCount,
        score,
        passed: invalidSeq === 0 && forbiddenVerb === 0 && overlong === 0 && clippedEnding === 0 && insufficientAttr === 0 && dupSub === 0 && dupDg === 0,
        issues,
    };
};
