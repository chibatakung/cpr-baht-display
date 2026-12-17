export class BahtConverter {
  static getRate() {
    const rate = game.settings.get("cpr-baht-display", "ebToBahtRate");
    return Number.isFinite(Number(rate)) && Number(rate) > 0 ? Number(rate) : 10;
  }

  static getModifierPercent() {
    const mod = game.settings.get("cpr-baht-display", "priceModifierPercent");
    return Number.isFinite(Number(mod)) ? Number(mod) : 0;
  }

  static ebToBaht(ebAmount, { applyModifier = false } = {}) {
    const baseEb = Number(ebAmount) || 0;
    const multiplier = applyModifier ? 1 + (this.getModifierPercent() / 100) : 1;
    return Math.round(baseEb * multiplier * this.getRate());
  }

  static formatBaht(bahtAmount) {
    return `${Number(bahtAmount || 0).toLocaleString("th-TH")} ฿`;
  }

  static formatEb(ebAmount) {
    return `${Number(ebAmount || 0).toLocaleString("en-US")} eb`;
  }

  static formatBadge(ebAmount, { applyModifier = false } = {}) {
    const eb = Number(ebAmount) || 0;
    const baht = this.ebToBaht(eb, { applyModifier });
    const mode = game.settings.get("cpr-baht-display", "displayMode");

    if (mode === "baht-plain") return this.formatBaht(baht);
    if (mode === "inline") return `${this.formatEb(eb)} / ${this.formatBaht(baht)}`;
    if (mode === "eb-paren") return `${this.formatEb(eb)} (${this.formatBaht(baht)})`;
    return `≈ ${this.formatBaht(baht)}`;
  }
}
