const http = require('http');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { PATHS } = require('../../00_Shared_Config/env_config.cjs');

function startDashboard() {
    const PORT = 8888;
    const server = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (req.url.startsWith('/api/data')) {
            const urlParams = new URLSearchParams(req.url.split('?')[1]);
            const startDate = urlParams.get('start') || '2000-01-01';
            const endDate = urlParams.get('end') || '2099-12-31';

            const db = new Database(PATHS.DB_FILE, { readonly: true });
            try {
                const rawData = db.prepare(`
                    SELECT 
                        s.data_date AS date, s.item_id AS id, 
                        IFNULL(t.item_name, '未知商品') AS name,
                        IFNULL(c.category_name, '未分类') AS category,
                        IFNULL(c.operator_name, '未分配') AS operator,
                        IFNULL(t.cost, 0) AS cost, IFNULL(t.impressions, 0) AS impressions,
                        IFNULL(t.clicks, 0) AS clicks, IFNULL(t.orders, 0) AS orders,
                        IFNULL(t.amount, 0) AS promo_amount,
                        s.sales_amount AS syj_amount, s.sales_volume AS syj_volume
                    FROM syj_daily_sales s
                    LEFT JOIN tmall_promotion_stats t ON s.item_id = t.item_id AND s.data_date = t.record_date
                    LEFT JOIN category_mapping c ON s.item_id = c.item_id
                    WHERE s.data_date >= ? AND s.data_date <= ?
                    ORDER BY s.data_date DESC
                `).all(startDate, endDate);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(rawData));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            } finally {
                db.close();
            }
            return;
        }

        if (req.url === '/') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(getHtmlTemplate());
            return;
        }
    });

    server.listen(PORT, () => {
        console.log(`\n🎉 【天猫多维看板】已在端口 ${PORT} 启动！`);
        console.log(`👉 请点击访问: http://localhost:${PORT}\n`);
    });
}

function getHtmlTemplate() {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <title>天猫多维数据智能看板</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js"></script>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; }
        .card { background: white; border-radius: 8px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); padding: 20px; }
    </style>
</head>
<body class="p-6">
    <div class="max-w-7xl mx-auto">
        <h1 class="text-3xl font-bold text-gray-800 mb-8">📊 天猫多维智能大盘</h1>

        <div class="card mb-6">
            <div class="flex flex-col lg:flex-row lg:items-end gap-4">
                <div class="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label class="block">
                        <span class="block text-sm font-semibold text-gray-600 mb-2">开始日期</span>
                        <input id="filter-start-date" type="date" class="w-full rounded border border-gray-300 px-3 py-2 text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
                    </label>
                    <label class="block">
                        <span class="block text-sm font-semibold text-gray-600 mb-2">结束日期</span>
                        <input id="filter-end-date" type="date" class="w-full rounded border border-gray-300 px-3 py-2 text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
                    </label>
                </div>
                <div class="flex flex-wrap gap-2">
                    <button type="button" onclick="applyDateFilter()" class="rounded bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">应用</button>
                    <button type="button" onclick="setQuickRange(7)" class="rounded border border-gray-300 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-50">近7天</button>
                    <button type="button" onclick="setQuickRange(30)" class="rounded border border-gray-300 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-50">近30天</button>
                    <button type="button" onclick="clearDateRange()" class="rounded border border-gray-300 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-50">全部</button>
                </div>
            </div>
            <p id="date-filter-status" class="mt-3 text-sm text-gray-500"></p>
        </div>
        
        <div class="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
            <div class="card border-t-4 border-blue-500">
                <h3 class="text-gray-500 text-sm font-semibold">总销售额 (元)</h3>
                <p class="text-3xl font-bold text-gray-800 mt-2" id="kpi-sales">0.00</p>
            </div>
            <div class="card border-t-4 border-green-500">
                <h3 class="text-gray-500 text-sm font-semibold">总销量 (件)</h3>
                <p class="text-3xl font-bold text-gray-800 mt-2" id="kpi-volume">0</p>
            </div>
            <div class="card border-t-4 border-red-500">
                <h3 class="text-gray-500 text-sm font-semibold">推广花费 (元)</h3>
                <p class="text-3xl font-bold text-gray-800 mt-2" id="kpi-cost">0.00</p>
            </div>
            <div class="card border-t-4 border-purple-500">
                <h3 class="text-gray-500 text-sm font-semibold">整体投产比 (ROI)</h3>
                <p class="text-3xl font-bold text-gray-800 mt-2" id="kpi-roi">0.00</p>
            </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
            <div class="card lg:col-span-2">
                <h2 class="text-lg font-bold text-gray-700 mb-4">📈 每日销售与推广趋势</h2>
                <div id="trendChart" style="width: 100%; height: 350px;"></div>
            </div>
            <div class="card lg:col-span-1">
                <h2 class="text-lg font-bold text-gray-700 mb-4">🍩 负责人业绩占比</h2>
                <div id="pieChart" style="width: 100%; height: 350px;"></div>
            </div>
        </div>
        
        <div class="card">
            <h2 class="text-lg font-bold text-gray-700 mb-4">📋 推广与商品联查明细</h2>
            <div class="overflow-x-auto">
                <table class="min-w-full bg-white">
                    <thead class="bg-gray-50 text-gray-600 text-left text-sm uppercase font-semibold">
                        <tr>
                            <th class="py-3 px-4 border-b">日期</th>
                            <th class="py-3 px-4 border-b">商品</th>
                            <th class="py-3 px-4 border-b">类目 / 负责人</th>
                            <th class="py-3 px-4 border-b">生e经成交</th>
                            <th class="py-3 px-4 border-b">推广花费</th>
                            <th class="py-3 px-4 border-b">推广成交</th>
                            <th class="py-3 px-4 border-b">展现 / 点击</th>
                            <th class="py-3 px-4 border-b">综合ROI</th>
                        </tr>
                    </thead>
                    <tbody class="text-gray-700 text-sm" id="table-body">
                        <tr><td colspan="8" class="py-4 text-center">数据正在努力加载中...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>
    </div>

    <script>
        const trendChart = echarts.init(document.getElementById('trendChart'));
        const pieChart = echarts.init(document.getElementById('pieChart'));
        
        window.addEventListener('resize', () => { trendChart.resize(); pieChart.resize(); });

        function formatDateValue(date) {
            const yyyy = date.getFullYear();
            const mm = String(date.getMonth() + 1).padStart(2, '0');
            const dd = String(date.getDate()).padStart(2, '0');
            return yyyy + '-' + mm + '-' + dd;
        }

        function setQuickRange(days, shouldReload = true) {
            const end = new Date();
            end.setDate(end.getDate() - 1);
            const start = new Date(end);
            start.setDate(start.getDate() - days + 1);
            document.getElementById('filter-start-date').value = formatDateValue(start);
            document.getElementById('filter-end-date').value = formatDateValue(end);
            updateDateFilterStatus();
            if (shouldReload) loadData();
        }

        function clearDateRange() {
            document.getElementById('filter-start-date').value = '';
            document.getElementById('filter-end-date').value = '';
            updateDateFilterStatus();
            loadData();
        }

        function applyDateFilter() {
            updateDateFilterStatus();
            loadData();
        }

        function getDateFilterQuery() {
            const params = new URLSearchParams();
            const startDate = document.getElementById('filter-start-date').value;
            const endDate = document.getElementById('filter-end-date').value;
            if (startDate) params.set('start', startDate);
            if (endDate) params.set('end', endDate);
            return params.toString();
        }

        function updateDateFilterStatus() {
            const startDate = document.getElementById('filter-start-date').value;
            const endDate = document.getElementById('filter-end-date').value;
            const status = document.getElementById('date-filter-status');
            if (!startDate && !endDate) {
                status.innerText = '当前范围：全部日期';
            } else {
                status.innerText = '当前范围：' + (startDate || '最早') + ' 至 ' + (endDate || '最新');
            }
        }

        async function loadData() {
            try {
                const query = getDateFilterQuery();
                const response = await fetch(query ? '/api/data?' + query : '/api/data');
                if (!response.ok) throw new Error('网络响应错误');
                const data = await response.json();
                
                if (!data || data.length === 0) {
                    document.getElementById('kpi-sales').innerText = '0.00';
                    document.getElementById('kpi-volume').innerText = '0';
                    document.getElementById('kpi-cost').innerText = '0.00';
                    document.getElementById('kpi-roi').innerText = '-';
                    trendChart.clear();
                    pieChart.clear();
                    document.getElementById('table-body').innerHTML = '<tr><td colspan="8" class="py-4 text-center text-red-500 font-bold">暂无数据。</td></tr>';
                    return;
                }

                let totalSales = 0, totalVolume = 0, totalCost = 0;
                data.forEach(row => {
                    totalSales += row.syj_amount || 0;
                    totalVolume += row.syj_volume || 0;
                    totalCost += row.cost || 0;
                });
                
                document.getElementById('kpi-sales').innerText = totalSales.toFixed(2);
                document.getElementById('kpi-volume').innerText = totalVolume;
                document.getElementById('kpi-cost').innerText = totalCost.toFixed(2);
                document.getElementById('kpi-roi').innerText = totalCost > 0 ? (totalSales / totalCost).toFixed(2) : '∞';

                const dateMap = {};
                data.forEach(row => {
                    if (!dateMap[row.date]) dateMap[row.date] = { sales: 0, cost: 0 };
                    dateMap[row.date].sales += row.syj_amount || 0;
                    dateMap[row.date].cost += row.cost || 0;
                });
                const dates = Object.keys(dateMap).sort();
                const dailySales = dates.map(d => dateMap[d].sales.toFixed(2));
                const dailyCost = dates.map(d => dateMap[d].cost.toFixed(2));

                trendChart.setOption({
                    tooltip: { trigger: 'axis' },
                    legend: { data: ['销售额', '推广花费'] },
                    xAxis: { type: 'category', data: dates },
                    yAxis: [{ type: 'value', name: '金额 (元)' }],
                    series: [
                        { name: '销售额', type: 'line', smooth: true, itemStyle: {color: '#3b82f6'}, data: dailySales },
                        { name: '推广花费', type: 'bar', itemStyle: {color: '#ef4444'}, data: dailyCost }
                    ]
                });

                // 饼图改为按运营负责人统计
                const opMap = {};
                data.forEach(row => {
                    const op = row.operator || '未分配';
                    if (!opMap[op]) opMap[op] = 0;
                    opMap[op] += row.syj_amount || 0;
                });
                const pieData = Object.keys(opMap).map(k => ({ name: k, value: opMap[k].toFixed(2) }));

                pieChart.setOption({
                    tooltip: { trigger: 'item' },
                    series: [{
                        type: 'pie',
                        radius: ['40%', '70%'],
                        avoidLabelOverlap: false,
                        itemStyle: { borderRadius: 10, borderColor: '#fff', borderWidth: 2 },
                        label: { show: true, formatter: '{b}: {d}%' },
                        data: pieData
                    }]
                });

                const tbody = document.getElementById('table-body');
                tbody.innerHTML = ''; 
                data.slice(0, 100).forEach(row => {
                    const tr = document.createElement('tr');
                    tr.className = "border-b hover:bg-gray-50";
                    const itemRoi = row.cost > 0 ? (row.syj_amount / row.cost).toFixed(2) : '-';
                    tr.innerHTML = \`
                        <td class="py-3 px-4">\${row.date}</td>
                        <td class="py-3 px-4 text-gray-600">\${row.name !== '未知商品' ? row.name : row.id}</td>
                        <td class="py-3 px-4">
                            <span class="block text-xs text-gray-500">\${row.category}</span>
                            <span class="block font-semibold text-gray-800">\${row.operator}</span>
                        </td>
                        <td class="py-3 px-4 text-blue-600 font-semibold">¥\${row.syj_amount.toFixed(2)}<br><span class="text-xs text-gray-400">\${row.syj_volume}件</span></td>
                        <td class="py-3 px-4 text-red-500">¥\${row.cost.toFixed(2)}</td>
                        <td class="py-3 px-4 text-green-600">¥\${row.promo_amount.toFixed(2)}</td>
                        <td class="py-3 px-4 text-xs text-gray-500">\${row.impressions} / \${row.clicks}</td>
                        <td class="py-3 px-4 font-bold \${itemRoi > 2 ? 'text-green-500' : 'text-gray-500'}">\${itemRoi}</td>
                    \`;
                    tbody.appendChild(tr);
                });

            } catch (error) {
                document.getElementById('table-body').innerHTML = '<tr><td colspan="8" class="py-4 text-center text-red-500">加载失败：' + error.message + '</td></tr>';
            }
        }

        setQuickRange(30, false);
        loadData();
    </script>
</body>
</html>`;
}

module.exports = { startDashboard };
