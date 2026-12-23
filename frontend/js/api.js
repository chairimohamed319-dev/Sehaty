
const OPEN_FOOD_FACTS_API =
    "https://world.openfoodfacts.org/api/v0/product";

export const API_BASE_URL = "https://sehaty-kp2z.onrender.com";

export async function fetchProduct(barcode) {
    if (!/^\d{8,14}$/.test(barcode)) {
        throw new Error("invalid_barcode");
    }

    const response = await fetch(
        `${OPEN_FOOD_FACTS_API}/${encodeURIComponent(barcode)}.json`
    );

    if (!response.ok) {
        throw new Error("api_error");
    }

    const data = await response.json();

    if (data.status !== 1) {
        throw new Error("not_found");
    }

    return data.product;
}
