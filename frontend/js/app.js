import { fetchProduct, API_BASE_URL } from "./api.js";
import { evaluateOffline } from "./evaluation.js";
import { startScanner, stopScanner } from "./scanner.js";
import { STORAGE } from "./storage.js";
import { translate } from "./translations.js";

const $ = id => document.getElementById(id);
const app = $("app");

const FIELD_LABELS = {
    sugars_100g: "السكر",
    salt_100g: "الملح",
    fat_100g: "الدهون",
    "saturated-fat_100g": "الدهون المشبعة",
    proteins_100g: "البروتين",
    fiber_100g: "الألياف"
};

function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function fieldToArabic(field) {
    return FIELD_LABELS[field] || field;
}

function colorFromPercent(percent) {
    if (!Number.isFinite(percent)) return "#9ca3af";
    if (percent >= 70) return "#16a34a";
    if (percent >= 40) return "#eab308";
    return "#dc2626";
}

function safeColor(color) {
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color)
        ? color
        : "#9ca3af";
}

function renderLoading(message = "جاري البحث...") {
    app.innerHTML = `
        <div class="text-center py-20">
            <div class="animate-spin w-12 h-12 border-4 border-green-500 border-t-transparent rounded-full mx-auto mb-4"></div>
            <p>${escapeHTML(message)}</p>
        </div>
    `;
}

function renderMain() {
    const scans = STORAGE.getScans();

    app.innerHTML = `
        <div class="text-center pt-6 pb-8">
            <div class="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <i class="fas fa-leaf text-4xl text-green-500"></i>
            </div>
            <h2 class="text-2xl font-bold">أهلاً بك في صحتي</h2>
            <p class="text-gray-500 mt-1">امسح الباركود وتعرف على تقييم المنتج</p>
        </div>
        <button id="scan-btn" class="btn-primary w-full py-5 rounded-2xl text-white text-xl font-bold shadow-lg flex items-center justify-center gap-3">
            <i class="fas fa-camera text-2xl"></i> امسح المنتج
        </button>
        <div class="mt-8">
            <h3 class="text-gray-500 font-medium mb-3">آخر المسحات</h3>
            <div class="space-y-2">
                ${scans.length ? scans.map(scan => `
                    <div class="bg-white p-3 rounded-xl flex items-center gap-3 shadow-sm cursor-pointer" data-barcode="${escapeHTML(scan.barcode || "")}">
                        <div class="w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-sm" style="background:${safeColor(scan.color)}">${Number.isFinite(scan.percent) ? escapeHTML(scan.percent) + "%" : "—"}</div>
                        <div class="flex-1 min-w-0">
                            <p class="font-medium truncate">${escapeHTML(scan.name || "منتج")}</p>
                            <p class="text-xs text-gray-400">${escapeHTML(scan.label || "لم يُقيّم بعد")}</p>
                        </div>
                    </div>
                `).join("") : '<p class="text-center text-gray-400 text-sm py-4">لا توجد مسحات سابقة</p>'}
            </div>
        </div>
    `;

    $("scan-btn").onclick = renderScanner;
    document.querySelectorAll("[data-barcode]").forEach(el => {
        el.onclick = () => search(el.dataset.barcode);
    });
}

async function renderScanner() {
    app.innerHTML = `
        <div class="flex items-center mb-4">
            <button id="back" class="text-2xl text-gray-500 ml-2">
                <i class="fas fa-arrow-right"></i>
            </button>
            <h2 class="text-xl font-bold">امسح الباركود</h2>
        </div>
        <div id="reader" class="rounded-2xl overflow-hidden bg-black" style="min-height:300px"></div>
        <div class="mt-4">
            <p class="text-sm text-gray-500 mb-2 text-center">أو أدخل الباركود يدوياً</p>
            <div class="flex gap-2">
                <input id="manual" type="text" inputmode="numeric" placeholder="رقم الباركود" class="flex-1 border rounded-xl px-4 py-3 text-center" dir="ltr">
                <button id="manual-btn" class="btn-primary text-white px-5 rounded-xl font-bold">بحث</button>
            </div>
        </div>
    `;

    $("back").onclick = async () => {
        await stopScanner();
        renderMain();
    };

    $("manual-btn").onclick = async () => {
        const code = $("manual").value.trim();
        if (!code) return;
        await stopScanner();
        search(code);
    };

    $("manual").addEventListener("keydown", event => {
        if (event.key === "Enter") {
            $("manual-btn").click();
        }
    });

    try {
        await startScanner(
            decodedText => search(decodedText),
            () => {
                const reader = $("reader");
                if (reader) {
                    reader.innerHTML = `<div class="text-white text-center p-8">تعذر فتح الكاميرا. استخدم الإدخال اليدوي.</div>`;
                }
            }
        );
    } catch {
        const reader = $("reader");
        if (reader && !reader.innerHTML.includes("تعذر فتح الكاميرا")) {
            reader.innerHTML = `<div class="text-white text-center p-8">تعذر فتح الكاميرا. استخدم الإدخال اليدوي.</div>`;
        }
    }
}

async function search(barcode) {
    barcode = String(barcode || "").trim();
    renderLoading();

    const custom = STORAGE.getCustom(barcode);
    if (custom) {
        renderCustomResult(custom, barcode);
        return;
    }

    try {
        const product = await fetchProduct(barcode);
        renderResult(product, barcode);
    } catch (error) {
        if (error.message === "not_found") {
            renderAddProduct(barcode);
            return;
        }

        if (error.message === "invalid_barcode") {
            renderLookupError("الباركود غير صالح. تحقق من الرقم وحاول مجدداً.", barcode);
            return;
        }

        renderLookupError("تعذر الاتصال. تحقق من الإنترنت وحاول مجدداً.", barcode);
    }
}

function renderLookupError(message, barcode) {
    app.innerHTML = `
        <div class="bg-white rounded-2xl p-6 shadow-sm text-center">
            <i class="fas fa-exclamation-circle text-5xl text-amber-400 mb-4"></i>
            <h3 class="text-xl font-bold mb-2">تعذر إكمال البحث</h3>
            <p class="text-gray-500 mb-6 leading-relaxed">${escapeHTML(message)}</p>
            <button id="retry-scan" class="btn-primary w-full py-3 rounded-xl text-white font-bold mb-3">إعادة المحاولة</button>
            <button id="error-home" class="text-gray-500 text-sm">العودة للرئيسية</button>
        </div>
    `;

    $("retry-scan").onclick = () => {
        if (barcode) {
            search(barcode);
        } else {
            renderScanner();
        }
    };
    $("error-home").onclick = renderMain;
}

function renderAddProduct(barcode) {
    app.innerHTML = `
        <div class="bg-white rounded-2xl p-6 shadow-sm text-center">
            <i class="fas fa-plus-circle text-5xl text-green-400 mb-4"></i>
            <h3 class="text-xl font-bold mb-2">المنتج غير موجود</h3>
            <p class="text-gray-500 mb-6">يمكنك إضافته وتقييمه بالذكاء الاصطناعي</p>
            <input id="p-name" placeholder="اسم المنتج" class="w-full border rounded-xl px-4 py-3 mb-3">
            <textarea id="p-ing" placeholder="المكونات (اكتبها كما هي على العلبة)" class="w-full border rounded-xl px-4 py-3 mb-3 h-28"></textarea>
            <p id="add-status" class="text-sm text-red-500 mb-2 hidden"></p>
            <button id="ai-eval" class="btn-primary w-full py-3 rounded-xl text-white font-bold mb-3">قيّم بالذكاء الاصطناعي واحفظ</button>
            <button id="add-cancel" class="text-gray-500 text-sm">إلغاء</button>
        </div>
    `;

    $("add-cancel").onclick = renderMain;

    $("ai-eval").onclick = async () => {
        const name = $("p-name").value.trim() || "منتج جديد";
        const ingredients = $("p-ing").value.trim();
        const statusEl = $("add-status");
        const btn = $("ai-eval");

        if (!ingredients) {
            statusEl.textContent = "اكتب المكونات أولاً";
            statusEl.classList.remove("hidden");
            return;
        }

        statusEl.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "جاري التقييم...";

        try {
            const result = await evaluateWithAI(ingredients);
            const customData = { name, ingredients, ...result, barcode };
            STORAGE.saveCustom(barcode, customData);
            STORAGE.addScan({
                barcode,
                name,
                percent: result.percent,
                label: result.label,
                color: result.color
            });
            renderCustomResult(customData, barcode);
        } catch (err) {
            console.error("Groq analysis:", err);
            statusEl.textContent = err.message && !err.message.includes(" ")
                ? "تعذر التحليل. تحقق من الاتصال وحاول مجدداً."
                : (err.message || "تعذر التحليل. تحقق من الاتصال وحاول مجدداً.");
            statusEl.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = "قيّم بالذكاء الاصطناعي واحفظ";
        }
    };
}

async function evaluateWithAI(ingredients) {
    const response = await fetch(`${API_BASE_URL}/api/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingredients })
    });

    let data = {};
    try {
        data = await response.json();
    } catch {
        data = {};
    }

    if (!response.ok) {
        throw new Error(data.message || "تعذر التحليل. تحقق من الاتصال وحاول مجدداً.");
    }

    const percent = Number(data.percent);
    if (!Number.isFinite(percent)) {
        throw new Error("تعذر قراءة نتيجة التقييم. حاول مجدداً.");
    }

    return {
        percent,
        label: data.label || "لم يُقيّم بعد",
        reason: data.reason || "",
        color: colorFromPercent(percent),
        rated: true
    };
}

function renderCustomResult(data, barcode) {
    const percentText = Number.isFinite(data.percent)
        ? `${escapeHTML(data.percent)}%`
        : "—";

    app.innerHTML = `
        <div class="flex items-center mb-4">
            <button id="custom-back" class="text-2xl text-gray-500 ml-2">
                <i class="fas fa-arrow-right"></i>
            </button>
            <h2 class="text-xl font-bold">نتيجة المسح</h2>
        </div>
        <div class="bg-white rounded-2xl p-5 shadow-sm space-y-5 text-center">
            <h3 class="text-2xl font-bold">${escapeHTML(data.name || "منتج")}</h3>
            <div class="score-circle" style="background:${safeColor(data.color)}">
                <span class="text-4xl">${percentText}</span>
            </div>
            <p class="text-lg font-bold">${escapeHTML(data.label || "لم يُقيّم بعد")}</p>
            ${data.reason ? `
                <p class="text-sm text-gray-600 leading-relaxed">
                    ${escapeHTML(data.reason)}
                </p>
            ` : ""}
            <div class="text-right">
                <h4 class="font-bold mb-2">
                    <i class="fas fa-list-ul text-green-500"></i>
                    المكونات
                </h4>
                <p class="bg-gray-50 rounded-xl p-3 text-sm">
                    ${escapeHTML(data.ingredients || "غير متوفرة")}
                </p>
            </div>
            <button id="custom-new-scan" class="btn-primary w-full py-3 rounded-xl text-white font-bold">مسح جديد</button>
        </div>
    `;

    $("custom-back").onclick = renderMain;
    $("custom-new-scan").onclick = renderScanner;
}

function renderResult(product, barcode) {
    let ev;
    try {
        ev = evaluateOffline(product) || {};
    } catch (error) {
        console.error("evaluateOffline failed:", error);
        ev = { rated: false, status: "insufficient", reason: "تعذر تقييم المنتج." };
    }

    const status = ev.status
        || (ev.percent != null ? "full" : "insufficient");

    const name = product.product_name_ar
        || product.product_name
        || "منتج";

    const ingredients = translate(
        product.ingredients_text_ar || product.ingredients_text || ""
    );

    // ✅ الحقل الصحيح هو ev.missing وليس ev.missingFields
    const missing = Array.isArray(ev.missing) ? ev.missing : [];

    const isInsufficient = status === "insufficient" || ev.percent == null;
    const isPartial = !isInsufficient && status === "partial";

    STORAGE.addScan({
        barcode,
        name,
        percent: isInsufficient ? null : ev.percent,
        label: isInsufficient ? "غير مقيّم" : (ev.label || "لم يُقيّم بعد"),
        color: ev.color || "#9ca3af"
    });

    // ===== بطاقة التقييم =====
    let scoreHTML = "";

    if (isInsufficient) {
        scoreHTML = `
            <div class="bg-amber-50 border border-amber-200 rounded-xl p-4 text-right">
                <p class="font-bold text-amber-800 mb-1">
                    <i class="fas fa-exclamation-triangle"></i>
                    لا تتوفر بيانات غذائية كافية
                </p>
                <p class="text-sm text-amber-700 leading-relaxed">
                    لم نجد قيم السكر أو الملح أو الدهون لهذا المنتج،
                    لذا لن نعطيك نسبة قد تكون مضلّلة.
                </p>
            </div>
        `;
    } else {
        const confidenceText = Number.isFinite(ev.confidence)
            ? `${ev.confidence}%`
            : "";

        const partialBanner = isPartial ? `
            <div class="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-sm text-amber-800 text-right">
                ⚠️ تقييم مبدئي${confidenceText ? ` — ${escapeHTML(confidenceText)} من البيانات متوفرة` : ""}
            </div>
        ` : "";

        const lowConfidenceNote = isPartial && ev.lowConfidence ? `
            <p class="text-xs text-red-600 text-right">
                <i class="fas fa-exclamation-circle"></i>
                ثقة منخفضة — ${escapeHTML(String(ev.available ?? "?"))} من ${escapeHTML(String(ev.total ?? "?"))} حقول
            </p>
        ` : "";

        const missingNote = isPartial && missing.length ? `
            <p class="text-xs text-gray-500 text-right">
                بيانات ناقصة: ${escapeHTML(missing.map(fieldToArabic).join("، "))}
            </p>
        ` : "";

        scoreHTML = `
            ${partialBanner}

            <div class="score-circle"
                style="background:${escapeHTML(ev.color || "#9ca3af")}">
                <span class="text-4xl">${escapeHTML(ev.percent)}%</span>
            </div>

            <p class="text-lg font-bold">
                ${escapeHTML(ev.label || "لم يُقيّم بعد")}
            </p>

            ${missingNote}
            ${lowConfidenceNote}
        `;
    }

    // ===== Groq: متاح في insufficient و partial =====
    const showGroq = isInsufficient || isPartial;

    const groqHTML = showGroq ? `
        <div class="border-t pt-4 mt-2 text-right">
            <h4 class="font-bold mb-2">
                <i class="fas fa-robot text-green-500"></i>
                ${isInsufficient
                    ? "تحليل إضافي بواسطة الذكاء الاصطناعي"
                    : "تحسين التقييم بالذكاء الاصطناعي"}
            </h4>

            <p class="text-xs text-gray-500 mb-2 leading-relaxed">
                ${isInsufficient
                    ? "أدخل المكونات يدوياً وسنرسلها إلى Groq للتقييم. لن يتم استدعاء Groq إلا بعد ضغط الزر."
                    : "البيانات الحالية جزئية. أضف المكونات لتحليل أدق عبر Groq."}
            </p>

            <textarea id="groq-ing"
                placeholder="المكونات كما هي على العلبة"
                class="w-full border rounded-xl px-4 py-3 mb-2 h-24 text-sm"></textarea>

            <button id="groq-btn"
                class="btn-primary w-full py-3 rounded-xl text-white font-bold">
                ${isInsufficient ? "تحليل بواسطة Groq" : "تحسين التقييم بالذكاء الاصطناعي"}
            </button>

            <p id="groq-status" class="text-sm text-gray-500 mt-2 text-center"></p>
        </div>
    ` : "";

    // ===== الصفحة =====
    app.innerHTML = `
        <div class="flex items-center mb-4">
            <button id="result-back" class="text-2xl text-gray-500 ml-2">
                <i class="fas fa-arrow-right"></i>
            </button>
            <h2 class="text-xl font-bold">نتيجة المسح</h2>
        </div>

        <div class="bg-white rounded-2xl p-5 shadow-sm space-y-4 text-center">
            <h3 class="text-2xl font-bold">${escapeHTML(name)}</h3>
            <p class="text-gray-400">${escapeHTML(product.brands || "")}</p>

            ${scoreHTML}

            ${ev.reason ? `
                <p class="text-sm text-gray-600 leading-relaxed">
                    ${escapeHTML(ev.reason)}
                </p>
            ` : ""}

            <div class="text-right">
                <h4 class="font-bold mb-2">
                    <i class="fas fa-list-ul text-green-500"></i>
                    المكونات
                </h4>
                <p class="bg-gray-50 rounded-xl p-3 text-sm">
                    ${escapeHTML(ingredients || "غير متوفرة")}
                </p>
            </div>

            ${groqHTML}

            <button id="new-scan"
                class="btn-primary w-full py-3 rounded-xl text-white font-bold">
                مسح جديد
            </button>
        </div>
    `;

    $("result-back").onclick = renderMain;
    $("new-scan").onclick = renderScanner;

    if (showGroq && $("groq-btn")) {
        $("groq-btn").onclick = async () => {
            const groqIngredients = $("groq-ing").value.trim();
            const statusEl = $("groq-status");
            const btn = $("groq-btn");

            if (!groqIngredients) {
                statusEl.textContent = "اكتب المكونات أولاً";
                return;
            }

            btn.disabled = true;
            btn.textContent = "جاري التحليل...";
            statusEl.textContent = "";

            try {
                const result = await evaluateWithAI(groqIngredients);

                const customData = { name, ingredients: groqIngredients, ...result, barcode };
                STORAGE.saveCustom(barcode, customData);

                STORAGE.addScan({
                    barcode,
                    name,
                    percent: result.percent,
                    label: result.label,
                    color: result.color
                });

                renderCustomResult(customData, barcode);
            } catch (err) {
                console.error("Groq analysis:", err);
                statusEl.textContent = "تعذر التحليل. تحقق من الاتصال وحاول مجدداً.";
                btn.disabled = false;
                btn.textContent = isInsufficient
                    ? "تحليل بواسطة Groq"
                    : "تحسين التقييم بالذكاء الاصطناعي";
            }
        };
    }
}

function init() {
    if (!app) {
        console.error("عنصر التطبيق غير موجود.");
        return;
    }

    const homeBtn = $("home-btn");
    if (homeBtn) {
        homeBtn.onclick = async () => {
            await stopScanner();
            renderMain();
        };
    }

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    renderMain();
}

init();
