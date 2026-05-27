// C:\Ina_jiang\App3_Super_Admin\controller.cjs
const path = require('path');

// 1. 引入全局配置与底层工具
const ENV_CONFIG = require('../00_Shared_Config/env_config.cjs');
const { launchBrowser } = require('../00_Shared_Utils/browser_manager.cjs');

// 2. 引入当前 App 下的纯业务逻辑模块
const module04 = require('./04-Viomi_DBS_Ultimate_Consumables.cjs');
// const module01 = require('./01-API_Network_Probe.cjs');
// const module02 = require('./02-Central_Inventory_Sync.cjs');
// const module03 = require('./03-Inventory_Risk_Analyzer.cjs');

const appName = path.basename(__dirname);

async function main() {
    console.log(`\n🚀 [${appName}] 业务模块已启动！`);
    console.log(`🔗 已自动连接共享数据库: ${ENV_CONFIG.DATABASE_PATH}`);

    if (!process.env.VIOMI_USERNAME || !process.env.VIOMI_PASSWORD) {
        console.log(`ℹ️ 未检测到 VIOMI_USERNAME / VIOMI_PASSWORD，跳过需要登录的 App3 浏览器任务。`);
        process.exit(0);
    }

    if (typeof module04.getPendingTaskCount === 'function' && module04.getPendingTaskCount() === 0) {
        console.log(`✅ App3 DBS 基础资料暂无缺口任务，无需启动浏览器。`);
        process.exit(0);
    }

    // 3. 启动全局浏览器上下文 (应用底层指纹隔离策略)
    const browserContext = await launchBrowser({
        profileDir: path.join(ENV_CONFIG.PROFILES_DIR, 'Default_Profile'),
        headless: false, // 调试期间可以设为 false 观看抓取过程
        downloadsPath: ENV_CONFIG.DOWNLOADS_DIR,
        platform: 'jd'   // 默认应用京东的防爬策略隔离
    });

    try {
        // 4. 调度指定的业务模块执行干活 (这里以 04 模块为例)
        await module04.run(browserContext);
        
    } catch (error) {
        console.error(`❌ [${appName}] 捕获到执行异常:`, error);
    } finally {
        // 5. 安全清理与退出
        await browserContext.close();
        console.log(`🏁 [${appName}] 任务执行完毕，退出并交还控制权。`);
        process.exit(0); 
    }
}

main();
