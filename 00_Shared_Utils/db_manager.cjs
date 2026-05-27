const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const config = require('../00_Shared_Config/env_config.cjs');

const DB_PATH = config.DATABASE_PATH || (config.PATHS && config.PATHS.DB_FILE);

if (!DB_PATH) {
    throw new Error('Cannot resolve database path from 00_Shared_Config/env_config.cjs');
}

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const CENTRAL_DB = new Database(DB_PATH);

function pad2(value) {
    return String(value).padStart(2, '0');
}

function formatLocalDate(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatLocalDateTime(date = new Date()) {
    return `${formatLocalDate(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function get_completed_skus_from_db(platformName) {
    const completed = new Set();
    try {
        CENTRAL_DB.exec(`
            CREATE TABLE IF NOT EXISTS price_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                platform TEXT,
                url TEXT,
                product_name TEXT,
                sku_id TEXT,
                true_sku_id TEXT,
                platform_sku_id TEXT,
                sku_spec TEXT,
                group_price REAL,
                price REAL,
                limit_price REAL,
                status TEXT,
                record_time DATETIME,
                screenshot_path TEXT,
                sku_detailed_info TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(platform, sku_id, true_sku_id, platform_sku_id, record_time)
            )
        `);

        const today = formatLocalDate();
        const rows = CENTRAL_DB.prepare(`
            SELECT sku_id
            FROM price_history
            WHERE record_time LIKE ?
              AND platform = ?
              AND IFNULL(status, '') NOT LIKE '%错误%'
              AND IFNULL(status, '') NOT LIKE '%失败%'
        `).all(`${today}%`, platformName);

        rows.forEach(row => {
            if (row.sku_id) completed.add(row.sku_id);
        });
    } catch (e) {
        console.log(`   ⚠️ 数据库历史校验失败，将重新执行任务: ${e.message}`);
    }
    return completed;
}

function save_results_to_db(records) {
    if (!records || records.length === 0) return;

    CENTRAL_DB.exec(`
        CREATE TABLE IF NOT EXISTS price_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            platform TEXT,
            url TEXT,
            product_name TEXT,
            sku_id TEXT,
            true_sku_id TEXT,
            platform_sku_id TEXT,
            sku_spec TEXT,
            group_price REAL,
            price REAL,
            limit_price REAL,
            status TEXT,
            record_time DATETIME,
            screenshot_path TEXT,
            sku_detailed_info TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(platform, sku_id, true_sku_id, platform_sku_id, record_time)
        )
    `);

    const insertStmt = CENTRAL_DB.prepare(`
        INSERT OR REPLACE INTO price_history
        (platform, url, product_name, sku_id, true_sku_id, platform_sku_id, sku_spec,
         group_price, price, limit_price, status, record_time, screenshot_path, sku_detailed_info)
        VALUES
        (@Platform, @URL, @Product_Name, @SKU_Identifier, @True_SKU_Identifier,
         @Platform_SKU_ID, @Spec, @Group_Price, @Price, @Limit_Price,
         @Price_Status, @Scrape_Date, @Main_Image_URL, @SKU_Detailed_Info)
    `);

    const parseMoney = value => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'number') return value;
        const parsed = parseFloat(String(value).replace(/[^\d.]/g, ''));
        return Number.isFinite(parsed) ? parsed : null;
    };

    CENTRAL_DB.transaction(data => {
        for (const row of data) {
            insertStmt.run({
                Platform: row.Platform || '',
                URL: row.URL || '',
                Product_Name: row.Product_Name || '',
                SKU_Identifier: row.SKU_Identifier || '',
                True_SKU_Identifier: row.True_SKU_Identifier || '',
                Platform_SKU_ID: row.Platform_SKU_ID || '',
                Spec: row.Spec || '',
                Group_Price: parseMoney(row.Group_Price) || 0,
                Price: parseMoney(row.Price),
                Limit_Price: parseMoney(row.Limit_Price),
                Price_Status: row.Price_Status || '',
                Scrape_Date: row.Scrape_Date || formatLocalDateTime(),
                Main_Image_URL: row.Main_Image_URL || '',
                SKU_Detailed_Info: row.SKU_Detailed_Info || ''
            });
        }
    })(records);
}

function save_master_results_to_db(records) {
    if (!records || records.length === 0) return;

    CENTRAL_DB.exec(`
        CREATE TABLE IF NOT EXISTS pdd_goods_master (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            platform TEXT,
            store_name TEXT,
            goods_id TEXT,
            goods_name TEXT,
            out_goods_sn TEXT,
            cat_name TEXT,
            brand_name TEXT,
            sold_quantity INTEGER,
            sold_quantity_30d INTEGER,
            goods_is_onsale INTEGER,
            goods_created_at DATETIME,
            goods_updated_at DATETIME,
            activity_name TEXT,
            sku_id TEXT,
            sku_spec TEXT,
            out_sku_sn TEXT,
            sku_quantity INTEGER,
            sku_is_onsale INTEGER,
            normal_price REAL,
            group_price REAL,
            activity_price REAL,
            final_price REAL,
            thumb_url TEXT,
            scrape_time DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(platform, store_name, goods_id, sku_id, scrape_time)
        )
    `);

    const insertStmt = CENTRAL_DB.prepare(`
        INSERT OR REPLACE INTO pdd_goods_master
        (platform, store_name, goods_id, goods_name, out_goods_sn, cat_name, brand_name,
         sold_quantity, sold_quantity_30d, goods_is_onsale, goods_created_at, goods_updated_at,
         activity_name, sku_id, sku_spec, out_sku_sn, sku_quantity, sku_is_onsale,
         normal_price, group_price, activity_price, final_price, thumb_url, scrape_time)
        VALUES
        (@Platform, @Store_Name, @Goods_ID, @Goods_Name, @Out_Goods_SN, @Cat_Name, @Brand_Name,
         @Sold_Quantity, @Sold_Quantity_30d, @Goods_Is_Onsale, @Goods_Created_At, @Goods_Updated_At,
         @Activity_Name, @SKU_ID, @SKU_Spec, @Out_SKU_SN, @SKU_Quantity, @SKU_Is_Onsale,
         @Normal_Price, @Group_Price, @Activity_Price, @Final_Price, @Thumb_URL, @Scrape_Date)
    `);

    CENTRAL_DB.transaction(data => {
        for (const row of data) {
            insertStmt.run({
                Platform: row.Platform || '',
                Store_Name: row.Store_Name || '',
                Goods_ID: row.Goods_ID || '',
                Goods_Name: row.Goods_Name || '',
                Out_Goods_SN: row.Out_Goods_SN || '',
                Cat_Name: row.Cat_Name || '',
                Brand_Name: row.Brand_Name || '',
                Sold_Quantity: row.Sold_Quantity || 0,
                Sold_Quantity_30d: row.Sold_Quantity_30d || 0,
                Goods_Is_Onsale: row.Goods_Is_Onsale || 0,
                Goods_Created_At: row.Goods_Created_At || null,
                Goods_Updated_At: row.Goods_Updated_At || null,
                Activity_Name: row.Activity_Name || '',
                SKU_ID: row.SKU_ID || '',
                SKU_Spec: row.SKU_Spec || '',
                Out_SKU_SN: row.Out_SKU_SN || '',
                SKU_Quantity: row.SKU_Quantity || 0,
                SKU_Is_Onsale: row.SKU_Is_Onsale || 0,
                Normal_Price: row.Normal_Price || 0,
                Group_Price: row.Group_Price || 0,
                Activity_Price: row.Activity_Price || 0,
                Final_Price: row.Final_Price || 0,
                Thumb_URL: row.Thumb_URL || '',
                Scrape_Date: row.Scrape_Date || formatLocalDateTime()
            });
        }
    })(records);
}

function auto_clean_old_data(retentionDays = 90, doVacuum = false) {
    const threshold = new Date();
    threshold.setDate(threshold.getDate() - retentionDays);
    const thresholdText = formatLocalDateTime(threshold);

    for (const statement of [
        `DELETE FROM pdd_goods_master WHERE scrape_time < ?`,
        `DELETE FROM price_history WHERE record_time < ?`
    ]) {
        try {
            CENTRAL_DB.prepare(statement).run(thresholdText);
        } catch (e) {
            if (!e.message.includes('no such table')) console.log(`   ⚠️ 清理异常: ${e.message}`);
        }
    }

    if (doVacuum) CENTRAL_DB.exec('VACUUM');
}

module.exports = {
    DB_PATH,
    formatLocalDate,
    formatLocalDateTime,
    get_completed_skus_from_db,
    save_results_to_db,
    save_master_results_to_db,
    auto_clean_old_data,
    getRawDbInstance: () => CENTRAL_DB
};
