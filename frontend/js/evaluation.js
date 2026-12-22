// ============================================================
// محرك التقييم الغذائي المحلي - Sehaty
// يميز بين القيمة صفر والبيانات غير المتوفرة
// ============================================================

const NUTRITION_FIELDS = {
    sugars_100g: {
        label: "السكر",
        max: 50,
        lowerIsBetter: true
    },
    salt_100g: {
        label: "الملح",
        max: 5,
        lowerIsBetter: true
    },
    fat_100g: {
        label: "الدهون",
        max: 30,
        lowerIsBetter: true
    },
    "saturated-fat_100g": {
        label: "الدهون المشبعة",
        max: 10,
        lowerIsBetter: true
    },
    proteins_100g: {
        label: "البروتين",
        max: 20,
        lowerIsBetter: false
    },
    fiber_100g: {
        label: "الألياف",
        max: 10,
        lowerIsBetter: false
    }
};

// عتبات التحذير من القيم المرتفعة (لكل 100 غرام)
const CONCERN_THRESHOLDS = [
    { key: "sugars_100g",        max: 15,  label: "السكر" },
    { key: "salt_100g",          max: 1.5, label: "الملح" },
    { key: "saturated-fat_100g", max: 5,   label: "الدهون المشبعة" },
    { key: "fat_100g",           max: 20,  label: "الدهون" }
];

// ------------------------------------------------------------
// قراءة القيمة الغذائية بأمان
//
// ⚠️ تحذير مهم للمطورين:
// لا تستخدم `|| 0` أو `?? 0` هنا مطلقاً.
// الصفر قيمة غذائية حقيقية (منتج بلا سكر فعلاً).
// الفراغ / null / undefined / "" تعني "بيانات غير متوفرة"
// ويجب أن تبقى null حتى لا تُحتسب كأنها صفر في الحسابات.
//
// المدخلات المقبولة: رقم أو نص رقمي غير سالب.
// المخرجات: رقم >= 0، أو null إذا كانت البيانات غير متوفرة.
// ------------------------------------------------------------
function readNutriment(nutriments, key) {
    const value = nutriments?.[key];

    if (
        value === undefined ||
        value === null ||
        (typeof value === "string" && value.trim() === "")
    ) {
        return null;
    }

    const number = Number(value);

    if (!Number.isFinite(number) || number < 0) {
        return null;
    }

    return number;
}

// حساب نسبة اكتمال البيانات الغذائية
function computeCompleteness(nutriments) {
    const keys = Object.keys(NUTRITION_FIELDS);
    const missing = [];

    let available = 0;

    for (const key of keys) {
        if (readNutriment(nutriments, key) === null) {
            missing.push(NUTRITION_FIELDS[key].label);
        } else {
            available++;
        }
    }

    return {
        ratio: available / keys.length,
        available,
        total: keys.length,
        missing
    };
}

// استخراج القيم الغذائية المقلقة (المرتفعة)
// تُستخدم لتوضيح سبب التقييم المنخفض للمستخدم
function buildConcerns(nutriments) {
    const concerns = [];

    for (const check of CONCERN_THRESHOLDS) {
        const value = readNutriment(nutriments, check.key);
        if (value !== null && value > check.max) {
            concerns.push(check.label);
        }
    }

    return concerns;
}

// درجات Nutri-Score
const NS_SCORES = {
    a: 90,
    b: 78,
    c: 52,
    d: 32,
    e: 15
};

export function evaluateOffline(product) {
    const rawNutriments = product?.nutriments;

    // حماية من أن تأتي nutriments كمصفوفة أو نص من Open Food Facts
    const nutriments =
        rawNutriments &&
        typeof rawNutriments === "object" &&
        !Array.isArray(rawNutriments)
            ? rawNutriments
            : {};

    const ns = String(
        product?.nutriscore_grade || ""
    ).trim().toLowerCase();

    const {
        ratio,
        missing,
        available,
        total
    } = computeCompleteness(nutriments);

    const confidence = Math.round(ratio * 100);

    const validNutriScore = Object.hasOwn(NS_SCORES, ns);

    const nutriScoreInfo = validNutriScore
        ? { grade: ns.toUpperCase() }
        : null;

    // --------------------------------------------------------
    // المستوى الأول: البيانات غير كافية (أقل من 50%)
    // --------------------------------------------------------

    if (ratio < 0.5) {
        return {
            rated: false,
            status: "insufficient",
            nextAction: "use_groq",

            percent: null,
            label: "البيانات غير كافية",
            color: "#6b7280",

            reason:
                "لا تتوفر بيانات غذائية كافية لإصدار تقييم موثوق.",

            confidence,
            lowConfidence: true,
            missing,
            available,
            total,
            nutriScoreInfo
        };
    }

    // --------------------------------------------------------
    // حساب التقييم المحلي مع تجاهل القيم غير المتوفرة
    // --------------------------------------------------------

    let sum = 0;
    let used = 0;

    for (const [key, config] of Object.entries(NUTRITION_FIELDS)) {
        const value = readNutriment(nutriments, key);

        if (value === null) {
            continue;
        }

        const normalized = Math.min(
            value / config.max,
            1
        ) * 100;

        const score = config.lowerIsBetter
            ? 100 - normalized
            : normalized;

        sum += score;
        used++;
    }

    // حماية دفاعية: لا توجد أي قيمة قابلة للحساب رغم ratio >= 0.5
    // (نظرياً غير ممكن، لكن يحمي من تغييرات مستقبلية في NUTRITION_FIELDS)
    if (used === 0) {
        return {
            rated: false,
            status: "insufficient",
            nextAction: "use_groq",

            percent: null,
            label: "البيانات غير كافية",
            color: "#6b7280",

            reason:
                "لا تتوفر أي قيم غذائية قابلة للحساب.",

            confidence: 0,
            lowConfidence: true,
            missing,
            available,
            total,
            nutriScoreInfo
        };
    }

    const localScore = Math.round(sum / used);

    // --------------------------------------------------------
    // دمج Nutri-Score مع وزن ديناميكي حسب اكتمال البيانات
    //
    // full     (ratio >= 0.8): وزن Nutri-Score = 40%
    // partial  (ratio < 0.8) : وزن Nutri-Score = 25%
    //
    // السبب: عند نقص البيانات المحلية، نُقلل من تأثير Nutri-Score
    // حتى لا يُعطي درجة عالية رغم اعتمادنا على بيانات ناقصة.
    // --------------------------------------------------------

    const isFull = ratio >= 0.8;

    let finalScore = localScore;

    if (validNutriScore) {
        const nsWeight = isFull ? 0.4 : 0.25;
        const localWeight = 1 - nsWeight;
        finalScore = Math.round(
            localScore * localWeight +
            NS_SCORES[ns] * nsWeight
        );
    }

    // --------------------------------------------------------
    // تحديد التصنيف والسبب
    // --------------------------------------------------------

    let label;
    let color;
    let reason;

    if (finalScore >= 70) {
        label = "جيد";
        color = "#16a34a";
        reason = "القيم الغذائية المتوفرة ضمن النطاق الصحي.";
    } else if (finalScore >= 40) {
        label = "متوسط";
        color = "#eab308";
        reason = "بعض القيم الغذائية تحتاج إلى انتباه.";
    } else {
        label = "يُفضل تجنبه";
        color = "#dc2626";

        const concerns = buildConcerns(nutriments);
        reason = concerns.length
            ? `نسب مرتفعة من: ${concerns.join("، ")}.`
            : "توجد قيم غذائية تحتاج إلى الحذر.";
    }

    // إضافة تنبيه البيانات الناقصة في حالة partial
    if (!isFull) {
        reason += " (تقييم مبدئي - بعض القيم الغذائية غير متوفرة)";
    }

    // --------------------------------------------------------
    // تحديد مستوى الثقة
    // partial مع ratio بين 0.5 و0.65 = ثقة منخفضة تستحق تنبيهاً
    // --------------------------------------------------------

    const lowConfidence = ratio >= 0.5 && ratio < 0.65;

    return {
        rated: true,

        status: isFull ? "full" : "partial",

        nextAction: isFull
            ? "none"
            : "optional_groq",

        percent: finalScore,
        label,
        color,
        reason,

        confidence,
        lowConfidence,
        missing,
        available,
        total,
        nutriScoreInfo
    };
}