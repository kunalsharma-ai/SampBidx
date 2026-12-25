/** ISO 3166-1 alpha-2 country reference with regions, default currency and predefined groups (spec section 22). */
export interface Country { code: string; name: string; region: string; currency: string }

export const COUNTRIES: Country[] = [
  ["US","United States","North America","USD"],["CA","Canada","North America","CAD"],["MX","Mexico","LATAM","MXN"],
  ["BR","Brazil","LATAM","BRL"],["AR","Argentina","LATAM","ARS"],["CL","Chile","LATAM","CLP"],["CO","Colombia","LATAM","COP"],["PE","Peru","LATAM","PEN"],
  ["GB","United Kingdom","Europe","GBP"],["IE","Ireland","Europe","EUR"],["DE","Germany","Europe","EUR"],["FR","France","Europe","EUR"],["IT","Italy","Europe","EUR"],
  ["ES","Spain","Europe","EUR"],["PT","Portugal","Europe","EUR"],["NL","Netherlands","Europe","EUR"],["BE","Belgium","Europe","EUR"],["LU","Luxembourg","Europe","EUR"],
  ["AT","Austria","Europe","EUR"],["CH","Switzerland","Europe","CHF"],["SE","Sweden","Europe","SEK"],["NO","Norway","Europe","NOK"],["DK","Denmark","Europe","DKK"],
  ["FI","Finland","Europe","EUR"],["IS","Iceland","Europe","ISK"],["PL","Poland","Europe","PLN"],["CZ","Czechia","Europe","CZK"],["HU","Hungary","Europe","HUF"],
  ["RO","Romania","Europe","RON"],["GR","Greece","Europe","EUR"],["HR","Croatia","Europe","EUR"],["CY","Cyprus","Europe","EUR"],["BG","Bulgaria","Europe","EUR"],["SK","Slovakia","Europe","EUR"],["SI","Slovenia","Europe","EUR"],["EE","Estonia","Europe","EUR"],["LV","Latvia","Europe","EUR"],["LT","Lithuania","Europe","EUR"],["MT","Malta","Europe","EUR"],["RS","Serbia","Europe","RSD"],
  ["TR","Turkey","MENA","TRY"],["RU","Russia","Europe","RUB"],["UA","Ukraine","Europe","UAH"],
  ["AE","United Arab Emirates","MENA","AED"],["SA","Saudi Arabia","MENA","SAR"],["QA","Qatar","MENA","QAR"],["KW","Kuwait","MENA","KWD"],["BH","Bahrain","MENA","BHD"],["OM","Oman","MENA","OMR"],
  ["EG","Egypt","MENA","EGP"],["MA","Morocco","MENA","MAD"],["IL","Israel","MENA","ILS"],["JO","Jordan","MENA","JOD"],
  ["ZA","South Africa","Africa","ZAR"],["NG","Nigeria","Africa","NGN"],["KE","Kenya","Africa","KES"],["GH","Ghana","Africa","GHS"],
  ["IN","India","APAC","INR"],["CN","China","APAC","CNY"],["JP","Japan","APAC","JPY"],["KR","South Korea","APAC","KRW"],["AU","Australia","APAC","AUD"],["NZ","New Zealand","APAC","NZD"],
  ["SG","Singapore","APAC","SGD"],["MY","Malaysia","APAC","MYR"],["TH","Thailand","APAC","THB"],["ID","Indonesia","APAC","IDR"],["PH","Philippines","APAC","PHP"],["VN","Vietnam","APAC","VND"],
  ["HK","Hong Kong","APAC","HKD"],["TW","Taiwan","APAC","TWD"],["PK","Pakistan","APAC","PKR"],["BD","Bangladesh","APAC","BDT"],["LK","Sri Lanka","APAC","LKR"],
].map(([code, name, region, currency]) => ({ code, name, region, currency }));

export const COUNTRY_GROUPS: Record<string, string[]> = {
  "North America": ["US", "CA"],
  EU: ["AT","BE","CZ","DE","DK","ES","FI","FR","GR","HU","IE","IT","LU","NL","PL","PT","RO","SE"],
  EU5: ["GB", "DE", "FR", "IT", "ES"],
  DACH: ["DE", "AT", "CH"],
  Nordics: ["SE", "NO", "DK", "FI", "IS"],
  Benelux: ["BE", "NL", "LU"],
  APAC: COUNTRIES.filter((c) => c.region === "APAC").map((c) => c.code),
  ASEAN: ["SG", "MY", "TH", "ID", "PH", "VN"],
  LATAM: COUNTRIES.filter((c) => c.region === "LATAM").map((c) => c.code),
  GCC: ["AE", "SA", "QA", "KW", "BH", "OM"],
  MENA: COUNTRIES.filter((c) => c.region === "MENA").map((c) => c.code),
  BRICS: ["BR", "RU", "IN", "CN", "ZA"],
};

export const countryByCode = (code: string) => COUNTRIES.find((c) => c.code === code.toUpperCase());
