/** ISO 3166-1 alpha-2 country reference with regions, default currency and predefined groups (spec section 22). */
export interface Country { code: string; name: string; region: string; currency: string; /** Can be chosen, but is not part of the groups such as APAC */ more?: boolean }

const MAIN: Country[] = [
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
const MORE: Country[] = [
  ["AD","Andorra","Europe","EUR"],["AF","Afghanistan","APAC","AFN"],["AG","Antigua and Barbuda","LATAM","XCD"],["AI","Anguilla","LATAM","XCD"],["AL","Albania","Europe","ALL"],
  ["AM","Armenia","Europe","AMD"],["AO","Angola","Africa","AOA"],["AQ","Antarctica","Other","USD"],["AS","American Samoa","APAC","USD"],["AW","Aruba","LATAM","AWG"],
  ["AX","Åland Islands","Europe","EUR"],["AZ","Azerbaijan","Europe","AZN"],["BA","Bosnia and Herzegovina","Europe","BAM"],["BB","Barbados","LATAM","BBD"],["BF","Burkina Faso","Africa","XOF"],
  ["BI","Burundi","Africa","BIF"],["BJ","Benin","Africa","XOF"],["BL","Saint Barthélemy","LATAM","EUR"],["BM","Bermuda","North America","BMD"],["BN","Brunei","APAC","BND"],
  ["BO","Bolivia","LATAM","BOB"],["BQ","Caribbean Netherlands","LATAM","USD"],["BS","Bahamas","LATAM","BSD"],["BT","Bhutan","APAC","BTN"],["BW","Botswana","Africa","BWP"],
  ["BY","Belarus","Europe","BYN"],["BZ","Belize","LATAM","BZD"],["CC","Cocos Islands","APAC","AUD"],["CD","Democratic Republic of the Congo","Africa","CDF"],["CF","Central African Republic","Africa","XAF"],
  ["CG","Republic of the Congo","Africa","XAF"],["CI","Ivory Coast","Africa","XOF"],["CK","Cook Islands","APAC","NZD"],["CM","Cameroon","Africa","XAF"],["CR","Costa Rica","LATAM","CRC"],
  ["CU","Cuba","LATAM","CUP"],["CV","Cabo Verde","Africa","CVE"],["CW","Curaçao","LATAM","XCG"],["CX","Christmas Island","APAC","AUD"],["DJ","Djibouti","Africa","DJF"],
  ["DM","Dominica","LATAM","XCD"],["DO","Dominican Republic","LATAM","DOP"],["DZ","Algeria","MENA","DZD"],["EC","Ecuador","LATAM","USD"],["EH","Western Sahara","Africa","MAD"],
  ["ER","Eritrea","Africa","ERN"],["ET","Ethiopia","Africa","ETB"],["FJ","Fiji","APAC","FJD"],["FK","Falkland Islands","LATAM","FKP"],["FM","Micronesia","APAC","USD"],
  ["FO","Faroe Islands","Europe","DKK"],["GA","Gabon","Africa","XAF"],["GD","Grenada","LATAM","XCD"],["GE","Georgia","Europe","GEL"],["GF","French Guiana","LATAM","EUR"],
  ["GG","Guernsey","Europe","GBP"],["GI","Gibraltar","Europe","GIP"],["GL","Greenland","North America","DKK"],["GM","Gambia","Africa","GMD"],["GN","Guinea","Africa","GNF"],
  ["GP","Guadeloupe","LATAM","EUR"],["GQ","Equatorial Guinea","Africa","XAF"],["GS","South Georgia and the South Sandwich Islands","LATAM","FKP"],["GT","Guatemala","LATAM","GTQ"],["GU","Guam","APAC","USD"],
  ["GW","Guinea-Bissau","Africa","XOF"],["GY","Guyana","LATAM","GYD"],["HM","Heard Island and McDonald Islands","Other","AUD"],["HN","Honduras","LATAM","HNL"],["HT","Haiti","LATAM","HTG"],
  ["IM","Isle of Man","Europe","GBP"],["IO","British Indian Ocean Territory","Africa","USD"],["IQ","Iraq","MENA","IQD"],["IR","Iran","MENA","IRR"],["JE","Jersey","Europe","GBP"],
  ["JM","Jamaica","LATAM","JMD"],["KG","Kyrgyzstan","APAC","KGS"],["KH","Cambodia","APAC","KHR"],["KI","Kiribati","APAC","AUD"],["KM","Comoros","Africa","KMF"],
  ["KN","Saint Kitts and Nevis","LATAM","XCD"],["KP","North Korea","APAC","KPW"],["KY","Cayman Islands","LATAM","KYD"],["KZ","Kazakhstan","APAC","KZT"],["LA","Laos","APAC","LAK"],
  ["LB","Lebanon","MENA","LBP"],["LC","Saint Lucia","LATAM","XCD"],["LI","Liechtenstein","Europe","CHF"],["LR","Liberia","Africa","LRD"],["LS","Lesotho","Africa","LSL"],
  ["LY","Libya","MENA","LYD"],["MC","Monaco","Europe","EUR"],["MD","Moldova","Europe","MDL"],["ME","Montenegro","Europe","EUR"],["MF","Saint Martin","LATAM","EUR"],
  ["MG","Madagascar","Africa","MGA"],["MH","Marshall Islands","APAC","USD"],["MK","North Macedonia","Europe","MKD"],["ML","Mali","Africa","XOF"],["MM","Myanmar","APAC","MMK"],
  ["MN","Mongolia","APAC","MNT"],["MO","Macao","APAC","MOP"],["MP","Northern Mariana Islands","APAC","USD"],["MQ","Martinique","LATAM","EUR"],["MR","Mauritania","Africa","MRU"],
  ["MS","Montserrat","LATAM","XCD"],["MU","Mauritius","Africa","MUR"],["MV","Maldives","APAC","MVR"],["MW","Malawi","Africa","MWK"],["MZ","Mozambique","Africa","MZN"],
  ["NA","Namibia","Africa","NAD"],["NC","New Caledonia","APAC","XPF"],["NE","Niger","Africa","XOF"],["NF","Norfolk Island","APAC","AUD"],["NI","Nicaragua","LATAM","NIO"],
  ["NP","Nepal","APAC","NPR"],["NR","Naoero","APAC","AUD"],["NU","Niue","APAC","NZD"],["PA","Panama","LATAM","PAB"],["PF","French Polynesia","APAC","XPF"],
  ["PG","Papua New Guinea","APAC","PGK"],["PM","Saint Pierre and Miquelon","North America","EUR"],["PN","Pitcairn","APAC","NZD"],["PR","Puerto Rico","LATAM","USD"],["PS","Palestine","MENA","ILS"],
  ["PW","Palau","APAC","USD"],["PY","Paraguay","LATAM","PYG"],["RE","Réunion","Africa","EUR"],["RW","Rwanda","Africa","RWF"],["SB","Solomon Islands","APAC","SBD"],
  ["SC","Seychelles","Africa","SCR"],["SD","Sudan","MENA","SDG"],["SH","Saint Helena, Ascension and Tristan da Cunha","Africa","SHP"],["SJ","Svalbard and Jan Mayen","Europe","NOK"],["SL","Sierra Leone","Africa","SLE"],
  ["SM","San Marino","Europe","EUR"],["SN","Senegal","Africa","XOF"],["SO","Somalia","Africa","SOS"],["SR","Suriname","LATAM","SRD"],["SS","South Sudan","Africa","SSP"],
  ["ST","Sao Tome and Principe","Africa","STN"],["SV","El Salvador","LATAM","USD"],["SX","Sint Maarten","LATAM","XCG"],["SY","Syria","MENA","SYP"],["SZ","Eswatini","Africa","SZL"],
  ["TC","Turks and Caicos Islands","LATAM","USD"],["TD","Chad","Africa","XAF"],["TF","French Southern Territories","Africa","EUR"],["TG","Togo","Africa","XOF"],["TJ","Tajikistan","APAC","TJS"],
  ["TK","Tokelau","APAC","NZD"],["TL","Timor-Leste","APAC","USD"],["TM","Turkmenistan","APAC","TMT"],["TN","Tunisia","MENA","TND"],["TO","Tonga","APAC","TOP"],
  ["TT","Trinidad and Tobago","LATAM","TTD"],["TV","Tuvalu","APAC","AUD"],["TZ","Tanzania","Africa","TZS"],["UG","Uganda","Africa","UGX"],["UM","United States Minor Outlying Islands","North America","USD"],
  ["UY","Uruguay","LATAM","UYU"],["UZ","Uzbekistan","APAC","UZS"],["VA","Holy See","Europe","EUR"],["VC","Saint Vincent and the Grenadines","LATAM","XCD"],["VE","Venezuela","LATAM","VES"],
  ["VG","Virgin Islands (UK)","LATAM","USD"],["VI","Virgin Islands (US)","LATAM","USD"],["VU","Vanuatu","APAC","VUV"],["WF","Wallis and Futuna","APAC","XPF"],["WS","Samoa","APAC","WST"],
  ["YE","Yemen","MENA","YER"],["YT","Mayotte","Africa","EUR"],["ZM","Zambia","Africa","ZMW"],["ZW","Zimbabwe","Africa","ZWG"],
].map(([code, name, region, currency]) => ({ code, name, region, currency, more: true }));
export const COUNTRIES: Country[] = [...MAIN, ...MORE];
/** Names that usually mean something else in a text (a US state, New Jersey, a person) or are part of a longer country name. */
export const UNCLEAR_COUNTRIES = ["GE", "JE", "TD", "GN", "CG", "WS"];

export const COUNTRY_GROUPS: Record<string, string[]> = {
  "North America": ["US", "CA"],
  EU: ["AT","BE","CZ","DE","DK","ES","FI","FR","GR","HU","IE","IT","LU","NL","PL","PT","RO","SE"],
  EU5: ["GB", "DE", "FR", "IT", "ES"],
  DACH: ["DE", "AT", "CH"],
  Nordics: ["SE", "NO", "DK", "FI", "IS"],
  Benelux: ["BE", "NL", "LU"],
  APAC: MAIN.filter((c) => c.region === "APAC").map((c) => c.code),
  ASEAN: ["SG", "MY", "TH", "ID", "PH", "VN"],
  LATAM: MAIN.filter((c) => c.region === "LATAM").map((c) => c.code),
  GCC: ["AE", "SA", "QA", "KW", "BH", "OM"],
  MENA: MAIN.filter((c) => c.region === "MENA").map((c) => c.code),
  BRICS: ["BR", "RU", "IN", "CN", "ZA"],
};

export const countryByCode = (code: string) => COUNTRIES.find((c) => c.code === code.toUpperCase());
