
export const STORAGE = {
    getScans() {
        try {
            return JSON.parse(
                localStorage.getItem("sehaty_scans") || "[]"
            );
        } catch {
            return [];
        }
    },

    addScan(item) {
        const scans = this.getScans().filter(
            scan => scan.barcode !== item.barcode
        );

        scans.unshift(item);

        localStorage.setItem(
            "sehaty_scans",
            JSON.stringify(scans.slice(0, 20))
        );
    },

    getCustom(barcode) {
        try {
            return JSON.parse(
                localStorage.getItem("custom_" + barcode) || "null"
            );
        } catch {
            return null;
        }
    },

    saveCustom(barcode, data) {
        localStorage.setItem(
            "custom_" + barcode,
            JSON.stringify(data)
        );
    },

    saveImage(barcode, dataUrl) {
        localStorage.setItem("img_" + barcode, dataUrl);
    },

    getImage(barcode) {
        return localStorage.getItem("img_" + barcode);
    }
};
