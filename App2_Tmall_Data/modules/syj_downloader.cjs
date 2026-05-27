const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();
const path = require('path');
const fs = require('fs');
const iconv = require('iconv-lite');
const Database = require('better-sqlite3');

// 🔗 接入全局配置
const { PATHS } = require('../../00_Shared_Config/env_config.cjs');

chromium.use(stealth);

const QIANNIU_URL = 'https://myseller.taobao.com/home.htm'; 
const downloadPath = PATHS.DOWNLOADS; // 统一输出到共享下载区
const profilePath = path.join(PATHS.ROOT, '00_Shared_Profiles', 'taobao_syj_profile'); // 统一配置区
const MIN_SYJ_ROWS_PER_DAY = Number(process.env.SYJ_MIN_ROWS_PER_DAY || 20);

const sleep = (min, max) => new Promise(res => setTimeout(res, Math.floor(Math.random() * (max - min + 1)) + min));

function getRecent30Days() {
    const dates = [];
    const today = new Date();
    for (let i = 1; i <= 30; i++) { 
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        dates.push(`${yyyy}-${mm}-${dd}`);
    }
    return dates;
}

function getExistingSYJDates() {
    if (!fs.existsSync(PATHS.DB_FILE)) return new Set();

    let db;
    try {
        db = new Database(PATHS.DB_FILE, { readonly: true, fileMustExist: true });
        const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'syj_daily_sales'").get();
        if (!table) return new Set();

        const rows = db.prepare(`
            SELECT data_date AS dataDate, COUNT(*) AS rowCount
            FROM syj_daily_sales
            WHERE data_date IS NOT NULL
            GROUP BY data_date
        `).all();
        const weakRows = rows.filter(row => Number(row.rowCount || 0) < MIN_SYJ_ROWS_PER_DAY);
        if (weakRows.length > 0) {
            console.log(`   ⚠️ 生意经有 ${weakRows.length} 天记录数不足，将重新补下载: ${weakRows.map(row => `${String(row.dataDate).slice(0, 10)}(${row.rowCount})`).join(', ')}`);
        }
        return new Set(rows
            .filter(row => Number(row.rowCount || 0) >= MIN_SYJ_ROWS_PER_DAY)
            .map(row => String(row.dataDate).slice(0, 10)));
    } catch (e) {
        console.log(`   ⚠️ 读取生意经数据库日期失败，将按缺失处理: ${e.message}`);
        return new Set();
    } finally {
        if (db) db.close();
    }
}

function appendDateToCSV(filePath, dateStr) {
    try {
        const buffer = fs.readFileSync(filePath);
        let content = iconv.decode(buffer, 'gbk'); 
        let lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i].replace(/\r$/, '');
            if (line.trim() === '') continue; 
            if (i === 0) {
                lines[i] = line + ',数据日期\r';
            } else {
                lines[i] = line + `,"${dateStr}"\r`;
            }
        }
        fs.writeFileSync(filePath, iconv.encode(lines.join('\n'), 'gbk')); 
        console.log(`   🗃️ [清洗完成] 成功追加【数据日期】列: ${dateStr}`);
    } catch (e) {
        console.log(`   ⚠️ CSV处理失败: ${e.message}`);
    }
}

const snipeKeyword = async (page, keywords) => {
    const frames = [page, ...page.frames()];
    for (const frame of frames) { 
        const result = await frame.evaluate((kwList) => {
            const normalize = (value) => String(value || '').replace(/\s+/g, '').trim();
            const isVisible = (el) => {
                const style = window.getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
            };
            const clickElement = (el) => {
                const target = el.closest('button,a,[role="button"],input') || el;
                target.scrollIntoView({ block: 'center', inline: 'center' });
                ['mouseover', 'mousedown', 'mouseup', 'click'].forEach((type) => {
                    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
                });
                return target;
            };
            for (let kw of kwList) {
                const needle = normalize(kw);
                let els = Array.from(document.querySelectorAll('a, span, button, li, div, input, td,[role="button"]')).filter(e => {
                    const text = normalize(e.value || e.innerText || e.textContent || e.getAttribute('aria-label') || e.title);
                    return text && text === needle;
                });
                let target = els.find(isVisible);
                if (!target) {
                    const includesEls = Array.from(document.querySelectorAll('a, span, button, li, div, td,[role="button"]')).filter(e => {
                        const text = normalize(e.innerText || e.textContent || e.getAttribute('aria-label') || e.title);
                        return text && text.includes(needle) && text.length <= Math.max(needle.length + 20, 40);
                    });
                    const innermost = includesEls.filter(e => !Array.from(e.children).some(child => normalize(child.innerText || child.textContent).includes(needle)));
                    target = innermost.find(isVisible);
                }
                if (target) {
                    const clicked = clickElement(target);
                    return { ok: true, keyword: kw, text: normalize(clicked.innerText || clicked.textContent || clicked.value || clicked.title) };
                }
            }
            return { ok: false };
        }, keywords).catch(() => ({ ok: false }));
        if (result.ok) return result;
    }
    return null;
};

const setCalendarDate = async (page, targetDate) => {
    const frames = [page, ...page.frames()];
    for (const frame of frames) { 
        const success = await frame.evaluate((dateStr) => {
            try {
                if (document.calendar && typeof changeday === 'function') {
                    const rawDate = dateStr.replace(/-/g, ''); 
                    document.calendar.someday.value = dateStr; 
                    document.calendar.dd.value = rawDate;
                    document.calendar.somedayrange1.value = '';
                    document.calendar.somedayrange2.value = '';
                    changeday(0); 
                    return true;
                }
            } catch(e) {}
            return false;
        }, targetDate).catch(() => false);
        if (success) return true;
    }
    return false;
};

async function runSYJDownload() {
    console.log(`\n--- 🛡️ 生e经数据管家 V5.5 启动 ---`); 

    const allDates = getRecent30Days();
    const existingDates = getExistingSYJDates();
    const missingDates = allDates.filter(dateStr => !existingDates.has(dateStr));
    const backupDir = path.join(PATHS.DOWNLOADS, 'Backup_CSVs');
    const localFileDates = missingDates.filter(dateStr => fs.existsSync(path.join(downloadPath, `baobeitrans-${dateStr}.csv`)));
    const backupFileDates = missingDates.filter(dateStr => (
        !fs.existsSync(path.join(downloadPath, `baobeitrans-${dateStr}.csv`)) &&
        fs.existsSync(path.join(backupDir, `baobeitrans-${dateStr}.csv`))
    ));
    const pendingDates = missingDates.filter(dateStr => !localFileDates.includes(dateStr) && !backupFileDates.includes(dateStr));

    console.log(`   🔎 数据库已覆盖 ${allDates.length - missingDates.length}/${allDates.length} 天生意经数据。`);

    if (missingDates.length === 0) {
        console.log(`   🎉 完美！近 30 天生意经数据已全部入库，无需重复下载。`); 
        return { missingDates, downloadedDates: [], localFileDates: [], restoredDates: [], needsEtl: false };
    }

    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
    for (const dateStr of backupFileDates) {
        const sourcePath = path.join(backupDir, `baobeitrans-${dateStr}.csv`);
        const targetPath = path.join(downloadPath, `baobeitrans-${dateStr}.csv`);
        if (!fs.existsSync(targetPath)) fs.copyFileSync(sourcePath, targetPath);
    }

    if (localFileDates.length > 0 || backupFileDates.length > 0) {
        console.log(`   📦 发现 ${localFileDates.length + backupFileDates.length} 天缺口已有本地 CSV，将直接入库，不重复下载。`);
    }

    if (pendingDates.length === 0) {
        console.log(`   ✅ 缺失日期已有本地文件，跳过浏览器抓取。`);
        return { missingDates, downloadedDates: [], localFileDates, restoredDates: backupFileDates, needsEtl: true };
    }

    console.log(`   🎯 仅下载数据库缺失的 ${pendingDates.length} 天: ${pendingDates.join(', ')}`);

    let context;
    const downloadedDates = [];
    try {
        context = await chromium.launchPersistentContext(profilePath, {
            headless: false,       
            viewport: { width: 1440, height: 900 },
            acceptDownloads: true, 
            args: ['--start-maximized', '--disable-blink-features=AutomationControlled', '--no-sandbox'],
            ignoreDefaultArgs: ["--enable-automation"] 
        });
        const page = await context.newPage(); 
        const safeGoto = async (url) => { try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) {} };

        console.log(`   🌐 访问千牛大本营...`);
        await safeGoto(QIANNIU_URL);
        await page.waitForTimeout(3000); 
        
        let alerted = false;
        while (true) {
            const url = page.url();
            const hasSlider = await page.locator('.sufei-dialog-content, #nc_1_wrapper, .baxia-dialog').isVisible().catch(()=>false); 
            if (url.includes('login') || url.includes('passport') || hasSlider) {
                if (!alerted) { console.log("\n🚨🚨🚨 [警报] 发现登录页！请立刻扫码登录！"); alerted = true; }
                await sleep(3000, 3000);
            } else if (url.includes('myseller.taobao.com')) { break; } 
            else { await sleep(2000, 2000); }
        }
        
        console.log(`   🚀 携令牌直达生e经【宝贝分析】...`);
        await safeGoto('https://f1.shengejing.com/index.php?tab=12'); 
        await page.waitForTimeout(6000);

        let inBaobei = await page.evaluate(() => {
            const frames = [window, ...Array.from(window.frames)];
            return frames.some(f => !!f.document.calendar); 
        }).catch(()=>false);

        if (!inBaobei) {
            await page.evaluate(() => window.location.href = 'https://f1.shengejing.com/index.php?tab=12').catch(()=>{}); 
            await page.waitForTimeout(8000); 
        }

        for (let i = 0; i < pendingDates.length; i++) {
            const targetDate = pendingDates[i];
            console.log(`\n   🎯 开始抓取: ${targetDate}`);
            
            const dateSelected = await setCalendarDate(page, targetDate);
            if (!dateSelected) {
                console.log(`   ⚠️ 未确认日期控件切到 ${targetDate}，继续尝试下载按钮。`);
            }
            await page.waitForTimeout(8000); 

            let downloadPromise = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
            let clickResult = null;
            let dlStartTime = Date.now();
            
            while (Date.now() - dlStartTime < 15000) {
                clickResult = await snipeKeyword(page, ['下载宝贝指标', '下载宝贝', '宝贝指标', '下载SKU销量', 'SKU销量', '导出CSV', '导出数据', '下载', '导出']); 
                if (clickResult) break;
                await page.waitForTimeout(1500);
            }

            if (clickResult) {
                console.log(`   ✅ 已触发下载按钮: ${clickResult.keyword}`);
                const download = await downloadPromise;
                if (download) {
                    const savePath = path.join(downloadPath, `baobeitrans-${targetDate}.csv`); 
                    await download.saveAs(savePath);
                    appendDateToCSV(savePath, targetDate);
                    downloadedDates.push(targetDate);
                } else {
                    console.log(`   ⚠️ 已点击下载，但 30 秒内没有捕获到文件，请检查页面是否弹出二次确认或权限提示。`);
                }
            } else {
                console.log(`   ⚠️ 未找到生意经下载按钮，跳过 ${targetDate}。`);
            }
            await sleep(4000, 6000);
        }
    } catch (e) {
        console.error(`   ❌ 异常: ${e.message}`);
    } finally {
        if (context) await context.close();
    }

    return {
        missingDates,
        downloadedDates,
        localFileDates,
        restoredDates: backupFileDates,
        needsEtl: downloadedDates.length > 0 || localFileDates.length > 0 || backupFileDates.length > 0
    };
}

module.exports = { runSYJDownload };
