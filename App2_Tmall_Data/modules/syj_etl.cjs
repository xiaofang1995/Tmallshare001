const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const csv = require('csv-parser');
const { Readable } = require('stream');
const Database = require('better-sqlite3'); 

const { PATHS } = require('../../00_Shared_Config/env_config.cjs');

const CACHE_FILE = path.join(__dirname, 'syj_cache.json');
const BACKUP_DIR = path.join(PATHS.DOWNLOADS, 'Backup_CSVs');

async function runSYJToDB() {
    console.log(`\n==================================================`);
    console.log(`🗄️ [生e经 ETL] 启动！(按文件名日期 + 核心四字段提取)`);
    console.log(`==================================================`);

    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });

    const files = fs.readdirSync(PATHS.DOWNLOADS).filter(f => f.startsWith('baobeitrans-') && f.endsWith('.csv'));
    let allParsedData = [];

    if (files.length > 0) {
        console.log(`   🔍 发现 ${files.length} 个新报表，开始按文件名提取日期...`);
        
        for (let file of files) {
            const filePath = path.join(PATHS.DOWNLOADS, file);
            process.stdout.write(`   🔄 正在提取: ${file} ... `);

            // 🌟 核心逻辑：从文件名提取日期作为主键 (例如 baobeitrans-2026-05-20.csv)
            const dateMatch = file.match(/(\d{4}-\d{2}-\d{2})/);
            const fileDate = dateMatch ? dateMatch[1] : '';

            if (!fileDate) {
                console.log(`❌ 文件名未包含标准日期格式，跳过该文件`);
                continue;
            }

            const buffer = fs.readFileSync(filePath);
            
            // 智能探测编码
            let content = buffer.toString('utf8');
            if (content.includes('')) {
                content = iconv.decode(buffer, 'gbk');
            }

            await new Promise((resolve, reject) => {
                Readable.from([content])
                    .pipe(csv())
                    .on('data', (row) => {
                        // 清除键名中的隐形乱码
                        const cleanRow = {};
                        for (let key in row) {
                            const cleanKey = key.replace(/[\s\uFEFF\xA0]/g, '');
                            cleanRow[cleanKey] = row[key];
                        }

                        // 🎯 精准提取你要求的 4 个字段
                        let rawId = cleanRow['宝贝ID'] || '';
                        let rawLink = cleanRow['宝贝链接'] || '';
                        let rawAmount = cleanRow['销售额'] || '0';
                        let rawVolume = cleanRow['销售量'] || '0';

                        // 数据清洗
                        let cleanId = String(rawId).replace(/[^a-zA-Z0-9]/g, '');
                        let cleanLink = String(rawLink).trim();
                        let cleanAmount = parseFloat(String(rawAmount).replace(/[^0-9.]/g, '')) || 0;
                        let cleanVolume = parseInt(String(rawVolume).replace(/[^0-9]/g, ''), 10) || 0;

                        if (cleanId) {
                            allParsedData.push({ 
                                dateStr: fileDate, // 使用文件名提取的日期
                                itemId: cleanId, 
                                itemLink: cleanLink,
                                salesAmount: cleanAmount, 
                                salesVolume: cleanVolume 
                            });
                        }
                    })
                    .on('end', resolve)
                    .on('error', reject);
            });

            // 提取完毕，移动到备份文件夹
            fs.renameSync(filePath, path.join(BACKUP_DIR, file));
            console.log(`解析成功并已备份`);
        }

        // 保存缓存
        fs.writeFileSync(CACHE_FILE, JSON.stringify(allParsedData, null, 2), 'utf8');

    } else if (fs.existsSync(CACHE_FILE)) {
        console.log(`   ♻️ 读取 syj_cache.json ...`);
        allParsedData = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    } else {
        console.log(`   ⚠️ 无可处理的数据，跳过。`);
        return;
    }

    // --- 写入数据库阶段 ---
    const db = new Database(PATHS.DB_FILE);
    try {
        // 🌟 新增了 item_link 字段
        db.exec(`
            CREATE TABLE IF NOT EXISTS syj_daily_sales (
                data_date TEXT,
                item_id TEXT,
                item_link TEXT,
                sales_amount REAL,
                sales_volume INTEGER,
                PRIMARY KEY (data_date, item_id)
            )
        `);

        const insertStmt = db.prepare(`INSERT OR REPLACE INTO syj_daily_sales (data_date, item_id, item_link, sales_amount, sales_volume) VALUES (?, ?, ?, ?, ?)`);

        db.transaction((data) => {
            for (let item of data) {
                insertStmt.run(item.dateStr, item.itemId, item.itemLink, item.salesAmount, item.salesVolume);
            }
        })(allParsedData);

        console.log(`   ✅ 成功入库 ${allParsedData.length} 条数据！`);
    } catch (error) {
        console.error(`   ❌ 写入失败:`, error.message);
    } finally {
        db.close();
    }
}

module.exports = { runSYJToDB };