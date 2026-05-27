const { chromium } = require('playwright-extra');
const stealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');
const path = require('path');
const createCsvWriter = require('csv-writer').createObjectCsvWriter;

// === 🔗 接入 Ina_jiang 全局总控配置 ===
const { PATHS } = require('../00_Shared_Config/env_config.cjs');

chromium.use(stealthPlugin());

// ================= 配置区 =================
const SEARCH_KEYWORD = '港大 硕士 申请';
const RUN_MODE = process.env.INA_RUN_MODE || 'single';
const MAX_POSTS_TO_CHECK = Number(process.env.XHS_MAX_POSTS || (RUN_MODE === 'batch' ? 5 : 50));
const HEADLESS = process.env.XHS_HEADLESS
    ? process.env.XHS_HEADLESS !== 'false'
    : RUN_MODE === 'batch';
const INTENT_KEYWORDS = ['求带', '中介', '收费', '双非', '想去', '蹲', '咨询', '机构', '背景', '均分', '多少钱'];

// === 🔄 动态路径重定向 ===
// 将登录状态与抓取结果统一收归到 00_ 的共享文件夹中
const AUTH_FILE = path.join(PATHS.DATABASE_DIR, 'xhs_auth.json');
const CLIENTS_FILE = path.join(PATHS.DOWNLOADS, 'high_intent_clients_v3.csv'); 

const csvWriter = createCsvWriter({
    path: CLIENTS_FILE,
    header: [
        { id: 'postTitle', title: '来源帖子标题' },
        { id: 'clientName', title: '客户昵称' },
        { id: 'commentTime', title: '留言时间' }, 
        { id: 'comment', title: '客户留言内容' },
        { id: 'intentLevel', title: '意向标签' },
        { id: 'profileLink', title: '客户主页直达链接' } 
    ],
    append: true
});

const randomSleep = async (min = 3000, max = 7000) => {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    return new Promise(resolve => setTimeout(resolve, delay));
};

const simulateHumanMouse = async (page) => {
    try {
        const x = Math.floor(Math.random() * 300) + 100;
        const y = Math.floor(Math.random() * 300) + 100;
        await page.mouse.move(x, y, { steps: 5 });
    } catch (e) {}
};

// ================= 核心执行引擎 =================
(async () => {
    console.log('\n🚀 [1号项目：留学自动化获客系统] 已受总控调度启动！');
    console.log(`🔗 数据统一输出口: ${PATHS.DOWNLOADS}\n`);
    console.log('--- 启动【一周内新鲜留言·老帖捡漏收割机】---');

    let hasAuth = fs.existsSync(AUTH_FILE);
    if (!hasAuth && RUN_MODE === 'batch') {
        console.log('[App1] Batch mode skipped: xhs_auth.json is missing, please run App1 once manually to login.');
        process.exit(0);
    }

    let browser;
    try {
        browser = await chromium.launch({
            headless: HEADLESS,
            args: HEADLESS ? [] : ['--start-maximized']
        });
    } catch (error) {
        if (RUN_MODE === 'batch' && /(EPERM|EACCES)/i.test(error.message || '')) {
            console.log('[App1] Batch mode skipped: browser launch is blocked in the current environment.');
            process.exit(0);
        }
        throw error;
    }
    const context = await browser.newContext({
        viewport: HEADLESS ? { width: 1366, height: 900 } : null,
        storageState: hasAuth ? AUTH_FILE : undefined,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    });

    await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    const page = await context.newPage();

    if (!hasAuth) {
        console.log('⚠️ 未检测到凭证，请扫码登录（限时60秒）...');
        await page.goto('https://www.xiaohongshu.com/explore', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(60000); 
        await context.storageState({ path: AUTH_FILE });
    }

    console.log(`🎯 正在前往搜索页搜索爆款帖：【${SEARCH_KEYWORD}】...`);
    const targetSearchUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(SEARCH_KEYWORD)}&source=web_search_box`;
    await page.goto(targetSearchUrl, { waitUntil: 'domcontentloaded' });
    await randomSleep(4000, 6000);

    const isLoginPopupVisible = await page.evaluate(() => {
        const text = document.body.innerText;
        return !!document.querySelector('.login-container') || text.includes('登录后查看搜索结果') || text.includes('请通过验证');
    }).catch(() => false); 

    if (isLoginPopupVisible) {
        console.log('🚨 警告：触发安全验证！请火速拿起手机扫码（限时60秒）...');
        await page.waitForTimeout(60000); 
        await context.storageState({ path: AUTH_FILE }); 
        await page.reload({ waitUntil: 'domcontentloaded' });
        await randomSleep(3000, 5000);
    }

    console.log('⏳ 等待帖子卡片渲染...');
    await page.waitForSelector('section.note-item', { timeout: 15000 }).catch(() => {});

    let checkedCount = 0;

    while (checkedCount < MAX_POSTS_TO_CHECK) {
        const noteLinks = page.locator('section.note-item');
        const currentNoteCount = await noteLinks.count().catch(() => 0); 

        console.log(`\n👀 当前屏幕发现 ${currentNoteCount} 个爆款帖子，开始潜入寻找【一周内】新鲜留言...`);

        if (currentNoteCount === 0) {
            await page.evaluate(() => window.scrollBy(0, window.innerHeight * 1.5)).catch(() => {});
            await randomSleep(3000, 5000);
            checkedCount++; 
            continue;
        }

        for (let i = 0; i < currentNoteCount && checkedCount < MAX_POSTS_TO_CHECK; i++) {
            checkedCount++;
            
            if (checkedCount > 1 && checkedCount % 10 === 0) {
                console.log(`\n☕ 摸鱼防风控：挂机休息中...`);
                await page.waitForTimeout(Math.floor(Math.random() * 30000) + 20000);
            }

            console.log(`\n🔍 [${checkedCount}/${MAX_POSTS_TO_CHECK}] 潜入第 ${i + 1} 个帖子...`);

            try {
                await simulateHumanMouse(page);
                const [newPage] = await Promise.all([
                    context.waitForEvent('page', { timeout: 12000 }), 
                    noteLinks.nth(i).click({ button: 'middle' }) 
                ]).catch(() => [null]);

                if (!newPage) continue;

                await newPage.waitForLoadState('domcontentloaded');
                await randomSleep(4000, 8000); 

                const postTitle = await newPage.title().catch(() => '未知标题');
                console.log(`📖 正在扫描帖子: ${postTitle.split('-')[0].trim()}`);

                await newPage.mouse.wheel(0, 400).catch(() => {});
                await randomSleep(2000, 3000);
                await newPage.mouse.wheel(0, 500).catch(() => {});
                await randomSleep(1500, 3000);

                const comments = await newPage.$$eval('.comment-item', (items) => {
                    return items.map(item => {
                        const authorEl = item.querySelector('.author');
                        const contentEl = item.querySelector('.content');
                        const linkEl = item.querySelector('a');
                        
                        const dateEl = item.querySelector('.date') || item.querySelector('.time') || item.querySelector('.bottom-info');
                        let timeText = dateEl ? dateEl.innerText.trim() : '未知时间';

                        return {
                            clientName: authorEl ? authorEl.innerText.trim() : '未知',
                            comment: contentEl ? contentEl.innerText.trim() : '',
                            commentTime: timeText,
                            profileLink: linkEl ? `https://www.xiaohongshu.com${linkEl.getAttribute('href')}` : '未抓取'
                        };
                    });
                }).catch(() => []);

                const validClients = comments.filter(c => {
                    if (c.comment.length === 0 || c.comment.length > 200) return false;
                    const isWithinAWeek = /(刚刚|分钟|小时|今天|昨天|[1-7]天前)/.test(c.commentTime);
                    return isWithinAWeek;
                }).map(c => {
                    let intent = null;
                    for (let keyword of INTENT_KEYWORDS) {
                        if (c.comment.includes(keyword)) {
                            intent = `⭐ ${keyword}`;
                            break;
                        }
                    }
                    return intent ? { 
                        postTitle: postTitle, 
                        clientName: c.clientName, 
                        commentTime: c.commentTime, 
                        comment: c.comment, 
                        intentLevel: intent, 
                        profileLink: c.profileLink 
                    } : null;
                }).filter(item => item !== null);

                if (validClients.length > 0) {
                    if (!fs.existsSync(CLIENTS_FILE)) fs.writeFileSync(CLIENTS_FILE, '\uFEFF');
                    await csvWriter.writeRecords(validClients);
                    console.log(`💰 🔥 成功捞到 ${validClients.length} 个【一周内】的高意向新鲜留言！`);
                    validClients.forEach(v => console.log(`   -> [${v.commentTime}] ${v.clientName}: ${v.comment.substring(0, 15)}...`));
                } else {
                    console.log(`💨 帖子留言不属于近一周内，或没有触发目标关键词。`);
                }

                await newPage.close().catch(() => {});

            } catch (error) {
                console.log(`⚠️ 异常：${error.message}`);
            }

            await randomSleep(5000, 9000); 
        }

        console.log('⏬ 下拉加载更多爆款老帖...');
        await page.evaluate(() => window.scrollBy(0, window.innerHeight * 1.5)).catch(() => {});
        await randomSleep(4000, 6000);
    }

    console.log(`\n🏁 扫描完毕！所有符合条件的线索已安全存入 ${PATHS.DOWNLOADS}`);
    await browser.close();
    
    // === 任务完成，平滑退出交还控制权 ===
    process.exit(0);
})();
