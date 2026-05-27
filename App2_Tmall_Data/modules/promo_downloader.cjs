const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const xlsx = require('xlsx'); 
const AdmZip = require('adm-zip');
const iconv = require('iconv-lite'); 
const Database = require('better-sqlite3'); 

// 🔗 接入全局配置
const { PATHS } = require('../../00_Shared_Config/env_config.cjs');
const MIN_PROMO_ROWS_PER_DAY = Number(process.env.PROMO_MIN_ROWS_PER_DAY || 5);

function getFormattedDate(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays); 
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getRecentPromoDates(days = 15) {
    const dates = [];
    const today = new Date();
    for (let i = 1; i <= days; i++) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        dates.push(formatDate(d));
    }
    return dates;
}

function addDays(dateStr, delta) {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setDate(d.getDate() + delta);
    return formatDate(d);
}

function groupContinuousDates(dates) {
    const sorted = [...dates].sort();
    const ranges = [];

    for (const dateStr of sorted) {
        const last = ranges[ranges.length - 1];
        if (last && addDays(last.end, 1) === dateStr) {
            last.end = dateStr;
            last.dates.push(dateStr);
        } else {
            ranges.push({ start: dateStr, end: dateStr, dates: [dateStr] });
        }
    }

    return ranges;
}

function getExistingPromoDates() {
    if (!fs.existsSync(PATHS.DB_FILE)) return new Set();

    let db;
    try {
        db = new Database(PATHS.DB_FILE, { readonly: true, fileMustExist: true });
        const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tmall_promotion_stats'").get();
        if (!table) return new Set();

        const rows = db.prepare(`
            SELECT record_date AS recordDate, COUNT(*) AS rowCount
            FROM tmall_promotion_stats
            WHERE record_date IS NOT NULL
            GROUP BY record_date
        `).all();
        const weakRows = rows.filter(row => Number(row.rowCount || 0) < MIN_PROMO_ROWS_PER_DAY);
        if (weakRows.length > 0) {
            console.log(`   ⚠️ 万相台有 ${weakRows.length} 天记录数不足，将重新补下载: ${weakRows.map(row => `${String(row.recordDate).slice(0, 10)}(${row.rowCount})`).join(', ')}`);
        }
        return new Set(rows
            .filter(row => Number(row.rowCount || 0) >= MIN_PROMO_ROWS_PER_DAY)
            .map(row => String(row.recordDate).slice(0, 10)));
    } catch (e) {
        console.log(`   ⚠️ 读取万相台数据库日期失败，将按缺失处理: ${e.message}`);
        return new Set();
    } finally {
        if (db) db.close();
    }
}

function normalizeDate(dateStr) {
    if (!dateStr) return '';
    if (String(dateStr).includes('/')) {
        const [m, d, y] = String(dateStr).split('/'); 
        return `${y.length === 2 ? '20' + y : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return String(dateStr);
}

async function getPageHint(page) {
    return await page.evaluate(() => {
        const text = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\s+/g, ' ').trim();
        return {
            title: document.title,
            url: location.href,
            text: text.slice(0, 260)
        };
    }).catch(() => ({ title: '', url: page.url(), text: '' }));
}

async function waitForPageReadyOrLogin(page, timeout = 180000) {
    const deadline = Date.now() + timeout;
    let prompted = false;

    while (Date.now() < deadline) {
        const hint = await getPageHint(page);
        const isLoginPage = /login|passport|login.taobao|login.tmall|login.alimama/.test(hint.url);
        const needsLogin = /登录|扫码|验证|验证码|滑块/.test(hint.text);
        const hasReportPageText = /下载报表|导出报表|报表|展现|点击|花费|消耗/.test(hint.text);

        if (isLoginPage || needsLogin) {
            if (!prompted) {
                console.log('\n⚠️ 检测到登录或安全验证，请在弹出的浏览器中完成后等待脚本继续...');
                prompted = true;
            }
            await page.waitForTimeout(3000);
            continue;
        }

        if (hasReportPageText || hint.url.includes('one.alimama.com')) return hint;
        await page.waitForTimeout(2000);
    }

    const hint = await getPageHint(page);
    throw new Error(`万相台页面长时间未就绪。当前页面: ${hint.title} ${hint.url}`);
}

async function clickVisibleText(page, keywords, options = {}) {
    const timeout = options.timeout || 60000;
    const exact = options.exact || false;
    const label = options.label || keywords.join('/');
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
        for (const frame of page.frames()) {
            const result = await frame.evaluate(({ keywords, exact }) => {
                const normalize = (value) => String(value || '').replace(/\s+/g, '').trim();
                const isVisible = (el) => {
                    const style = window.getComputedStyle(el);
                    const rect = el.getBoundingClientRect();
                    return style && style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
                };
                const isDisabled = (el) => {
                    const button = el.closest('button,[role="button"],a') || el;
                    return button.disabled || button.getAttribute('aria-disabled') === 'true' || String(button.className).includes('disabled');
                };
                const elements = Array.from(document.querySelectorAll('button,a,[role="button"],span,div,input,td'));

                for (const keyword of keywords) {
                    const needle = normalize(keyword);
                    const matches = elements.map((el) => {
                        const text = normalize(el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || el.title);
                        const clickable = el.closest('button,a,[role="button"]') || el;
                        const isNativeClickable = ['BUTTON', 'A', 'INPUT'].includes(el.tagName) || el.getAttribute('role') === 'button';
                        return { el, text, clickable, score: isNativeClickable ? 2 : (clickable !== el ? 1 : 0) };
                    }).filter((item) => {
                        if (!item.text || !isVisible(item.el) || isDisabled(item.el)) return false;
                        if (exact) return item.text === needle;
                        return item.text.includes(needle) && item.text.length <= Math.max(needle.length + 40, 80);
                    }).sort((a, b) => b.score - a.score || a.text.length - b.text.length);

                    const match = matches[0];
                    const target = match && match.el;

                    if (target) {
                        const clickable = match.clickable;
                        clickable.scrollIntoView({ block: 'center', inline: 'center' });
                        clickable.click();
                        return { ok: true, keyword, text: match.text };
                    }
                }

                return { ok: false };
            }, { keywords, exact }).catch(() => ({ ok: false }));

            if (result.ok) {
                console.log(`   ✅ 已点击【${result.keyword}】`);
                return result;
            }
        }

        await page.waitForTimeout(1500);
    }

    const hint = await getPageHint(page);
    throw new Error(`未找到可点击的【${label}】。当前页面: ${hint.title} ${hint.url}；可见内容片段: ${hint.text}`);
}

async function saveDownloadDiagnostics(page, startDate, endDate) {
    const stamp = `${startDate}_${endDate}_${Date.now()}`;
    const txtPath = path.join(PATHS.DOWNLOADS, `wxt_download_center_${stamp}.txt`);
    const pngPath = path.join(PATHS.DOWNLOADS, `wxt_download_center_${stamp}.png`);

    const hint = await getPageHint(page);
    const bodyText = await page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
    fs.writeFileSync(txtPath, [
        `title=${hint.title}`,
        `url=${hint.url}`,
        '',
        bodyText
    ].join('\n'), 'utf8');
    await page.screenshot({ path: pngPath, fullPage: true }).catch(() => {});
    return { txtPath, pngPath };
}

async function clickDownloadTaskButton(page, startDate, endDate, timeout = 15000) {
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
        for (const frame of page.frames()) {
            const result = await frame.evaluate(({ startDate, endDate }) => {
                const normalize = (value) => String(value || '').replace(/\s+/g, '').trim();
                const dateTokens = [startDate, endDate]
                    .filter(Boolean)
                    .flatMap((date) => [date, date.replace(/-/g, '/'), date.replace(/-/g, '.')]);
                const isVisible = (el) => {
                    const style = window.getComputedStyle(el);
                    const rect = el.getBoundingClientRect();
                    return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
                };
                const isDisabled = (el) => {
                    const target = el.closest('button,[role="button"],a') || el;
                    return target.disabled || target.getAttribute('aria-disabled') === 'true' || String(target.className).includes('disabled');
                };
                const click = (target) => {
                    target.scrollIntoView({ block: 'center', inline: 'center' });
                    ['mouseover', 'mousedown', 'mouseup', 'click'].forEach((type) => {
                        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
                    });
                    if (typeof target.click === 'function') target.click();
                };
                const findDownloadButton = (root) => {
                    const elements = Array.from(root.querySelectorAll('button,a,[role="button"],span,div'));
                    return elements.map((el) => {
                        const text = normalize(el.innerText || el.textContent || el.getAttribute('aria-label') || el.title);
                        const clickable = el.closest('button,a,[role="button"]') || el;
                        return { el, clickable, text };
                    }).filter((item) => {
                        if (!item.text || !isVisible(item.el) || isDisabled(item.el)) return false;
                        if (item.text.includes('下载中心')) return false;
                        return item.text === '下载'
                            || item.text === '点击下载'
                            || item.text === '重新下载'
                            || item.text === '下载报表'
                            || item.text.includes('下载文件')
                            || item.text.includes('下载报表');
                    }).sort((a, b) => a.text.length - b.text.length)[0];
                };

                const scopes = Array.from(document.querySelectorAll('tr,li,[class*="row"],[class*="Row"],[class*="item"],[class*="Item"],[class*="task"],[class*="Task"],div'))
                    .filter(isVisible)
                    .map((el) => {
                        const text = normalize(el.innerText || el.textContent);
                        const hasDate = dateTokens.some((date) => text.includes(date));
                        const done = /已完成|生成成功|下载|完成/.test(text);
                        const pending = /生成中|处理中|排队|等待|进行中/.test(text);
                        const relevant = hasDate || /报表|任务|下载|生成|完成|item_promotion|推广/.test(text);
                        return { el, text, hasDate, done, pending, relevant };
                    })
                    .filter((item) => item.text && item.relevant)
                    .sort((a, b) => {
                        const scoreA = (a.hasDate ? 100 : 0) + (a.done ? 20 : 0) - Math.min(a.text.length / 200, 20);
                        const scoreB = (b.hasDate ? 100 : 0) + (b.done ? 20 : 0) - Math.min(b.text.length / 200, 20);
                        return scoreB - scoreA;
                    });

                for (const scope of scopes) {
                    const button = findDownloadButton(scope.el);
                    if (button) {
                        click(button.clickable);
                        return {
                            ok: true,
                            text: button.text,
                            scopeText: scope.text.slice(0, 180),
                            matchedDate: scope.hasDate
                        };
                    }
                }

                const elements = Array.from(document.querySelectorAll('button,a,[role="button"],span,div'));
                const matches = elements.map((el) => {
                    const text = normalize(el.innerText || el.textContent || el.getAttribute('aria-label') || el.title);
                    const clickable = el.closest('button,a,[role="button"]') || el;
                    return { el, clickable, text };
                }).filter((item) => {
                    if (!item.text || !isVisible(item.el) || isDisabled(item.el)) return false;
                    if (item.text.includes('下载中心')) return false;
                    return item.text === '下载'
                        || item.text === '点击下载'
                        || item.text === '重新下载'
                        || item.text === '下载报表'
                        || item.text.includes('下载文件')
                        || item.text.includes('下载报表');
                }).sort((a, b) => a.text.length - b.text.length);

                const match = matches[0];
                if (!match) {
                    const bodyText = normalize(document.body ? document.body.innerText : '');
                    const pending = /生成中|处理中|排队|等待|进行中/.test(bodyText);
                    const done = /已完成|生成成功|完成/.test(bodyText);
                    return { ok: false, pending, done, text: bodyText.slice(0, 220) };
                }

                click(match.clickable);
                return { ok: true, text: match.text, matchedDate: false };
            }, { startDate, endDate }).catch(() => ({ ok: false }));

            if (result.ok) {
                console.log(`   ✅ 已点击下载任务: ${result.text}${result.matchedDate ? '（匹配本次日期）' : ''}`);
                return result;
            }
        }

        await page.waitForTimeout(1500);
    }

    const hint = await getPageHint(page);
    throw new Error(`未找到可下载的报表任务。当前页面: ${hint.title} ${hint.url}；可见内容片段: ${hint.text}`);
}

async function downloadPromoReport(context, page, startDate, endDate) {
    const targetUrl = `https://one.alimama.com/index.html#!/report/item_promotion?rptType=item_promotion&isRequestedQztDefaultSet=1&startTime=${startDate}&endTime=${endDate}`;

    console.log(`\n   🎯 正在补万相台缺口: ${startDate} 至 ${endDate}`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForPageReadyOrLogin(page);

    console.log('   等待数据加载并提交报表...');
    await page.waitForTimeout(6000);
    await clickVisibleText(page, ['下载报表', '导出报表', '下载数据', '导出数据'], { timeout: 90000, label: '下载报表' });
    await page.waitForTimeout(1500);
    await clickVisibleText(page, ['确定', '确认', '提交'], { timeout: 30000, exact: false, label: '确认提交报表' }).catch(() => {
        console.log('   ℹ️ 未出现确认弹窗，按已提交继续进入下载中心。');
    });  

    console.log('   跳转下载中心，拦截压缩包...');
    const reportPagePromise = context.waitForEvent('page', { timeout: 15000 }).catch(() => null);
    await clickVisibleText(page, ['立即前往', '前往下载中心', '下载中心', '查看任务'], { timeout: 30000, label: '下载中心入口' }).catch(() => null);
    const reportPage = await reportPagePromise;
    const downloadPage = reportPage || page;
    await downloadPage.bringToFront(); 
    await downloadPage.waitForTimeout(5000);
    const downloadHint = await getPageHint(downloadPage);
    if (!/下载|任务|报表|生成|完成/.test(downloadHint.text)) {
        await downloadPage.goto('https://one.alimama.com/index.html#!/report/download', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    }
    await waitForPageReadyOrLogin(downloadPage);

    for (let i = 0; i < 24; i++) { 
        try {
            const downloadPromise = downloadPage.waitForEvent('download', { timeout: 30000 }).catch(() => null);
            await clickDownloadTaskButton(downloadPage, startDate, endDate, 15000);
            const download = await downloadPromise;
            if (download) return download;
            console.log('   ⚠️ 已点击下载任务，但还没有捕获到压缩包，继续刷新等待...');
        } catch (e) {
            const hint = await getPageHint(downloadPage);
            console.log(`   ⏳ 下载任务未就绪，第 ${i + 1}/24 次等待... 当前页面: ${hint.text.slice(0, 80)}`);
            await downloadPage.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
            await downloadPage.waitForTimeout(8000); 
        }
    }

    const diagnostic = await saveDownloadDiagnostics(downloadPage, startDate, endDate);
    throw new Error(`获取下载任务失败。已保存诊断: ${diagnostic.txtPath}`);
}

function readPromoSheetFromZip(zipPath) {
    const zip = new AdmZip(zipPath);
    const csvString = iconv.decode(zip.getEntries()[0].getData(), 'gbk');
    const workbook = xlsx.read(csvString, { type: 'string' });
    return xlsx.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { raw: false }); 
}

function savePromoRows(sheetData, fallbackDate, allowedDates) {
    if (sheetData.length === 0) return 0;

    const db = new Database(PATHS.DB_FILE); 
    try {
        db.exec(`CREATE TABLE IF NOT EXISTS tmall_promotion_stats (record_date TEXT, item_id TEXT, item_name TEXT, impressions INTEGER, clicks INTEGER, cost REAL, orders INTEGER, amount REAL, PRIMARY KEY (record_date, item_id))`);
        const insert = db.prepare(`INSERT OR REPLACE INTO tmall_promotion_stats (record_date, item_id, item_name, impressions, clicks, cost, orders, amount) VALUES (@date, @id, @name, @pv, @click, @cost, @ord, @amt)`);
        let inserted = 0;

        db.transaction((data) => {
            for (const row of data) {
                const cleanRow = {};
                for (let key in row) cleanRow[key.trim()] = typeof row[key] === 'string' ? row[key].trim() : row[key];
                const recordDate = normalizeDate(cleanRow['日期']) || fallbackDate;

                if (allowedDates && !allowedDates.has(recordDate)) continue;

                insert.run({
                    date: recordDate,  
                    id: String(cleanRow['主体ID'] || ''), name: String(cleanRow['主体名称'] || ''),
                    pv: parseInt(cleanRow['展现量']) || 0, click: parseInt(cleanRow['点击量']) || 0,
                    cost: parseFloat(cleanRow['花费']) || 0.0, ord: parseInt(cleanRow['总成交笔数']) || 0, amt: parseFloat(cleanRow['总成交金额']) || 0.0
                });
                inserted++;
            }
        })(sheetData);

        return inserted;
    } finally {
        db.close();
    }
}

async function runPromoDownload() {
    console.log("\n--- 🚀 天猫万相台推广数据引擎启动 ---");
    const profilePath = path.join(PATHS.ROOT, '00_Shared_Profiles', 'tmall_main_store');
    const allDates = getRecentPromoDates(15);
    const existingDates = getExistingPromoDates();
    const missingDates = allDates.filter(dateStr => !existingDates.has(dateStr));
    const missingRanges = groupContinuousDates(missingDates);
    let totalInserted = 0;

    console.log(`   🔎 数据库已覆盖 ${allDates.length - missingDates.length}/${allDates.length} 天万相台推广数据。`);

    if (missingDates.length === 0) {
        console.log('   🎉 近 15 天万相台推广数据已全部入库，无需重复下载。');
        return { missingDates, ranges: [], inserted: 0 };
    }

    console.log(`   🎯 仅补数据库缺失的 ${missingDates.length} 天: ${missingDates.join(', ')}`);
    
    let context;
    try {
        context = await chromium.launchPersistentContext(profilePath, { 
            headless: false, channel: 'msedge', viewport: { width: 1920, height: 1080 }, 
            ignoreDefaultArgs: ["--enable-automation"], args: ['--disable-blink-features=AutomationControlled'] 
        });
        await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => undefined }));

        for (const range of missingRanges) {
            const page = await context.newPage();
            const downloadObject = await downloadPromoReport(context, page, range.start, range.end);
            const tempZipPath = path.join(PATHS.DOWNLOADS, `temp_${Date.now()}.zip`);

            try {
                await downloadObject.saveAs(tempZipPath);
                const sheetData = readPromoSheetFromZip(tempZipPath);
                const inserted = savePromoRows(sheetData, range.end, new Set(range.dates));
                totalInserted += inserted;
                console.log(`   ✅ ${range.start} 至 ${range.end} 入库 ${inserted} 条推广数据。`);
            } finally {
                if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath);
                await page.close().catch(() => {});
            }
        }

        console.log(`   🎉 万相台推广缺口补齐完成，本次新增/更新 ${totalInserted} 条。`);
    } catch (e) {
        console.error('   ❌ 推广抓取运行出错:', e.message);
    } finally {
        if (context) await context.close();
    }

    return { missingDates, ranges: missingRanges, inserted: totalInserted };
}

module.exports = { runPromoDownload };
