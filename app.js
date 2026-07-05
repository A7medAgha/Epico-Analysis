// Epico Pesticides Dashboard Controller with Dynamic Real-Time Aggregations and Date Granularity (Day/Week/Month)
document.addEventListener("DOMContentLoaded", () => {
    // 1. App State
    const state = {
        activeTab: "overview",
        searchQuery: "",
        categoryFilter: "all",
        
        // Date Range State
        date: {
            type: "all", // all, month, week, day, custom
            start: "2026-04-01",
            end: "2026-07-03"
        },
        
        // Computed metrics data storage
        computed: {
            kpis: {},
            monthly_trend: [],
            daily_trend: [],
            products: [],
            filteredProducts: [],
            categories: [],
            customers: [],
            filteredCustomers: [],
            salespersons: [],
            suppliers: [],
            purchases_by_category: [],
            stagnant: {
                filtered: [],
                page: 1,
                pageSize: 10
            }
        },

        // Tables Pagination/Sorting states
        productsTable: {
            filterType: "all", // all, negative, top
            page: 1,
            pageSize: 10,
            sortField: "revenue",
            sortAsc: false,
            selected: null
        },
        
        customersTable: {
            filterType: "all", // all, negative, pareto
            page: 1,
            pageSize: 10,
            sortField: "revenue",
            sortAsc: false,
            selected: null
        }
    };

    // Keep track of Chart instances to destroy them before re-rendering
    const charts = {};
    let weeksArray = []; // Store generated weeks list

    // 2. Formatters Utility
    const formatCurrency = (val) => {
        return new Intl.NumberFormat('ar-EG', { style: 'decimal', maximumFractionDigits: 0 }).format(val) + " ج.م";
    };

    const formatPercent = (val) => {
        const percentage = Math.abs(val) < 1 ? val * 100 : val;
        return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(percentage) + "%";
    };

    const formatNumber = (val) => {
        return new Intl.NumberFormat('ar-EG').format(val);
    };

    const formatArabicDate = (dateStr) => {
        const parts = dateStr.split('-');
        const day = parseInt(parts[2]);
        const month = parseInt(parts[1]);
        const arabicMonths = {
            4: "إبريل",
            5: "مايو",
            6: "يونيو",
            7: "يوليو"
        };
        return `${day} ${arabicMonths[month] || ''}`;
    };

    // Generate Weekly Blocks dynamically
    const generateWeeks = () => {
        const weeks = [];
        let currentStart = new Date("2026-04-01");
        const maxEnd = new Date("2026-07-03");
        let weekIndex = 1;

        while (currentStart <= maxEnd) {
            let currentEnd = new Date(currentStart);
            currentEnd.setDate(currentEnd.getDate() + 6);
            if (currentEnd > maxEnd) currentEnd = maxEnd;

            const startStr = currentStart.toISOString().split('T')[0];
            const endStr = currentEnd.toISOString().split('T')[0];

            weeks.push({
                label: `الأسبوع ${weekIndex}: من ${formatArabicDate(startStr)} إلى ${formatArabicDate(endStr)}`,
                start: startStr,
                end: endStr
            });

            currentStart.setDate(currentStart.getDate() + 7);
            weekIndex++;
        }
        return weeks;
    };

    // 3. Dynamic Aggregator Engine
    const calculateAggregations = () => {
        const startDate = state.date.start;
        const endDate = state.date.end;

        // Filter transaction details
        const sales = DASHBOARD_DATA.sales_transactions.filter(tx => tx[1] >= startDate && tx[1] <= endDate);
        const purchases = DASHBOARD_DATA.purchase_transactions.filter(px => px[1] >= startDate && px[1] <= endDate);

        // A. Overview KPIs
        const totalRevenue = sales.reduce((sum, tx) => sum + tx[9], 0);
        const totalCost = sales.reduce((sum, tx) => sum + tx[10], 0);
        const totalProfit = sales.reduce((sum, tx) => sum + tx[11], 0);
        const margin = totalRevenue > 0 ? (totalProfit / totalRevenue) : 0;
        
        // Count non-free orders (revenue > 0)
        const orderIds = new Set(sales.filter(tx => tx[9] > 0).map(tx => tx[0]));
        const totalOrders = orderIds.size;
        
        const activeCusts = new Set(sales.filter(tx => tx[9] > 0).map(tx => tx[3])).size;
        const totalPurch = purchases.reduce((sum, px) => sum + px[8], 0);

        state.computed.kpis = {
            revenue: totalRevenue,
            profit: totalProfit,
            margin: margin,
            orders: totalOrders,
            avg_order_value: totalOrders > 0 ? (totalRevenue / totalOrders) : 0,
            active_customers: activeCusts,
            total_purchases: totalPurch,
            current_stock_value: DASHBOARD_DATA.kpis.current_stock_value
        };

        // B. Monthly Trend
        const monthlyGroups = {};
        sales.forEach(tx => {
            const m = tx[2]; // Month
            if (!monthlyGroups[m]) {
                monthlyGroups[m] = { month: m, revenue: 0, cost: 0, profit: 0, qty: 0, ordersSet: new Set(), custSet: new Set() };
            }
            monthlyGroups[m].revenue += tx[9];
            monthlyGroups[m].cost += tx[10];
            monthlyGroups[m].profit += tx[11];
            monthlyGroups[m].qty += tx[7];
            if (tx[9] > 0) {
                monthlyGroups[m].ordersSet.add(tx[0]);
                monthlyGroups[m].custSet.add(tx[3]);
            }
        });
        state.computed.monthly_trend = Object.values(monthlyGroups).map(g => ({
            month: g.month,
            revenue: g.revenue,
            cost: g.cost,
            profit: g.profit,
            margin: g.revenue > 0 ? (g.profit / g.revenue) : 0,
            qty: g.qty,
            orders: g.ordersSet.size,
            customers: g.custSet.size,
            avg_order: g.ordersSet.size > 0 ? (g.revenue / g.ordersSet.size) : 0
        })).sort((a, b) => a.month.localeCompare(b.month));

        // C. Daily Trend from ZIP data
        state.computed.daily_trend = DASHBOARD_DATA.daily_trend.filter(d => d.date >= startDate && d.date <= endDate);

        // D. Products Summary
        const prodGroups = {};
        sales.forEach(tx => {
            const prod = tx[5];
            if (!prodGroups[prod]) {
                prodGroups[prod] = { product: prod, category: tx[6], qty_sold: 0, revenue: 0, cost: 0, profit: 0, ordersSet: new Set() };
            }
            prodGroups[prod].qty_sold += tx[7];
            prodGroups[prod].revenue += tx[9];
            prodGroups[prod].cost += tx[10];
            prodGroups[prod].profit += tx[11];
            if (tx[9] > 0) prodGroups[prod].ordersSet.add(tx[0]);
        });
        state.computed.products = Object.values(prodGroups).map(p => ({
            product: p.product,
            category: p.category,
            qty_sold: p.qty_sold,
            revenue: p.revenue,
            cost: p.cost,
            profit: p.profit,
            margin: p.revenue > 0 ? (p.profit / p.revenue) : 0,
            orders: p.ordersSet.size,
            avg_price: p.qty_sold > 0 ? (p.revenue / p.qty_sold) : 0
        }));

        // E. Categories Summary
        const catGroups = {};
        sales.forEach(tx => {
            const cat = tx[6];
            if (!catGroups[cat]) {
                catGroups[cat] = { category: cat, qty_sold: 0, revenue: 0, cost: 0, profit: 0, prodSet: new Set(), ordersSet: new Set() };
            }
            catGroups[cat].qty_sold += tx[7];
            catGroups[cat].revenue += tx[9];
            catGroups[cat].cost += tx[10];
            catGroups[cat].profit += tx[11];
            catGroups[cat].prodSet.add(tx[5]);
            catGroups[cat].ordersSet.add(tx[0]);
        });
        state.computed.categories = Object.values(catGroups).map(c => ({
            category: c.category,
            qty_sold: c.qty_sold,
            revenue: c.revenue,
            cost: c.cost,
            profit: c.profit,
            margin: c.revenue > 0 ? (c.profit / c.revenue) : 0,
            products_count: c.prodSet.size,
            orders: c.ordersSet.size
        }));

        // F. Customers Summary
        const custGroups = {};
        sales.forEach(tx => {
            const cust = tx[3];
            if (!custGroups[cust]) {
                custGroups[cust] = { customer: cust, ordersSet: new Set(), revenue: 0, profit: 0, qty: 0, dates: [] };
            }
            custGroups[cust].revenue += tx[9];
            custGroups[cust].profit += tx[11];
            custGroups[cust].qty += tx[7];
            custGroups[cust].dates.push(tx[1]);
            if (tx[9] > 0) custGroups[cust].ordersSet.add(tx[0]);
        });
        state.computed.customers = Object.values(custGroups).map(c => ({
            customer: c.customer,
            orders: c.ordersSet.size,
            revenue: c.revenue,
            profit: c.profit,
            qty: c.qty,
            avg_order: c.ordersSet.size > 0 ? (c.revenue / c.ordersSet.size) : 0,
            last_order: c.dates.length > 0 ? c.dates.reduce((max, d) => d > max ? d : max, c.dates[0]) : ""
        }));

        // G. Salespersons Performance
        const repGroups = {};
        sales.forEach(tx => {
            const rep = tx[4];
            if (!repGroups[rep]) {
                repGroups[rep] = { salesperson: rep, ordersSet: new Set(), revenue: 0, profit: 0, custSet: new Set() };
            }
            repGroups[rep].revenue += tx[9];
            repGroups[rep].profit += tx[11];
            if (tx[9] > 0) {
                repGroups[rep].ordersSet.add(tx[0]);
                repGroups[rep].custSet.add(tx[3]);
            }
        });
        state.computed.salespersons = Object.values(repGroups).map(r => ({
            salesperson: r.salesperson,
            orders: r.ordersSet.size,
            revenue: r.revenue,
            profit: r.profit,
            margin: r.revenue > 0 ? (r.profit / r.revenue) : 0,
            customers_count: r.custSet.size,
            avg_order: r.ordersSet.size > 0 ? (r.revenue / r.ordersSet.size) : 0
        }));

        // H. Suppliers Summary
        const suppGroups = {};
        purchases.forEach(px => {
            const supp = px[3];
            if (!suppGroups[supp]) {
                suppGroups[supp] = { supplier: supp, ordersSet: new Set(), total_spending: 0, qty_purchased: 0 };
            }
            suppGroups[supp].total_spending += px[8];
            suppGroups[supp].qty_purchased += px[6];
            suppGroups[supp].ordersSet.add(px[0]);
        });
        state.computed.suppliers = Object.values(suppGroups).map(s => ({
            supplier: s.supplier,
            orders: s.ordersSet.size,
            total_spending: s.total_spending,
            qty_purchased: s.qty_purchased
        }));

        // I. Purchases by Category
        const purchCatGroups = {};
        purchases.forEach(px => {
            const cat = px[5];
            if (!purchCatGroups[cat]) {
                purchCatGroups[cat] = { category: cat, total_spending: 0, qty_purchased: 0, prodSet: new Set() };
            }
            purchCatGroups[cat].total_spending += px[8];
            purchCatGroups[cat].qty_purchased += px[6];
            purchCatGroups[cat].prodSet.add(px[4]);
        });
        state.computed.purchases_by_category = Object.values(purchCatGroups).map(c => ({
            category: c.category,
            total_spending: c.total_spending,
            qty_purchased: c.qty_purchased,
            products_count: c.prodSet.size
        }));
    };

    // 4. Tab Navigation Logic
    const initTabs = () => {
        const navItems = document.querySelectorAll(".nav-item");
        const panels = document.querySelectorAll(".tab-panel");
        
        navItems.forEach(item => {
            item.addEventListener("click", () => {
                const targetTab = item.getAttribute("data-tab");
                state.activeTab = targetTab;
                
                // Toggle active classes in navigation
                navItems.forEach(i => i.classList.remove("active"));
                item.classList.add("active");
                
                // Toggle active panels
                panels.forEach(p => p.classList.remove("active"));
                const targetPanel = document.getElementById(`panel-${targetTab}`);
                if (targetPanel) targetPanel.classList.add("active");
                
                // Update header title/subtitles
                updateHeaderInfo(targetTab);
                
                // Show/hide specific search or filter actions
                toggleHeaderActions(targetTab);
                
                // Render tab contents dynamically
                renderTabContent(targetTab);
            });
        });
    };

    const updateHeaderInfo = (tab) => {
        const titleEl = document.getElementById("tab-title");
        const subtitleEl = document.getElementById("tab-subtitle");
        
        const infoMap = {
            "overview": { title: "الملخص العام للتحليل", subtitle: "إحصائيات الأداء الكلي والمؤشرات الحيوية للشركة" },
            "trend": { title: "تحليل الاتجاه الشهري والزمني", subtitle: "رصد التغيرات الزمنية للمبيعات وحالات الهبوط ومحفزات التعافي" },
            "categories": { title: "تحليل تصنيفات المنتجات المبيعية", subtitle: "مقارنة حجم المبيعات وربحية الفئات الكبرى للمبيدات والمغذيات" },
            "products": { title: "تحليل أداء المنتجات التفصيلي", subtitle: "المنتجات الأعلى مبيعاً، المنتجات خاسرة الهامش، وسرعة دوران السلع" },
            "customers": { title: "تحليل وتقسيم كبار العملاء (RFM)", subtitle: "فرز العملاء حسب حجم الإنفاق، والربحية، ومعدل تكرار الشراء" },
            "salespersons": { title: "تقييم أداء مندوبي المبيعات", subtitle: "حصة المبيعات المحققة وهوامش ربح كل مندوب ومستوى تركز العمل" },
            "inventory": { title: "إدارة المخزون وتصنيف السلع الراكدة", subtitle: "حصر المخزون الراكد وتأمين السلع سريعة الدوران لتقليص السيولة المجمدة" },
            "purchases": { title: "المشتريات والموردين وسلسلة التوريد", subtitle: "تحليل تكلفة المشتريات، تركز الموردين، وإدارة مخاطر سلسلة التوريد" },
            "quality": { title: "ملاحظات جودة البيانات والتنظيف", subtitle: "سجل التعديلات والقرارات الحسابية لرفع دقة البيانات وموثوقيتها" }
        };
        
        if (infoMap[tab]) {
            titleEl.textContent = infoMap[tab].title;
            subtitleEl.textContent = infoMap[tab].subtitle;
        }
    };

    const toggleHeaderActions = (tab) => {
        const searchContainer = document.getElementById("global-search-container");
        const categoryFilterContainer = document.getElementById("category-filter-container");
        const searchInput = document.getElementById("global-search");
        
        if (["products", "customers", "inventory"].includes(tab)) {
            searchContainer.classList.remove("hidden");
            searchInput.value = state.searchQuery;
            if (tab === "products") {
                searchInput.placeholder = "بحث في المنتجات...";
            } else if (tab === "customers") {
                searchInput.placeholder = "بحث في العملاء...";
            } else {
                searchInput.placeholder = "بحث في الراكد...";
            }
        } else {
            searchContainer.classList.add("hidden");
        }
        
        if (["products", "inventory"].includes(tab)) {
            categoryFilterContainer.classList.remove("hidden");
            populateCategoryDropdown();
        } else {
            categoryFilterContainer.classList.add("hidden");
        }
    };

    const populateCategoryDropdown = () => {
        const dropdown = document.getElementById("category-filter");
        if (dropdown.options.length > 1) return; // already populated
        
        const categories = [...new Set(DASHBOARD_DATA.sales_transactions.map(tx => tx[6]))].sort();
        categories.forEach(cat => {
            const opt = document.createElement("option");
            opt.value = cat;
            opt.textContent = cat;
            dropdown.appendChild(opt);
        });
        
        // Rebuild custom wrapper for category select
        if (typeof initializeCustomDropdowns === "function") {
            initializeCustomDropdowns();
        }
    };

    // 5. Tab Rendering Controller
    const renderTabContent = (tab) => {
        switch (tab) {
            case "overview":
                renderOverviewTab();
                break;
            case "trend":
                renderTrendTab();
                break;
            case "categories":
                renderCategoriesTab();
                break;
            case "products":
                renderProductsTab();
                break;
            case "customers":
                renderCustomersTab();
                break;
            case "salespersons":
                renderSalespersonsTab();
                break;
            case "inventory":
                renderInventoryTab();
                break;
            case "purchases":
                renderPurchasesTab();
                break;
            case "quality":
                renderQualityTab();
                break;
        }
    };

    // 6. Overview Tab Implementation
    const renderOverviewTab = () => {
        const kpis = state.computed.kpis;
        document.getElementById("kpi-revenue").textContent = formatCurrency(kpis.revenue);
        document.getElementById("kpi-profit").textContent = formatCurrency(kpis.profit);
        document.getElementById("kpi-margin").textContent = formatPercent(kpis.margin);
        document.getElementById("kpi-orders").textContent = formatNumber(kpis.orders) + " أوردر";
        
        document.getElementById("kpi-avg-order").textContent = formatCurrency(kpis.avg_order_value);
        document.getElementById("kpi-active-customers").textContent = formatNumber(kpis.active_customers) + " عميل";
        document.getElementById("kpi-total-purchases").textContent = formatCurrency(kpis.total_purchases);
        document.getElementById("kpi-stock-value").textContent = formatCurrency(kpis.current_stock_value);
        
        const obsContainer = document.getElementById("overview-observations");
        obsContainer.innerHTML = "";
        DASHBOARD_DATA.observations.forEach(obs => {
            const item = document.createElement("div");
            item.className = "alert-item";
            if (obs.includes("⚠") || obs.includes("راكد") || obs.includes("سالب")) {
                item.classList.add("bullet-warning");
                item.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><p>${obs}</p>`;
            } else {
                item.classList.add("bullet-note");
                item.innerHTML = `<i class="fa-solid fa-circle-info"></i><p>${obs}</p>`;
            }
            obsContainer.appendChild(item);
        });

        // Overview Chart
        const months = state.computed.monthly_trend.map(m => m.month);
        const revenues = state.computed.monthly_trend.map(m => m.revenue);
        const profits = state.computed.monthly_trend.map(m => m.profit);
        
        renderChart("chart-overview-monthly", "bar", {
            labels: months,
            datasets: [
                {
                    label: "الإيرادات",
                    data: revenues,
                    backgroundColor: "#3b82f6",
                    borderRadius: 6
                },
                {
                    label: "إجمالي الأرباح",
                    data: profits,
                    backgroundColor: "#10b981",
                    borderRadius: 6
                }
            ]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: "rgba(255, 255, 255, 0.05)" }, ticks: { color: "#94a3b8" } },
                x: { grid: { display: false }, ticks: { color: "#94a3b8" } }
            },
            plugins: {
                legend: { labels: { color: "#f8fafc", font: { family: "Cairo" } } }
            }
        });
    };

    // 7. Monthly & Daily Trend Tab Implementation
    const renderTrendTab = () => {
        const tbody = document.getElementById("body-trend-monthly");
        tbody.innerHTML = "";
        
        state.computed.monthly_trend.forEach(m => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${m.month}</strong></td>
                <td>${formatNumber(m.orders)}</td>
                <td>${formatCurrency(m.revenue)}</td>
                <td>${formatCurrency(m.cost)}</td>
                <td class="${m.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(m.profit)}</td>
                <td>${formatPercent(m.margin)}</td>
                <td>${formatNumber(m.qty)}</td>
                <td>${formatNumber(m.customers)}</td>
                <td>${formatCurrency(m.avg_order)}</td>
            `;
            tbody.appendChild(row);
        });

        const notes = DASHBOARD_DATA.trend_notes;
        document.getElementById("trend-note-problem").textContent = notes["المشكلة"] || "لا توجد بيانات";
        document.getElementById("trend-note-cause").textContent = notes["السبب"] || "لا توجد بيانات";
        document.getElementById("trend-note-solution").textContent = notes["الحل"] || "لا توجد بيانات";
        document.getElementById("trend-note-action").textContent = notes["المطلوب عمله"] || "لا توجد بيانات";

        // Chart 1: DAILY Revenue Trend
        const dailyData = state.computed.daily_trend;
        const dailyDates = dailyData.map(d => d.date);
        const dailyRevenues = dailyData.map(d => d.revenue);
        const useTension = dailyDates.length < 40 ? 0.3 : 0.0;

        renderChart("chart-trend-monthly", "line", {
            labels: dailyDates,
            datasets: [
                {
                    label: "الإيراد اليومي المحقق (ج.م)",
                    data: dailyRevenues,
                    borderColor: "#3b82f6",
                    backgroundColor: "rgba(59, 130, 246, 0.08)",
                    fill: true,
                    tension: useTension,
                    borderWidth: 2,
                    pointRadius: dailyDates.length < 40 ? 3 : 0,
                    pointHoverRadius: 5
                }
            ]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { 
                legend: { labels: { color: "#f8fafc", font: { family: "Cairo" } } },
                tooltip: { rtl: true }
            },
            scales: {
                y: { grid: { color: "rgba(255, 255, 255, 0.05)" }, ticks: { color: "#94a3b8" } },
                x: { 
                    grid: { display: false }, 
                    ticks: { 
                        color: "#94a3b8",
                        maxTicksLimit: 12
                    } 
                }
            }
        });

        // Chart 2: Qty vs Orders
        const months = state.computed.monthly_trend.map(m => m.month);
        const qtys = state.computed.monthly_trend.map(m => m.qty);
        const orders = state.computed.monthly_trend.map(m => m.orders);

        renderChart("chart-trend-qty-orders", "bar", {
            labels: months,
            datasets: [
                {
                    label: "الكمية المباعة (وحدة/لتر)",
                    data: qtys,
                    backgroundColor: "#8b5cf6",
                    yAxisID: "y-qty",
                    borderRadius: 6
                },
                {
                    label: "عدد الفواتير/الأوردرات",
                    data: orders,
                    backgroundColor: "#f59e0b",
                    yAxisID: "y-orders",
                    borderRadius: 6
                }
            ]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: "#f8fafc", font: { family: "Cairo" } } } },
            scales: {
                "y-qty": {
                    type: "linear",
                    position: "right",
                    grid: { color: "rgba(255, 255, 255, 0.05)" },
                    ticks: { color: "#8b5cf6" }
                },
                "y-orders": {
                    type: "linear",
                    position: "left",
                    grid: { display: false },
                    ticks: { color: "#f59e0b" }
                },
                x: { grid: { display: false }, ticks: { color: "#94a3b8" } }
            }
        });
    };

    // 8. Category Analysis Tab Implementation
    const renderCategoriesTab = () => {
        const tbody = document.getElementById("body-categories");
        tbody.innerHTML = "";
        
        const sortedCats = [...state.computed.categories].sort((a, b) => b.revenue - a.revenue);
        
        sortedCats.forEach(c => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${c.category}</strong></td>
                <td>${formatCurrency(c.revenue)}</td>
                <td>${formatCurrency(c.cost)}</td>
                <td class="${c.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(c.profit)}</td>
                <td class="${c.margin >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(c.margin)}</td>
                <td>${formatNumber(c.qty_sold)}</td>
                <td>${formatNumber(c.products_count)}</td>
                <td>${formatNumber(c.orders)}</td>
            `;
            tbody.appendChild(row);
        });

        // Top 8 categories for charts
        const topCats = sortedCats.slice(0, 8);
        const catLabels = topCats.map(c => c.category);
        const catRevs = topCats.map(c => c.revenue);
        const catProfs = topCats.map(c => c.profit);
        const catMargins = topCats.map(c => c.margin);

        // Chart 1: Revenue vs Profit
        renderChart("chart-categories-rev-prof", "bar", {
            labels: catLabels,
            datasets: [
                {
                    label: "الإيراد",
                    data: catRevs,
                    backgroundColor: "#3b82f6",
                    borderRadius: 4
                },
                {
                    label: "الربح",
                    data: catProfs,
                    backgroundColor: "#10b981",
                    borderRadius: 4
                }
            ]
        }, {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: "#f8fafc", font: { family: "Cairo" } } } },
            scales: {
                x: { grid: { color: "rgba(255, 255, 255, 0.05)" }, ticks: { color: "#94a3b8" } },
                y: { grid: { display: false }, ticks: { color: "#94a3b8" } }
            }
        });

        // Chart 2: Margins
        renderChart("chart-categories-margins", "bar", {
            labels: catLabels,
            datasets: [{
                label: "هامش الربح %",
                data: catMargins,
                backgroundColor: catMargins.map(m => m >= 0 ? "rgba(16, 185, 129, 0.6)" : "rgba(239, 68, 68, 0.6)"),
                borderColor: catMargins.map(m => m >= 0 ? "#10b981" : "#ef4444"),
                borderWidth: 1,
                borderRadius: 4
            }]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { grid: { color: "rgba(255, 255, 255, 0.05)" }, ticks: { color: "#94a3b8" } },
                x: { grid: { display: false }, ticks: { color: "#94a3b8", font: { size: 10 } } }
            }
        });
    };

    // 9. Products Tab Implementation
    const renderProductsTab = () => {
        filterAndSortProducts();
        
        document.getElementById("count-all-prod").textContent = formatNumber(state.computed.products.length);
        const negCount = state.computed.products.filter(p => p.profit < 0).length;
        document.getElementById("count-neg-prod").textContent = formatNumber(negCount);
        
        const totalRev = state.computed.kpis.revenue;
        let cumulative = 0;
        const sortedByRev = [...state.computed.products].sort((a,b) => b.revenue - a.revenue);
        let paretoCount = 0;
        for (let p of sortedByRev) {
            cumulative += p.revenue;
            paretoCount++;
            if (totalRev > 0 && cumulative / totalRev >= 0.8) break;
        }
        document.getElementById("count-top-prod").textContent = formatNumber(paretoCount);
        
        setupProductFilters();
        setupProductSorting();
    };

    const filterAndSortProducts = () => {
        let list = [...state.computed.products];
        
        if (state.categoryFilter !== "all") {
            list = list.filter(p => p.category === state.categoryFilter);
        }
        
        if (state.searchQuery !== "") {
            list = list.filter(p => p.product.toLowerCase().includes(state.searchQuery.toLowerCase()) || 
                                    p.category.toLowerCase().includes(state.searchQuery.toLowerCase()));
        }
        
        if (state.productsTable.filterType === "negative") {
            list = list.filter(p => p.profit < 0);
        } else if (state.productsTable.filterType === "top") {
            const totalRev = list.reduce((sum, p) => sum + p.revenue, 0);
            list.sort((a, b) => b.revenue - a.revenue);
            let cumulative = 0;
            let paretoList = [];
            for (let p of list) {
                cumulative += p.revenue;
                paretoList.push(p);
                if (totalRev > 0 && cumulative / totalRev >= 0.8) break;
            }
            list = paretoList;
        }
        
        const field = state.productsTable.sortField;
        const asc = state.productsTable.sortAsc;
        list.sort((a, b) => {
            let valA = a[field];
            let valB = b[field];
            
            if (typeof valA === "string") {
                return asc ? valA.localeCompare(valB) : valB.localeCompare(valA);
            } else {
                return asc ? valA - valB : valB - valA;
            }
        });
        
        state.computed.filteredProducts = list;
        renderProductsTable();
    };

    const renderProductsTable = () => {
        const tbody = document.getElementById("body-products");
        tbody.innerHTML = "";
        
        const page = state.productsTable.page;
        const pageSize = state.productsTable.pageSize;
        const startIdx = (page - 1) * pageSize;
        const paginatedItems = state.computed.filteredProducts.slice(startIdx, startIdx + pageSize);
        
        if (paginatedItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="placeholder-text">لا توجد منتجات تطابق البحث.</td></tr>`;
            document.getElementById("products-pagination").innerHTML = "";
            return;
        }
        
        paginatedItems.forEach(p => {
            const isSelected = state.productsTable.selected && state.productsTable.selected.product === p.product;
            const row = document.createElement("tr");
            if (isSelected) row.className = "selected-row";
            row.innerHTML = `
                <td><strong>${p.product}</strong></td>
                <td>${p.category}</td>
                <td>${formatNumber(p.qty_sold)}</td>
                <td>${formatCurrency(p.revenue)}</td>
                <td class="${p.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(p.profit)}</td>
                <td class="${p.margin >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(p.margin)}</td>
            `;
            
            row.addEventListener("click", () => {
                state.productsTable.selected = p;
                renderProductsTable();
                renderProductDetail(p);
            });
            tbody.appendChild(row);
        });
        
        renderPagination("products-pagination", state.computed.filteredProducts.length, page, pageSize, (newPage) => {
            state.productsTable.page = newPage;
            renderProductsTable();
        });
    };

    const renderProductDetail = (p) => {
        const container = document.getElementById("product-detail-content");
        
        const stockInfo = DASHBOARD_DATA.stock.find(s => s.product === p.product) || {};
        const velInfo = DASHBOARD_DATA.product_velocity.find(v => v.product === p.product) || {};
        const paretoInfo = DASHBOARD_DATA.pareto_products.find(v => v.product === p.product) || {};
        
        const costPrice = p.qty_sold > 0 ? (p.cost / p.qty_sold) : 0;
        const sellingPrice = p.avg_price;
        
        let velBadgeColor = "rgba(255, 255, 255, 0.05)";
        if (velInfo.velocity_class === "سريع") velBadgeColor = "rgba(16, 185, 129, 0.15); color: var(--color-green); border: 1px solid rgba(16, 185, 129, 0.3);";
        else if (velInfo.velocity_class === "بطيء") velBadgeColor = "rgba(239, 68, 68, 0.15); color: var(--color-red); border: 1px solid rgba(239, 68, 68, 0.3);";
        
        container.innerHTML = `
            <div class="detail-item-header">
                <h4>${p.product}</h4>
                <span>التصنيف: ${p.category}</span>
                ${stockInfo.product_code ? `<br><span style="font-size: 10px; color: var(--text-secondary);">كود الصنف: ${stockInfo.product_code}</span>` : ''}
            </div>
            
            <div style="display: flex; gap: 8px; margin-top: 4px;">
                ${paretoInfo.class ? `
                    <span style="font-size: 9px; padding: 4px 8px; border-radius: 6px; font-weight: 700; background: rgba(139, 92, 246, 0.15); color: var(--color-purple); border: 1px solid rgba(139, 92, 246, 0.3);">
                        باريتو: فئة ${paretoInfo.class} (${paretoInfo.rank ? `الترتيب #${paretoInfo.rank}` : ''})
                    </span>
                ` : ''}
                ${velInfo.velocity_class ? `
                    <span style="font-size: 9px; padding: 4px 8px; border-radius: 6px; font-weight: 700; background: ${velBadgeColor}">
                        حركة الصنف: ${velInfo.velocity_class} ${velInfo.days_between_sales ? `(كل ${formatNumber(velInfo.days_between_sales)} يوم)` : ''}
                    </span>
                ` : ''}
            </div>

            <div class="detail-stats-grid" style="margin-top: 16px;">
                <div class="detail-stat-box">
                    <span>الإيرادات بالفترة</span>
                    <strong>${formatCurrency(p.revenue)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>الكمية المباعة</span>
                    <strong>${formatNumber(p.qty_sold)} وحدة</strong>
                </div>
                <div class="detail-stat-box">
                    <span>إجمالي التكلفة</span>
                    <strong>${formatCurrency(p.cost)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>صافي الأرباح</span>
                    <strong class="${p.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(p.profit)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>هامش الربح (%)</span>
                    <strong class="${p.margin >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(p.margin)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>عدد الأوردرات</span>
                    <strong>${formatNumber(p.orders)} أوردر</strong>
                </div>
            </div>
            
            <div class="detail-stat-box" style="grid-column: span 2; background-color: rgba(255, 255, 255, 0.03);">
                <span style="font-size: 11px;">مقارنة تسعير الوحدة</span>
                <div style="display: flex; justify-content: space-around; margin-top: 8px;">
                    <div>
                        <span style="font-size: 9px; color: var(--text-secondary);">متوسط سعر البيع</span>
                        <strong>${formatCurrency(sellingPrice)}</strong>
                    </div>
                    <div>
                        <span style="font-size: 9px; color: var(--text-secondary);">متوسط التكلفة</span>
                        <strong>${formatCurrency(costPrice)}</strong>
                    </div>
                </div>
            </div>

            ${p.profit < 0 ? `
                <div class="alert-item bullet-warning" style="margin-top: 10px;">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <div>
                        <h5 style="color: var(--color-red); font-size: 12px; font-weight: 700;">تحذير: بيع تحت التكلفة!</h5>
                        <p style="font-size: 10px; color: var(--text-secondary); margin-top: 2px;">
                            يباع هذا المنتج بمتوسط خسارة قدرها ${formatCurrency(costPrice - sellingPrice)} لكل وحدة. يرجى مراجعة تسعير البيع فوراً.
                        </p>
                    </div>
                </div>
            ` : ''}
        `;
    };

    const setupProductFilters = () => {
        const filters = [
            { id: "btn-filter-all-prod", type: "all" },
            { id: "btn-filter-neg-prod", type: "negative" },
            { id: "btn-filter-top-prod", type: "top" }
        ];
        
        filters.forEach(f => {
            const btn = document.getElementById(f.id);
            btn.classList.toggle("active-filter", state.productsTable.filterType === f.type);
            
            const newBtn = btn.cloneNode(true);
            btn.parentNode.replaceChild(newBtn, btn);
            
            newBtn.addEventListener("click", () => {
                state.productsTable.filterType = f.type;
                state.productsTable.page = 1;
                
                filters.forEach(btnInfo => {
                    document.getElementById(btnInfo.id).classList.toggle("active-filter", btnInfo.type === f.type);
                });
                
                filterAndSortProducts();
            });
        });
    };

    const setupProductSorting = () => {
        const headers = document.querySelectorAll("#table-products th.sortable");
        headers.forEach(h => {
            const newHeader = h.cloneNode(true);
            h.parentNode.replaceChild(newHeader, h);
            
            newHeader.addEventListener("click", () => {
                const field = newHeader.getAttribute("data-sort");
                if (state.productsTable.sortField === field) {
                    state.productsTable.sortAsc = !state.productsTable.sortAsc;
                } else {
                    state.productsTable.sortField = field;
                    state.productsTable.sortAsc = false;
                }
                
                document.querySelectorAll("#table-products th.sortable").forEach(head => {
                    const icon = head.querySelector("i");
                    icon.className = "fa-solid fa-sort";
                });
                
                const currentIcon = newHeader.querySelector("i");
                currentIcon.className = state.productsTable.sortAsc ? "fa-solid fa-sort-up" : "fa-solid fa-sort-down";
                
                filterAndSortProducts();
            });
        });
    };

    // 10. Customers Tab Implementation
    const renderCustomersTab = () => {
        filterAndSortCustomers();
        
        document.getElementById("count-cust-all").textContent = formatNumber(state.computed.customers.length);
        const negCount = state.computed.customers.filter(c => c.profit < 0).length;
        document.getElementById("count-cust-neg").textContent = formatNumber(negCount);
        
        const totalRev = state.computed.kpis.revenue;
        let cumulative = 0;
        const sortedByRev = [...state.computed.customers].sort((a,b) => b.revenue - a.revenue);
        let paretoCount = 0;
        for (let c of sortedByRev) {
            cumulative += c.revenue;
            paretoCount++;
            if (totalRev > 0 && cumulative / totalRev >= 0.8) break;
        }
        document.getElementById("count-cust-pareto").textContent = formatNumber(paretoCount);
        
        setupCustomerFilters();
        setupCustomerSorting();
    };

    const filterAndSortCustomers = () => {
        let list = [...state.computed.customers];
        
        if (state.searchQuery !== "") {
            list = list.filter(c => c.customer.toLowerCase().includes(state.searchQuery.toLowerCase()));
        }
        
        if (state.customersTable.filterType === "negative") {
            list = list.filter(c => c.profit < 0);
        } else if (state.customersTable.filterType === "pareto") {
            const totalRev = list.reduce((sum, c) => sum + c.revenue, 0);
            list.sort((a, b) => b.revenue - a.revenue);
            let cumulative = 0;
            let paretoList = [];
            for (let c of list) {
                cumulative += c.revenue;
                paretoList.push(c);
                if (totalRev > 0 && cumulative / totalRev >= 0.8) break;
            }
            list = paretoList;
        }
        
        const field = state.customersTable.sortField;
        const asc = state.customersTable.sortAsc;
        list.sort((a, b) => {
            let valA = a[field];
            let valB = b[field];
            
            if (field === "last_order") {
                return asc ? valA.localeCompare(valB) : valB.localeCompare(valA);
            } else {
                return asc ? valA - valB : valB - valA;
            }
        });
        
        state.computed.filteredCustomers = list;
        renderCustomersTable();
    };

    const renderCustomersTable = () => {
        const tbody = document.getElementById("body-customers");
        tbody.innerHTML = "";
        
        const page = state.customersTable.page;
        const pageSize = state.customersTable.pageSize;
        const startIdx = (page - 1) * pageSize;
        const paginatedItems = state.computed.filteredCustomers.slice(startIdx, startIdx + pageSize);
        
        if (paginatedItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">لا توجد عملاء تطابق المعايير.</td></tr>`;
            document.getElementById("customers-pagination").innerHTML = "";
            return;
        }
        
        paginatedItems.forEach(c => {
            const isSelected = state.customersTable.selected && state.customersTable.selected.customer === c.customer;
            const row = document.createElement("tr");
            if (isSelected) row.className = "selected-row";
            
            const marginVal = c.revenue > 0 ? (c.profit / c.revenue) : 0;
            
            row.innerHTML = `
                <td><strong>${c.customer}</strong></td>
                <td>${formatNumber(c.orders)} أوردر</td>
                <td>${formatCurrency(c.revenue)}</td>
                <td class="${c.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(c.profit)}</td>
                <td class="${marginVal >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(marginVal)}</td>
            `;
            
            row.addEventListener("click", () => {
                state.customersTable.selected = c;
                renderCustomersTable(); // Highlight selection
                renderCustomerDetail(c);
            });
            
            tbody.appendChild(row);
        });
        
        renderPagination("customers-pagination", state.computed.filteredCustomers.length, page, pageSize, (newPage) => {
            state.customersTable.page = newPage;
            renderCustomersTable();
        });
    };

    const renderCustomerDetail = (c) => {
        const container = document.getElementById("customer-detail-content");
        
        const marginVal = c.revenue > 0 ? (c.profit / c.revenue) : 0;
        
        const rfmInfo = DASHBOARD_DATA.rfm_customers.find(r => r.customer === c.customer) || {};
        const paretoInfo = DASHBOARD_DATA.pareto_customers.find(p => p.customer === c.customer) || {};
        
        let rfmBadgeColor = "rgba(255, 255, 255, 0.05)";
        if (rfmInfo.segment === "نشط جداً") rfmBadgeColor = "rgba(16, 185, 129, 0.15); color: var(--color-green); border: 1px solid rgba(16, 185, 129, 0.3);";
        else if (rfmInfo.segment === "راكد") rfmBadgeColor = "rgba(239, 68, 68, 0.15); color: var(--color-red); border: 1px solid rgba(239, 68, 68, 0.3);";
        
        container.innerHTML = `
            <div class="detail-item-header">
                <h4>${c.customer}</h4>
                <span>تصنيف RFM: ${rfmInfo.segment || "غير محدد"}</span>
            </div>
            
            <div style="display: flex; gap: 8px; margin-top: 4px;">
                ${paretoInfo.class ? `
                    <span style="font-size: 9px; padding: 4px 8px; border-radius: 6px; font-weight: 700; background: rgba(139, 92, 246, 0.15); color: var(--color-purple); border: 1px solid rgba(139, 92, 246, 0.3);">
                        باريتو: فئة ${paretoInfo.class} (${paretoInfo.rank ? `الترتيب #${paretoInfo.rank}` : ''})
                    </span>
                ` : ''}
                ${rfmInfo.segment ? `
                    <span style="font-size: 9px; padding: 4px 8px; border-radius: 6px; font-weight: 700; background: ${rfmBadgeColor}">
                        النشاط: ${rfmInfo.segment} ${rfmInfo.recency_days !== undefined ? `(منذ ${formatNumber(rfmInfo.recency_days)} يوم)` : ''}
                    </span>
                ` : ''}
            </div>

            <div class="detail-stats-grid" style="margin-top: 16px;">
                <div class="detail-stat-box">
                    <span>مشتريات العميل بالفترة</span>
                    <strong>${formatCurrency(c.revenue)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>إجمالي الأوردرات</span>
                    <strong>${formatNumber(c.orders)} فواتير</strong>
                </div>
                <div class="detail-stat-box">
                    <span>أرباح الشركة منه</span>
                    <strong class="${c.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(c.profit)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>هامش الربح بالفترة</span>
                    <strong class="${marginVal >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(marginVal)}</strong>
                </div>
                <div class="detail-stat-box">
                    <span>الكمية المسلمة</span>
                    <strong>${formatNumber(c.qty)} وحدة/لتر</strong>
                </div>
                <div class="detail-stat-box">
                    <span>متوسط قيمة الفاتورة</span>
                    <strong>${formatCurrency(c.avg_order)}</strong>
                </div>
            </div>
            
            <div class="detail-stat-box" style="grid-column: span 2; background-color: rgba(255, 255, 255, 0.03);">
                <span>آخر معاملة شراء بالفترة</span>
                <strong style="margin-top: 4px; font-size: 14px; color: var(--color-primary);">${c.last_order || "لا توجد سجلات"}</strong>
            </div>

            ${c.profit < 0 ? `
                <div class="alert-item bullet-warning" style="margin-top: 10px;">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <div>
                        <h5 style="color: var(--color-red); font-size: 12px; font-weight: 700;">عميل غير مربح!</h5>
                        <p style="font-size: 10px; color: var(--text-secondary); margin-top: 2px;">
                            يقوم هذا العميل بالشراء بأسعار مخصصة تقل عن التكلفة الإجمالية للمنتجات. يرجى تعديل نسبة الخصومات أو رفع حد السعر الأدنى له.
                        </p>
                    </div>
                </div>
            ` : ''}
        `;
    };

    const setupCustomerFilters = () => {
        const filters = [
            { id: "btn-cust-all", type: "all" },
            { id: "btn-cust-neg", type: "negative" },
            { id: "btn-cust-pareto", type: "pareto" }
        ];
        
        filters.forEach(f => {
            const btn = document.getElementById(f.id);
            btn.classList.toggle("active-filter", state.customersTable.filterType === f.type);
            
            const newBtn = btn.cloneNode(true);
            btn.parentNode.replaceChild(newBtn, btn);
            
            newBtn.addEventListener("click", () => {
                state.customersTable.filterType = f.type;
                state.customersTable.page = 1;
                
                filters.forEach(btnInfo => {
                    document.getElementById(btnInfo.id).classList.toggle("active-filter", btnInfo.type === f.type);
                });
                
                filterAndSortCustomers();
            });
        });
    };

    const setupCustomerSorting = () => {
        const headers = document.querySelectorAll("#table-customers th.sortable");
        headers.forEach(h => {
            const newHeader = h.cloneNode(true);
            h.parentNode.replaceChild(newHeader, h);
            
            newHeader.addEventListener("click", () => {
                const field = newHeader.getAttribute("data-sort");
                if (state.customersTable.sortField === field) {
                    state.customersTable.sortAsc = !state.customersTable.sortAsc;
                } else {
                    state.customersTable.sortField = field;
                    state.customersTable.sortAsc = false;
                }
                
                document.querySelectorAll("#table-customers th.sortable").forEach(head => {
                    const icon = head.querySelector("i");
                    icon.className = "fa-solid fa-sort";
                });
                
                const currentIcon = newHeader.querySelector("i");
                currentIcon.className = state.customersTable.sortAsc ? "fa-solid fa-sort-up" : "fa-solid fa-sort-down";
                
                filterAndSortCustomers();
            });
        });
    };

    // 11. Salespersons Performance Tab Implementation
    const renderSalespersonsTab = () => {
        const tbody = document.getElementById("body-salespersons");
        tbody.innerHTML = "";
        
        const sortedReps = [...state.computed.salespersons].sort((a,b) => b.revenue - a.revenue);
        
        sortedReps.forEach(s => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${s.salesperson}</strong></td>
                <td>${formatNumber(s.orders)} أوردر</td>
                <td>${formatCurrency(s.revenue)}</td>
                <td class="${s.profit >= 0 ? 'num-positive' : 'num-negative'}">${formatCurrency(s.profit)}</td>
                <td class="${s.margin >= 0 ? 'num-positive' : 'num-negative'}">${formatPercent(s.margin)}</td>
                <td>${formatNumber(s.customers_count)} عميل</td>
                <td>${formatCurrency(s.avg_order)}</td>
            `;
            tbody.appendChild(row);
        });

        const chartReps = sortedReps.slice(0, 8);
        const labels = chartReps.map(r => r.salesperson);
        const revenues = chartReps.map(r => r.revenue);
        const margins = chartReps.map(r => r.margin);

        // Chart 1: Revenue share
        renderChart("chart-salespersons-rev", "doughnut", {
            labels: labels,
            datasets: [{
                data: revenues,
                backgroundColor: [
                    "#3b82f6", "#8b5cf6", "#10b981", "#f59e0b",
                    "#ef4444", "#06b6d4", "#ec4899", "#14b8a6"
                ],
                borderWidth: 2,
                borderColor: "#1e293b"
            }]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "right",
                    labels: { color: "#f8fafc", font: { family: "Cairo", size: 10 } }
                }
            }
        });

        // Chart 2: Profit margin %
        renderChart("chart-salespersons-profitability", "bar", {
            labels: labels,
            datasets: [{
                label: "هامش الربح الكلي %",
                data: margins,
                backgroundColor: margins.map(m => m >= 0 ? "rgba(59, 130, 246, 0.6)" : "rgba(239, 68, 68, 0.6)"),
                borderColor: margins.map(m => m >= 0 ? "#3b82f6" : "#ef4444"),
                borderWidth: 1,
                borderRadius: 4
            }]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { grid: { color: "rgba(255, 255, 255, 0.05)" }, ticks: { color: "#94a3b8" } },
                x: { grid: { display: false }, ticks: { color: "#94a3b8", font: { size: 10 } } }
            }
        });
    };

    // 12. Inventory Tab Implementation
    const renderInventoryTab = () => {
        const totalStockVal = state.computed.kpis.current_stock_value;
        const stagnantProducts = DASHBOARD_DATA.stagnant_products;
        const stagnantVal = stagnantProducts.reduce((sum, p) => sum + p.stock_value, 0);
        
        document.getElementById("stock-kpi-total-val").textContent = formatCurrency(totalStockVal);
        document.getElementById("stock-kpi-stagnant-val").textContent = formatCurrency(stagnantVal);
        document.getElementById("stock-kpi-stagnant-share").textContent = `تمثل ${formatPercent(stagnantVal / totalStockVal)} من المخزون الكلي`;
        document.getElementById("stock-kpi-items-count").textContent = formatNumber(DASHBOARD_DATA.stock.length) + " صنف";
        document.getElementById("stock-kpi-stagnant-count").textContent = formatNumber(stagnantProducts.length) + " صنف راكد";

        filterStagnantStock();
        
        // Stock Category Chart
        const catStock = {};
        DASHBOARD_DATA.stock.forEach(s => {
            catStock[s.category] = (catStock[s.category] || 0) + s.stock_value;
        });
        
        const sortedCatStock = Object.entries(catStock).sort((a,b) => b[1] - a[1]);
        const topCatLabels = sortedCatStock.slice(0, 6).map(e => e[0]);
        const topCatValues = sortedCatStock.slice(0, 6).map(e => e[1]);
        
        if (sortedCatStock.length > 6) {
            const othersVal = sortedCatStock.slice(6).reduce((sum, e) => sum + e[1], 0);
            topCatLabels.push("أخرى");
            topCatValues.push(othersVal);
        }

        renderChart("chart-inventory-categories", "doughnut", {
            labels: topCatLabels,
            datasets: [{
                data: topCatValues,
                backgroundColor: [
                    "#8b5cf6", "#3b82f6", "#10b981", "#f59e0b",
                    "#ec4899", "#ef4444", "#94a3b8"
                ],
                borderWidth: 2,
                borderColor: "#1e293b"
            }]
        }, {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { color: "#f8fafc", font: { family: "Cairo", size: 9 } }
                }
            }
        });
    };

    const filterStagnantStock = () => {
        let list = [...DASHBOARD_DATA.stagnant_products];
        
        if (state.categoryFilter !== "all") {
            list = list.filter(s => s.category === state.categoryFilter);
        }
        
        if (state.searchQuery !== "") {
            list = list.filter(s => s.product.toLowerCase().includes(state.searchQuery.toLowerCase()) ||
                                    s.category.toLowerCase().includes(state.searchQuery.toLowerCase()));
        }
        
        list.sort((a, b) => b.stock_value - a.stock_value);
        
        state.computed.stagnant.filtered = list;
        renderStagnantTable();
    };

    const renderStagnantTable = () => {
        const tbody = document.getElementById("body-stagnant");
        tbody.innerHTML = "";
        
        const page = state.computed.stagnant.page;
        const pageSize = state.computed.stagnant.pageSize;
        const startIdx = (page - 1) * pageSize;
        const paginatedItems = state.computed.stagnant.filtered.slice(startIdx, startIdx + pageSize);
        
        if (paginatedItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="placeholder-text">لا توجد أصناف راكدة مطابقة.</td></tr>`;
            document.getElementById("stagnant-pagination").innerHTML = "";
            return;
        }
        
        paginatedItems.forEach(s => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${s.product}</strong></td>
                <td>${s.category}</td>
                <td>${formatNumber(s.stock_qty)}</td>
                <td class="num-negative">${formatCurrency(s.stock_value)}</td>
                <td style="color: var(--text-secondary); font-size: 11px;">${s.note}</td>
            `;
            tbody.appendChild(row);
        });
        
        renderPagination("stagnant-pagination", state.computed.stagnant.filtered.length, page, pageSize, (newPage) => {
            state.computed.stagnant.page = newPage;
            renderStagnantTable();
        });
    };

    // 13. Purchases & Suppliers Tab Implementation
    const renderPurchasesTab = () => {
        const tbodySupp = document.getElementById("body-suppliers");
        tbodySupp.innerHTML = "";
        
        const sortedSupps = [...state.computed.suppliers].sort((a,b) => b.total_spending - a.total_spending);
        sortedSupps.forEach(s => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${s.supplier}</strong></td>
                <td>${formatNumber(s.orders)} فواتير</td>
                <td class="num-negative">${formatCurrency(s.total_spending)}</td>
                <td>${formatNumber(s.qty_purchased)}</td>
            `;
            tbodySupp.appendChild(row);
        });

        const tbodyCat = document.getElementById("body-purchases-category");
        tbodyCat.innerHTML = "";
        const sortedPurchCats = [...state.computed.purchases_by_category].sort((a,b) => b.total_spending - a.total_spending);
        sortedPurchCats.forEach(c => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><strong>${c.category}</strong></td>
                <td class="num-negative">${formatCurrency(c.total_spending)}</td>
                <td>${formatNumber(c.qty_purchased)}</td>
                <td>${formatNumber(c.products_count)} أصناف</td>
            `;
            tbodyCat.appendChild(row);
        });
    };

    // 14. Data Quality Tab Implementation
    const renderQualityTab = () => {
        const tbody = document.getElementById("body-quality");
        tbody.innerHTML = "";
        DASHBOARD_DATA.accuracy_summary.forEach(a => {
            const row = document.createElement("tr");
            row.innerHTML = `
                <td style="width: 200px;"><strong>${a.part}</strong></td>
                <td style="width: 150px; font-weight: 700; color: var(--color-green);">${a.accuracy}</td>
                <td>${a.details}</td>
            `;
            tbody.appendChild(row);
        });

        document.getElementById("quality-summary-text").textContent = DASHBOARD_DATA.data_quality_summary || "لا توجد خلاصة متاحة.";
    };

    // 15. Pagination UI Builder
    const renderPagination = (containerId, totalItems, page, pageSize, onPageChange) => {
        const container = document.getElementById(containerId);
        container.innerHTML = "";
        
        const totalPages = Math.ceil(totalItems / pageSize);
        if (totalPages <= 1) return;
        
        const prevBtn = document.createElement("button");
        prevBtn.className = "pagination-btn";
        prevBtn.disabled = page === 1;
        prevBtn.innerHTML = '<i class="fa-solid fa-chevron-right"></i> السابق';
        prevBtn.addEventListener("click", () => onPageChange(page - 1));
        
        const nextBtn = document.createElement("button");
        nextBtn.className = "pagination-btn";
        nextBtn.disabled = page === totalPages;
        nextBtn.innerHTML = 'التالي <i class="fa-solid fa-chevron-left"></i>';
        nextBtn.addEventListener("click", () => onPageChange(page + 1));
        
        const pageSpan = document.createElement("span");
        pageSpan.className = "pagination-page";
        pageSpan.textContent = `صفحة ${formatNumber(page)} من ${formatNumber(totalPages)}`;
        
        container.appendChild(prevBtn);
        container.appendChild(pageSpan);
        container.appendChild(nextBtn);
    };

    // 16. Helper Chart Rendering Function
    const renderChart = (canvasId, type, chartData, chartOptions) => {
        const ctx = document.getElementById(canvasId);
        if (!ctx) return;
        
        if (charts[canvasId]) {
            charts[canvasId].destroy();
        }
        
        Chart.defaults.font.family = "Cairo";
        Chart.defaults.font.size = 11;
        
        charts[canvasId] = new Chart(ctx, {
            type: type,
            data: chartData,
            options: chartOptions
        });
    };

    // 17. Populate Weeks Dropdown
    const populateWeeksDropdown = () => {
        const weekSelect = document.getElementById("week-select-filter");
        if (weekSelect.options.length > 0) return; // already done
        
        weeksArray = generateWeeks();
        weeksArray.forEach((w, idx) => {
            const opt = document.createElement("option");
            opt.value = idx;
            opt.textContent = w.label;
            weekSelect.appendChild(opt);
        });
        
        // Rebuild custom wrapper for weeks select
        if (typeof initializeCustomDropdowns === "function") {
            initializeCustomDropdowns();
        }
    };

    // 18. Bind Date Filter Controls
    const initDateFilterControls = () => {
        const typeSelector = document.getElementById("date-type-filter");
        const monthContainer = document.getElementById("month-filter-container");
        const weekContainer = document.getElementById("week-filter-container");
        const dayContainer = document.getElementById("day-filter-container");
        const customContainer = document.getElementById("custom-date-container");
        
        const monthSelect = document.getElementById("month-select-filter");
        const weekSelect = document.getElementById("week-select-filter");
        const singleDateInput = document.getElementById("single-date-filter");
        const startDateInput = document.getElementById("start-date-filter");
        const endDateInput = document.getElementById("end-date-filter");

        // Set inputs limits
        const minDate = "2026-04-01";
        const maxDate = "2026-07-03";
        singleDateInput.min = minDate; singleDateInput.max = maxDate;
        startDateInput.min = minDate; startDateInput.max = maxDate;
        endDateInput.min = minDate; endDateInput.max = maxDate;

        // Initialize weeks
        populateWeeksDropdown();

        const updateDateStateAndRefresh = () => {
            const mode = typeSelector.value;
            state.date.type = mode;

            // Hide all pickers first
            monthContainer.classList.add("hidden");
            weekContainer.classList.add("hidden");
            dayContainer.classList.add("hidden");
            customContainer.classList.add("hidden");

            if (mode === "all") {
                state.date.start = "2026-04-01";
                state.date.end = "2026-07-03";
            } 
            else if (mode === "month") {
                monthContainer.classList.remove("hidden");
                const m = monthSelect.value; // YYYY-MM
                if (m === "2026-04") {
                    state.date.start = "2026-04-01"; state.date.end = "2026-04-30";
                } else if (m === "2026-05") {
                    state.date.start = "2026-05-01"; state.date.end = "2026-05-31";
                } else if (m === "2026-06") {
                    state.date.start = "2026-06-01"; state.date.end = "2026-06-30";
                }
            } 
            else if (mode === "week") {
                weekContainer.classList.remove("hidden");
                const idx = parseInt(weekSelect.value);
                const w = weeksArray[idx];
                if (w) {
                    state.date.start = w.start;
                    state.date.end = w.end;
                }
            } 
            else if (mode === "day") {
                dayContainer.classList.remove("hidden");
                const d = singleDateInput.value;
                state.date.start = d;
                state.date.end = d;
            } 
            else if (mode === "custom") {
                customContainer.classList.remove("hidden");
                state.date.start = startDateInput.value;
                state.date.end = endDateInput.value;
            }

            // Run re-aggregation
            calculateAggregations();

            // Reset pagination and row selections
            state.productsTable.page = 1;
            state.productsTable.selected = null;
            state.customersTable.page = 1;
            state.customersTable.selected = null;

            // Update header info text
            const badgeText = document.querySelector(".date-badge span");
            badgeText.textContent = `الفترة: ${formatArabicDate(state.date.start)} - ${formatArabicDate(state.date.end)}`;

            // Render current active tab content
            renderTabContent(state.activeTab);
        };

        typeSelector.addEventListener("change", updateDateStateAndRefresh);
        monthSelect.addEventListener("change", updateDateStateAndRefresh);
        weekSelect.addEventListener("change", updateDateStateAndRefresh);
        singleDateInput.addEventListener("change", () => {
            if (state.date.type === "day") updateDateStateAndRefresh();
        });
        startDateInput.addEventListener("change", () => {
            if (state.date.type === "custom") updateDateStateAndRefresh();
        });
        endDateInput.addEventListener("change", () => {
            if (state.date.type === "custom") updateDateStateAndRefresh();
        });
    };

    // 19. Bind General Filters & Events
    const initGlobalFilters = () => {
        const searchInput = document.getElementById("global-search");
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = e.target.value.trim();
            
            if (state.activeTab === "products") {
                state.productsTable.page = 1;
                filterAndSortProducts();
            } else if (state.activeTab === "customers") {
                state.customersTable.page = 1;
                filterAndSortCustomers();
            } else if (state.activeTab === "inventory") {
                state.computed.stagnant.page = 1;
                filterStagnantStock();
            }
        });
        
        const categoryFilter = document.getElementById("category-filter");
        categoryFilter.addEventListener("change", (e) => {
            state.categoryFilter = e.target.value;
            
            if (state.activeTab === "products") {
                state.productsTable.page = 1;
                filterAndSortProducts();
            } else if (state.activeTab === "inventory") {
                state.computed.stagnant.page = 1;
                filterStagnantStock();
            }
        });
    };

    // 20. Custom Dropdowns Renderer
    const initializeCustomDropdowns = () => {
        const selects = document.querySelectorAll(".header-actions select");
        
        selects.forEach(select => {
            select.style.display = "none";
            
            let wrapper = select.parentNode.querySelector(".custom-select-wrapper");
            if (wrapper) {
                wrapper.remove();
            }
            
            wrapper = document.createElement("div");
            wrapper.className = "custom-select-wrapper";
            
            const trigger = document.createElement("div");
            trigger.className = "custom-select-trigger";
            
            const activeOption = select.options[select.selectedIndex] || select.options[0];
            const selectedText = activeOption ? activeOption.textContent : "";
            
            trigger.innerHTML = `<span>${selectedText}</span><i class="fa-solid fa-chevron-down select-arrow"></i>`;
            wrapper.appendChild(trigger);
            
            const menu = document.createElement("div");
            menu.className = "custom-select-menu hidden";
            
            Array.from(select.options).forEach(opt => {
                const item = document.createElement("div");
                item.className = "custom-select-option";
                if (opt.value === select.value) {
                    item.classList.add("active");
                }
                item.setAttribute("data-value", opt.value);
                item.textContent = opt.textContent;
                
                item.addEventListener("click", (e) => {
                    e.stopPropagation();
                    
                    select.value = opt.value;
                    select.dispatchEvent(new Event("change"));
                    
                    trigger.querySelector("span").textContent = opt.textContent;
                    menu.querySelectorAll(".custom-select-option").forEach(i => i.classList.remove("active"));
                    item.classList.add("active");
                    
                    wrapper.classList.remove("open");
                    menu.classList.add("hidden");
                });
                
                menu.appendChild(item);
            });
            
            wrapper.appendChild(menu);
            
            trigger.addEventListener("click", (e) => {
                e.stopPropagation();
                
                document.querySelectorAll(".custom-select-wrapper").forEach(w => {
                    if (w !== wrapper) {
                        w.classList.remove("open");
                        w.querySelector(".custom-select-menu").classList.add("hidden");
                    }
                });
                
                const isOpen = wrapper.classList.toggle("open");
                menu.classList.toggle("hidden", !isOpen);
            });
            
            // Sync custom UI when native select changes programmatically
            select.addEventListener("change", () => {
                const currentOpt = select.options[select.selectedIndex];
                if (currentOpt) {
                    trigger.querySelector("span").textContent = currentOpt.textContent;
                    menu.querySelectorAll(".custom-select-option").forEach(i => {
                        i.classList.toggle("active", i.getAttribute("data-value") === select.value);
                    });
                }
            });
            
            select.parentNode.appendChild(wrapper);
        });
    };

    // Close custom dropdowns on clicking outside
    document.addEventListener("click", () => {
        document.querySelectorAll(".custom-select-wrapper").forEach(w => {
            w.classList.remove("open");
            w.querySelector(".custom-select-menu").classList.add("hidden");
        });
    });

    // Mobile Drawer Navigation toggle
    const setupMobileMenu = () => {
        const menuToggle = document.getElementById("menu-toggle");
        const sidebar = document.querySelector(".sidebar");
        
        let overlay = document.querySelector(".sidebar-overlay");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.className = "sidebar-overlay";
            document.body.appendChild(overlay);
        }
        
        if (menuToggle) {
            menuToggle.addEventListener("click", (e) => {
                e.stopPropagation();
                sidebar.classList.toggle("active");
                overlay.classList.toggle("active");
            });
        }
        
        overlay.addEventListener("click", () => {
            sidebar.classList.remove("active");
            overlay.classList.remove("active");
        });
        
        document.querySelectorAll(".nav-item").forEach(item => {
            item.addEventListener("click", () => {
                if (window.innerWidth <= 992) {
                    sidebar.classList.remove("active");
                    overlay.classList.remove("active");
                }
            });
        });
    };

    // 21. Application Bootstrapping
    const init = () => {
        initDateFilterControls(); // Setup dates and populated weeks list
        calculateAggregations();  // Initial aggregate run
        initTabs();               // Tab events binding
        initGlobalFilters();      // Search inputs binding
        initializeCustomDropdowns(); // Initial load of custom dropdowns
        setupMobileMenu();        // Bind mobile toggle menu
        renderOverviewTab();      // Render default tab
    };

    init();
});
