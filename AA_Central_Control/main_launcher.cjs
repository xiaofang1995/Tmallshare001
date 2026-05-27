const readline = require('readline');
const { fork } = require('child_process');
const path = require('path');
const { checkAndInitializeDatabase } = require('../00_Shared_Database/db_guardian.cjs');
const APP_REGISTRY = [
    { id: '1', name: '留学项目自动化', script: '../App1_Study_Abroad/controller.cjs' },
    { id: '2', name: '天猫数据项目 (推广/销售/单品)', script: '../App2_Tmall_Data/controller.cjs' },
    { id: '3', name: '超管系统 (数据中心)', script: '../App3_Super_Admin/controller.cjs' },
    { id: '4', name: '竞品价格监控雷达', script: '../App4_Competitor_Monitor/controller.cjs' },
    { id: '5', name: '云米全渠道价格监控', script: '../App5_Viomi_Omnichannel/controller.cjs' }
];
function executeSandboxedApp(appConfig, runMode = 'single') {
    return new Promise((resolve, reject) => {
        const scriptPath = path.resolve(__dirname, appConfig.script);
        const processHandle = fork(scriptPath, [], {
            cwd: path.dirname(scriptPath),
            env: { ...process.env, INA_RUN_MODE: runMode, INA_APP_ID: appConfig.id }
        });
        processHandle.on('close', (code) => { code === 0 ? resolve() : reject(new Error(`Exit ${code}`)); });
    });
}
const io = readline.createInterface({ input: process.stdin, output: process.stdout });
function renderDashboard() {
    console.log(`\n🌟 === Ina_jiang 专属自动化矩阵总控 === 🌟\n`);
    APP_REGISTRY.forEach(app => console.log(`   [${app.id}] 启动: ${app.name}`));
    console.log(`   [A] ⚡ 一键执行所有项目`);
    console.log(`   [Q] 🔌 退出系统`);
    console.log(`\n------------------------------------------------------`);
    io.question('👉 请输入指令 (1-5/A/Q): ', async (cmd) => {
        const instruction = cmd.trim().toUpperCase();
        if (instruction === 'Q') { console.log('🔌 系统离线。'); io.close(); return; }
        if (instruction === 'A') { for (const app of APP_REGISTRY) { try { await executeSandboxedApp(app, 'batch'); } catch (e) { break; } } }
        else { const targetApp = APP_REGISTRY.find(a => a.id === instruction); if (targetApp) await executeSandboxedApp(targetApp, 'single').catch(() => {}); }
        setTimeout(renderDashboard, 800);
    });
}
checkAndInitializeDatabase().then(renderDashboard).catch(console.error);
