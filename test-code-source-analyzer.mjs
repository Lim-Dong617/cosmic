import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const {
    analyzeCodeSource,
    extractSourceArtifact,
    normalizeAnalysisPayload
} = require('./server/code-source-analyzer');

const zip = new JSZip();
zip.file('package.json', JSON.stringify({
    name: 'demo-system',
    scripts: { start: 'node src/server.js' }
}));
zip.file('src/pages/orders.html', `
    <main>
        <h1>工单管理</h1>
        <form><input name="keyword"><button>查询工单</button></form>
    </main>
`);
zip.file('src/routes/orders.js', `
    router.get('/orders', listOrders);
    router.post('/orders', createOrder);
`);
zip.file('node_modules/example/index.js', 'should be ignored');
zip.file('dist/bundle.min.js', 'should also be ignored');

const artifact = await extractSourceArtifact(
    await zip.generateAsync({ type: 'nodebuffer' }),
    'demo.zip'
);

assert.equal(artifact.sourceType, 'zip');
assert.ok(artifact.text.includes('src/pages/orders.html'));
assert.ok(artifact.text.includes('router.post'));
assert.ok(!artifact.includedFiles.some(name => name.includes('node_modules')));
assert.ok(!artifact.includedFiles.some(name => name.includes('bundle.min.js')));

const normalized = normalizeAnalysisPayload({
    systemName: '工单系统',
    modules: [
        {
            level1: '1 工单中心',
            level2: '1.1 工单管理',
            level3: '1.1.1 工单查询',
            businessObjects: ['工单'],
            estimatedFunctions: 2
        },
        {
            level1: '1 工单中心',
            level2: '1.1 工单管理',
            level3: '1.1.1 工单查询',
            businessObjects: ['工单']
        }
    ],
    functions: [
        {
            functionName: '查询工单列表',
            triggerEvent: '用户提交查询条件',
            functionalUser: '发起者：用户 接收者：系统',
            level3: '1.1.1 工单查询'
        },
        {
            functionName: '查看工单记录',
            triggerEvent: '用户提交查询条件',
            functionalUser: '发起者：用户 接收者：系统',
            level3: '1.1.1 工单查询'
        }
    ]
});

assert.equal(normalized.modules.length, 1);
assert.equal(normalized.functions.length, 1);
assert.ok(normalized.requirementDocument.includes('工单系统功能需求说明书'));
assert.ok(normalized.functionList.includes('##功能过程：'));

const mockedAnalysis = await analyzeCodeSource({
    sourceArtifact: artifact,
    screenshotFiles: [],
    analysisMode: 'direct',
    userGuidelines: '只分析工单业务',
    userConfig: {},
    modelName: 'mock-model',
    callAIWithRetry: async () => ({
        choices: [{
            message: {
                content: JSON.stringify({
                    systemName: '工单系统',
                    summary: '处理工单查询和创建',
                    requirementDocument: '# 工单系统需求文档\n\n## 1. 工单管理',
                    modules: [{
                        level1: '1 工单中心',
                        level2: '1.1 工单管理',
                        level3: '1.1.1 工单处理',
                        businessObjects: ['工单'],
                        estimatedFunctions: 2
                    }],
                    functions: [{
                        functionName: '创建工单',
                        triggerEvent: '用户提交工单',
                        functionalUser: '发起者：用户 接收者：系统',
                        description: '系统接收工单信息并保存工单。',
                        level1: '1 工单中心',
                        level2: '1.1 工单管理',
                        level3: '1.1.1 工单处理'
                    }]
                })
            }
        }]
    })
});

assert.equal(mockedAnalysis.functions.length, 1);
assert.equal(mockedAnalysis.functions[0].functionName, '创建工单');
assert.ok(mockedAnalysis.functionList.includes('创建工单'));

const serverSource = (await readFile(new URL('./server/index.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const codeSourceRoute = serverSource.slice(
    serverSource.indexOf("app.post(\n    '/api/analyze-code-source'"),
    serverSource.indexOf("app.post('/api/parse-word'")
);
assert.ok(codeSourceRoute.includes("model: 'deepseek-v4-pro'"));
assert.ok(codeSourceRoute.includes('VOLCENGINE_API_KEY'));
assert.ok(codeSourceRoute.includes('modelName: codeAnalysisModel'));

// HTML 入口脚本加载顺序与未挂载遗留脚本识别 + 去 UI 化过程名规范化
const prototypeZip = new JSZip();
prototypeZip.file('index.html', `
    <html><body>
        <script src="js/core.js"></script>
        <script src="js/pool-workbench.js"></script>
    </body></html>
`);
prototypeZip.file('js/core.js', 'window.App = {};');
prototypeZip.file('js/pool-workbench.js', 'window.renderPool = () => "live";');
prototypeZip.file('js/legacy-pool.js', 'window.renderPool = () => "dead legacy";');

const protoArtifact = await extractSourceArtifact(
    await prototypeZip.generateAsync({ type: 'nodebuffer' }),
    'prototype.zip'
);
assert.deepEqual(protoArtifact.scriptActivity.loadedScripts, ['js/core.js', 'js/pool-workbench.js']);
assert.deepEqual(protoArtifact.scriptActivity.unreferencedScripts, ['js/legacy-pool.js']);
assert.ok(protoArtifact.text.includes('入口脚本加载顺序与活跃度提示'));
assert.ok(protoArtifact.text.includes('js/pool-workbench.js [已挂载活跃脚本]'));
assert.ok(protoArtifact.text.includes('js/legacy-pool.js [未挂载疑似遗留脚本]'));

const cleanedUiPayload = normalizeAnalysisPayload({
    systemName: '调度系统',
    functions: [
        { functionName: '查询18列分页调度清单', triggerEvent: '用户触发', functionalUser: '发起者：用户 接收者：用户' },
        { functionName: '展示顶部六项指标卡', triggerEvent: '用户触发', functionalUser: '发起者：用户 接收者：用户' }
    ]
});
assert.deepEqual(
    cleanedUiPayload.functions.map(f => f.functionName),
    ['查询调度清单', '查询指标统计结果']
);

console.log('code source analyzer tests passed');
