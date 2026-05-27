const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');
const Database = require('better-sqlite3');
const { PATHS } = require('../../00_Shared_Config/env_config.cjs');

function syncCategoryMapping() {
    // 指向你根目录下的类目匹配表
    const mappingFilePath = path.join(PATHS.ROOT, '商品类目匹配表.xlsx');
    
    const db = new Database(PATHS.DB_FILE);

    if (!fs.existsSync(mappingFilePath)) {
        console.log(`   ⚠️ 未找到 [商品类目匹配表.xlsx]！`);
        console.log(`   👉 请将文件放入: ${PATHS.ROOT}`);
        // 建个空表防止看板报错崩溃
        db.exec(`CREATE TABLE IF NOT EXISTS category_mapping (item_id TEXT PRIMARY KEY, category_name TEXT, operator_name TEXT)`);
        db.close();
        return;
    }

    console.log(`   📦 正在将 [商品类目匹配表.xlsx] 映射到中央数据库...`);
    
    try {
        const workbook = xlsx.readFile(mappingFilePath);
        const data = xlsx.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);

        // 每次运行都重新覆盖，确保修改 Excel 后数据能实时更新
        db.exec(`DROP TABLE IF EXISTS category_mapping; CREATE TABLE category_mapping (item_id TEXT PRIMARY KEY, category_name TEXT, operator_name TEXT)`);
        
        const insertMapping = db.prepare(`INSERT INTO category_mapping (item_id, category_name, operator_name) VALUES (@id, @category, @operator)`);
        
        db.transaction((rows) => {
            for (const row of rows) {
                insertMapping.run({
                    id: String(row['主体ID'] || row['商品id'] || '').trim(),
                    category: String(row['类目'] || row['类目名称'] || '未分类').trim(),
                    operator: String(row['运营商'] || '未分配').trim()
                });
            }
        })(data);
        
        console.log(`   ✅ 成功同步 ${data.length} 条商品类目与运营商映射关系！`);
    } catch(e) {
        console.error(`   ❌ 类目表同步失败:`, e.message);
    } finally {
        db.close();
    }
}

module.exports = { syncCategoryMapping };