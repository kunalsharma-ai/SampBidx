/** Amounts in English words for quotations: USD 9000 becomes "Nine thousand Dollars". */
import Decimal from "decimal.js";
import { currencyDecimals } from "./pricing";

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const below1000 = (n: number): string => {
  if (n < 20) return SMALL[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${SMALL[n % 10]}` : "");
  return `${SMALL[Math.floor(n / 100)]} hundred${n % 100 ? ` ${below1000(n % 100)}` : ""}`;
};
const WESTERN: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
const INDIAN: [number, string][] = [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"]];
function words(n: number, scale: [number, string][]): string {
  if (n < 1000) return below1000(n);
  const [size, name] = scale.find(([s]) => n >= s)!;
  return `${words(Math.floor(n / size), scale)} ${name}${n % size ? ` ${words(n % size, scale)}` : ""}`;
}

/** Singular and plural of the currency and of its smaller unit. */
const NAMES: Record<string, [string, string, string?, string?]> = {
  USD: ["Dollar", "Dollars", "Cent", "Cents"], EUR: ["Euro", "Euros", "Cent", "Cents"], GBP: ["Pound", "Pounds", "Penny", "Pence"], INR: ["Rupee", "Rupees", "Paisa", "Paise"],
  AED: ["UAE Dirham", "UAE Dirhams", "Fils", "Fils"], AUD: ["Australian Dollar", "Australian Dollars", "Cent", "Cents"], BRL: ["Brazilian Real", "Brazilian Reais", "Centavo", "Centavos"],
  CAD: ["Canadian Dollar", "Canadian Dollars", "Cent", "Cents"], CHF: ["Swiss Franc", "Swiss Francs", "Centime", "Centimes"], CNY: ["Chinese Yuan", "Chinese Yuan", "Fen", "Fen"],
  DKK: ["Danish Krone", "Danish Kroner", "Øre", "Øre"], HKD: ["Hong Kong Dollar", "Hong Kong Dollars", "Cent", "Cents"], IDR: ["Indonesian Rupiah", "Indonesian Rupiah", "Sen", "Sen"],
  JPY: ["Japanese Yen", "Japanese Yen"], KRW: ["South Korean Won", "South Korean Won"], MXN: ["Mexican Peso", "Mexican Pesos", "Centavo", "Centavos"], MYR: ["Malaysian Ringgit", "Malaysian Ringgit", "Sen", "Sen"],
  NOK: ["Norwegian Krone", "Norwegian Kroner", "Øre", "Øre"], NZD: ["New Zealand Dollar", "New Zealand Dollars", "Cent", "Cents"], PHP: ["Philippine Peso", "Philippine Pesos", "Centavo", "Centavos"],
  PLN: ["Polish Zloty", "Polish Zlotys", "Grosz", "Groszy"], SAR: ["Saudi Riyal", "Saudi Riyals", "Halala", "Halalas"], SEK: ["Swedish Krona", "Swedish Kronor", "Öre", "Öre"],
  SGD: ["Singapore Dollar", "Singapore Dollars", "Cent", "Cents"], THB: ["Thai Baht", "Thai Baht", "Satang", "Satang"], TRY: ["Turkish Lira", "Turkish Lira", "Kurus", "Kurus"],
  VND: ["Vietnamese Dong", "Vietnamese Dong"], ZAR: ["South African Rand", "South African Rand", "Cent", "Cents"], BDT: ["Bangladeshi Taka", "Bangladeshi Taka", "Poisha", "Poisha"],
  PKR: ["Pakistani Rupee", "Pakistani Rupees", "Paisa", "Paise"], LKR: ["Sri Lankan Rupee", "Sri Lankan Rupees", "Cent", "Cents"], NPR: ["Nepalese Rupee", "Nepalese Rupees", "Paisa", "Paise"],
  QAR: ["Qatari Riyal", "Qatari Riyals", "Dirham", "Dirhams"], KWD: ["Kuwaiti Dinar", "Kuwaiti Dinars", "Fils", "Fils"], BHD: ["Bahraini Dinar", "Bahraini Dinars", "Fils", "Fils"],
  OMR: ["Omani Rial", "Omani Rials", "Baisa", "Baisa"], EGP: ["Egyptian Pound", "Egyptian Pounds", "Piastre", "Piastres"], NGN: ["Nigerian Naira", "Nigerian Naira", "Kobo", "Kobo"], KES: ["Kenyan Shilling", "Kenyan Shillings", "Cent", "Cents"],
};
/** Countries that count in lakh and crore. */
const LAKH = new Set(["INR", "PKR", "BDT", "NPR", "LKR"]);

/** Empty for a text that is not an amount. An unknown currency keeps its code: "Nine thousand XYZ and 50/100". */
export function amountInWords(amount: string | number, currency: string): string {
  let d: Decimal; try { d = new Decimal(amount); } catch { return ""; }
  const code = currency.toUpperCase(), places = currencyDecimals(code), unit = 10 ** places;
  const total = d.abs().toDecimalPlaces(places);
  if (!d.isFinite() || total.gte(1e15)) return "";
  const whole = total.trunc().toNumber(), part = total.minus(whole).mul(unit).toNumber();
  const scale = LAKH.has(code) ? INDIAN : WESTERN; const [one, many, minor, minors] = NAMES[code] ?? [code, code];
  const small = !part ? "" : minor ? ` and ${words(part, scale)} ${part === 1 ? minor : minors}` : ` and ${String(part).padStart(places, "0")}/${unit}`;
  const text = `${d.isNegative() && !total.isZero() ? "minus " : ""}${words(whole, scale)} ${whole === 1 ? one : many}${small}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
