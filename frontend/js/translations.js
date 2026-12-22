
export const TRANSLATIONS = {
    "lait": "حليب",
    "sucre": "سكر",
    "amidon": "نشا",
    "sel": "ملح",
    "huile": "زيت",
    "eau": "ماء",
    "farine": "دقيق",
    "glucose": "جلوكوز",
    "huile de palme": "زيت النخيل"
};

export function translate(text) {
    if (!text) return "لا توجد معلومات";

    let result = text;

    Object.keys(TRANSLATIONS).forEach(key => {
        result = result.replace(
            new RegExp(key, "gi"),
            TRANSLATIONS[key]
        );
    });

    return result;
}
