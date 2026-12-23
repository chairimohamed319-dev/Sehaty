
require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();

const PORT = process.env.PORT || 3000;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

// Security headers
// CSP disabled temporarily because the frontend currently uses external CDNs.
// We will configure a strict CSP when we move these assets locally.
app.use(helmet({
    contentSecurityPolicy: false
}));

app.disable("x-powered-by");

const allowedOrigins = new Set([
    "https://localhost",
    "capacitor://localhost",
    "http://localhost",
    "https://sehaty-kp2z.onrender.com"
]);

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
            return callback(null, true);
        }

        return callback(null, false);
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    optionsSuccessStatus: 204
}));

app.use(express.json({ limit: "10kb" }));

// Rate limiting
const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        error: "too_many_requests",
        message: "طلبات كثيرة. حاول بعد دقيقة."
    }
});

app.use("/api/", apiLimiter);

// Health check
app.get("/api/health", (req, res) => {
    res.json({
        status: "ok",
        service: "Sehaty API"
    });
});

// AI product evaluation
app.post("/api/evaluate", async (req, res) => {
    try {
        const { ingredients } = req.body || {};

        if (
            typeof ingredients !== "string" ||
            ingredients.trim().length < 2 ||
            ingredients.length > 4000
        ) {
            return res.status(400).json({
                error: "invalid_ingredients",
                message: "يرجى إدخال مكونات صحيحة."
            });
        }

        if (!GROQ_API_KEY) {
            return res.status(503).json({
                error: "ai_not_configured",
                message: "خدمة الذكاء الاصطناعي غير مهيأة حالياً."
            });
        }

        const response = await fetch(
            "https://api.groq.com/openai/v1/chat/completions",
            {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${GROQ_API_KEY}`,
                    "Content-Type": "application/json"
                },
                signal: AbortSignal.timeout(30000),
                body: JSON.stringify({
                    model: GROQ_MODEL,
                    messages: [
                        {
                            role: "system",
                            content: `أنت مساعد متخصص في تحليل المعلومات الغذائية.
قيّم قائمة المكونات بحذر، ولا تخترع معلومات غير موجودة.
لا تعتبر التقييم تشخيصاً طبياً.
أعد JSON فقط بالشكل التالي:
{
  "percent": 75,
  "label": "جيد",
  "reason": "سبب مختصر باللغة العربية"
}
النسبة من 0 إلى 100.
التصنيف يجب أن يكون واحداً من:
جيد، متوسط، يُفضل تجنبه.
إذا كانت المعلومات غير كافية، وضح ذلك في السبب.`
                        },
                        {
                            role: "user",
                            content: `حلل المكونات الغذائية التالية:\n${ingredients.trim()}`
                        }
                    ],
                    response_format: {
                        type: "json_object"
                    },
                    temperature: 0.2,
                    max_completion_tokens: 300
                })
            }
        );

        if (!response.ok) {
            console.error("Groq API error:", response.status);

            return res.status(502).json({
                error: "ai_provider_error",
                message: "تعذر الحصول على تقييم من خدمة الذكاء الاصطناعي."
            });
        }

        const result = await response.json();

        const content = result.choices?.[0]?.message?.content;

        if (!content) {
            throw new Error("empty_ai_response");
        }

        const evaluation = JSON.parse(content);

        const percent = Number(evaluation.percent);
        const allowedLabels = ["جيد", "متوسط", "يُفضل تجنبه"];

        if (
            !Number.isFinite(percent) ||
            percent < 0 ||
            percent > 100 ||
            !allowedLabels.includes(evaluation.label)
        ) {
            throw new Error("invalid_ai_result");
        }

        return res.json({
            percent,
            label: evaluation.label,
            reason: String(evaluation.reason || "").slice(0, 500)
        });

    } catch (error) {
        console.error("Evaluation error:", error.message);

        if (error.name === "TimeoutError") {
            return res.status(504).json({
                error: "ai_timeout",
                message: "انتهت مهلة التقييم. حاول مجدداً."
            });
        }

        return res.status(500).json({
            error: "internal_error",
            message: "حدث خطأ أثناء تقييم المنتج."
        });
    }
});

// Serve frontend
const frontendPath = path.join(__dirname, "../frontend");

app.use(express.static(frontendPath));

app.get("/{*splat}", (req, res) => {
    res.sendFile(path.join(frontendPath, "index.html"));
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
    console.log(`Sehaty server running on port ${PORT}`);
});
