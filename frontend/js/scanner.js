
let scannerInstance = null;

export async function startScanner(onScan, onError = () => {}) {
    if (!window.Html5Qrcode) {
        throw new Error("scanner_library_not_loaded");
    }

    scannerInstance = new Html5Qrcode("reader");

    try {
        await scannerInstance.start(
            { facingMode: "environment" },
            {
                fps: 10,
                qrbox: 250
            },
            async (decodedText) => {
                await stopScanner();
                onScan(decodedText);
            },
            () => {}
        );
    } catch (error) {
        await stopScanner();
        onError(error);
        throw error;
    }
}

export async function stopScanner() {
    if (!scannerInstance) return;

    const currentScanner = scannerInstance;
    scannerInstance = null;

    try {
        await currentScanner.stop();
    } catch (error) {
        console.warn("Scanner stop:", error);
    }

    try {
        currentScanner.clear();
    } catch (error) {
        console.warn("Scanner clear:", error);
    }
}
