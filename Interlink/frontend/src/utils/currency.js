/**
 * Format a numeric monetary value consistently across the Projects UI.
 * Uses locale-aware currency symbols (e.g. "$75,000" for USD, "₹75,000" for INR)
 * and preserves fractional cents/paise only when non-zero.
 */
export function formatCurrency(amount, currency = "INR") {
    const num = Number(amount) || 0;
    const rawCode = String(currency || "INR").trim().toUpperCase();
    const symbolToCode = { $: "USD", "₹": "INR", "€": "EUR", "£": "GBP" };
    const code = symbolToCode[rawCode] || rawCode || "INR";
    const locale = code === "INR" ? "en-IN" : "en-US";
    const hasFraction = Math.abs(num % 1) > 0.001;

    try {
        return new Intl.NumberFormat(locale, {
            style: "currency",
            currency: code,
            minimumFractionDigits: hasFraction ? 2 : 0,
            maximumFractionDigits: 2
        }).format(num);
    } catch {
        return `${code} ${num.toLocaleString(locale, {
            minimumFractionDigits: hasFraction ? 2 : 0,
            maximumFractionDigits: 2
        })}`;
    }
}
