const sqlite3 = require('sqlite3').verbose();
const { PATHS } = require('../00_Shared_Config/env_config.cjs');
async function checkAndInitializeDatabase() {
    return new Promise((resolve, reject) => {
        console.log(`\n🛡️ [数据基座] 正在连接联动数据库: ${PATHS.DB_FILE}`);
        const db = new sqlite3.Database(PATHS.DB_FILE, (err) => {
            if (err) return reject(err);
        });
        db.serialize(() => {
            db.run(`CREATE TABLE IF NOT EXISTS global_sku_master (id INTEGER PRIMARY KEY AUTOINCREMENT, barcode_69 TEXT UNIQUE, product_name TEXT, viomi_sku TEXT)`);
            db.run(`CREATE TABLE IF NOT EXISTS app2_tmall_sales (id INTEGER PRIMARY KEY AUTOINCREMENT, barcode_69 TEXT, daily_sales INTEGER, promotion_cost REAL, record_date DATE DEFAULT CURRENT_DATE)`);
            db.run(`CREATE TABLE IF NOT EXISTS app_price_monitor (id INTEGER PRIMARY KEY AUTOINCREMENT, barcode_69 TEXT, platform TEXT, current_price REAL, is_competitor BOOLEAN, record_time DATETIME DEFAULT CURRENT_TIMESTAMP)`, () => {
                console.log(`✅ [数据基座] 联动表结构就绪，App 2,3,4,5 通道已打通。\n`);
                db.close();
                resolve();
            });
        });
    });
}
module.exports = { checkAndInitializeDatabase };