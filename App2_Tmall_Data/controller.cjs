// 引入模块
const { runSYJDownload } = require('./modules/syj_downloader.cjs');
const { runPromoDownload } = require('./modules/promo_downloader.cjs');
const { runSYJToDB } = require('./modules/syj_etl.cjs'); 
const { startDashboard } = require('./modules/bi_dashboard.cjs');
const { syncCategoryMapping } = require('./modules/category_sync.cjs'); // 🌟 新增

console.log(`\n======================================================`);
console.log(`🚀 [App 2: 天猫数据集成项目] 已受总控调度启动！`);
console.log(`======================================================\n`);

async function startTmallEngine() {
    try {
        console.log(`\n🔍 正在进行智能补缺：按数据库已有日期判断需要补哪些数据...`);

        console.log(`\n▶️ 阶段 1: 启动【生e经数据】自动巡检与缺口下载...`);
        const syjResult = await runSYJDownload(); 

        if (syjResult && syjResult.needsEtl) {
            console.log(`\n▶️ 阶段 1.5: 启动【数据消化系统】，将缺口 CSV 拆解入库...`);
            await runSYJToDB(); 
        } else {
            console.log(`\n⏩ 阶段 1.5: 生e经无待入库 CSV，跳过消化入库。`);
        }

        console.log(`\n▶️ 阶段 2: 启动【万相台推广花费与产出】缺口提取...`);
        await runPromoDownload(); 

        // 🌟 新增：在启动看板之前，先把最新的 Excel 类目表刷进数据库
        console.log(`\n▶️ 阶段 3: 启动【类目映射同步】...`);
        syncCategoryMapping();

        if (process.env.INA_RUN_MODE === 'batch') {
            console.log(`\n🏁 [数据链就绪] 批处理模式不常驻看板，继续交还总控。`);
            process.exit(0);
        }

        console.log(`\n🏁 [数据链就绪] 正在全自动唤醒本地数据看板服务器...`);
        startDashboard();

    } catch (error) {
        console.error(`\n❌ [致命异常] 天猫数据链路崩溃:`, error);
        process.exit(1);
    }
}

startTmallEngine();
