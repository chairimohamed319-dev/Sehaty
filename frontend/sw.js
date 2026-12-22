
const CACHE_NAME = "sehaty-v2";

const APP_FILES = [
    "./",
    "./index.html",
    "./manifest.json",
    "./css/style.css",
    "./js/app.js",
    "./js/api.js",
    "./js/scanner.js",
    "./js/storage.js",
    "./js/evaluation.js",
    "./js/translations.js"
];

const appURL = (path) => new URL(
    path,
    self.registration.scope
).href;

// تثبيت التطبيق وتخزين الملفات الأساسية
self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES.map(appURL)))
            .then(() => self.skipWaiting())
    );
});

// حذف النسخ القديمة
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key => key.startsWith("sehaty-") && key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

// معالجة الطلبات
self.addEventListener("fetch", event => {
    const request = event.request;

    if (request.method !== "GET") return;

    const url = new URL(request.url);

    // لا نخزّن الخدمات الخارجية أو طلبات Backend
    if (url.origin !== self.location.origin) return;

    const scopePath = new URL(self.registration.scope).pathname;

    if (url.pathname.startsWith(scopePath + "api/")) return;

    // عرض الصفحة المحفوظة عند انقطاع الإنترنت
    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request).catch(async () => {
                return await caches.match(appURL("./index.html"));
            })
        );
        return;
    }

    // الملفات الثابتة
    event.respondWith(
        caches.match(request).then(cached => {
            return cached || fetch(request);
        })
    );
});
