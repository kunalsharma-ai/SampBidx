import { DEFAULT_PROJECT_CATEGORIES } from "./bidOps";
import { COUNTRIES } from "./countries";
import { PRICING_UNITS } from "./catalogue";
import { CLAUSE_SECTIONS } from "./terms";
import { PRICING_METHODS, SAMPLE_TYPES } from "./termsSeeds";

/** The closed lists behind every dropdown. Each organisation starts with these entries and keeps its own copy in Master Data. */
export interface MasterListDef { key: string; label: string; one: string; hint: string; defaults: string[] }
/** Lists with thousands of entries. They are searched on the server instead of being sent to the browser. */
export const BIG_LISTS = ["designations", "states", "cities"];
/** States and cities are one shared directory for all organisations. An organisation only stores what it adds, renames or removes. */
export const PLACE_LISTS = ["states", "cities"];
const l = (key: string, label: string, one: string, hint: string, defaults: string[]): MasterListDef => ({ key, label, one, hint, defaults });

export const MASTER_LISTS: MasterListDef[] = [
  l("industries", "Industries", "industry", "Industry on bids and clients", [
    "Agriculture", "Automotive", "Banking and Financial Services", "Beauty and Personal Care", "Chemicals", "Construction and Real Estate", "Consumer Electronics", "Education", "Energy and Utilities", "Entertainment and Media",
    "Fashion and Apparel", "FMCG", "Food and Beverages", "Gaming", "Government and Public Sector", "Healthcare", "Hospitality", "Insurance", "Logistics and Transportation", "Luxury Goods", "Manufacturing", "Non-profit",
    "Pharmaceuticals", "Professional Services", "Retail and E-commerce", "Sports and Fitness", "Technology and Software", "Telecommunications", "Tobacco and Nicotine", "Travel and Tourism",
  ]),
  l("businessCategories", "Business categories", "business category", "Who a company sells to and what kind of business it is", []),
  l("companyTypes", "Company types", "company type", "Legal form of a client or vendor", []),
  l("companySizes", "Company sizes", "company size", "Number of employees", []),
  l("departments", "Departments", "department", "Where a contact person works", []),
  l("states", "States and provinces", "state or province", "States, provinces and regions, each with its country and time zone", []),
  l("cities", "Cities", "city", "Cities, each with its state, country and time zone", []),
  l("timeZones", "Time zones", "time zone", "Time zones with their distance from UTC in January", []),
  l("emailPatterns", "Email patterns", "email pattern", "How a company builds the e-mail addresses of its people", []),
  l("paymentTerms", "Payment terms", "payment term", "When invoices are paid", ["Advance", "Net 15", "Net 30", "Net 45", "Net 60", "Net 90", "Milestone based", "50% advance, 50% on delivery"]),
  l("currencies", "Currencies", "currency", "Currencies of bids, rate cards, clients and vendors, as three-letter codes", [...new Set(COUNTRIES.map((c) => c.currency))].sort()),
  l("engagementTypes", "Engagement types", "engagement type", "How a client wants to work with you", ["One-time project", "Recurring projects", "Annual contract", "Framework agreement", "Not sure yet"]),
  l("vendorTypes", "Vendor categories", "vendor category", "What a vendor does", ["Panel provider", "Fieldwork agency", "Recruitment", "Translation", "Data processing", "Technology", "Consultant", "Other"]),
  l("languages", "Languages", "language", "Survey and interview languages", [
    "Arabic", "Bengali", "Bulgarian", "Chinese (Simplified)", "Chinese (Traditional)", "Croatian", "Czech", "Danish", "Dutch", "English", "Estonian", "Finnish", "French", "French (Canada)", "German", "Greek", "Gujarati", "Hebrew", "Hindi", "Hungarian",
    "Indonesian", "Italian", "Japanese", "Kannada", "Korean", "Latvian", "Lithuanian", "Malay", "Malayalam", "Marathi", "Norwegian", "Polish", "Portuguese", "Portuguese (Brazil)", "Punjabi", "Romanian", "Russian", "Serbian", "Sinhala", "Slovak",
    "Slovenian", "Spanish", "Spanish (Latin America)", "Swahili", "Swedish", "Tagalog", "Tamil", "Telugu", "Thai", "Turkish", "Ukrainian", "Urdu", "Vietnamese",
  ]),
  l("pricingMethods", "Pricing methods", "pricing method", "How a project is priced", PRICING_METHODS),
  l("sampleTypes", "Sample types", "sample type", "Kind of sample a client asks for", SAMPLE_TYPES),
  l("clauseSections", "Clause categories", "clause category", "Headings of the terms and conditions", CLAUSE_SECTIONS),
  l("projectCategories", "Project categories", "project category", "Type of project, also used to match people and in filters", DEFAULT_PROJECT_CATEGORIES),
  l("methodologies", "Methodologies", "methodology", "How the data is collected", ["Online survey (CAWI)", "Telephone survey (CATI)", "Face-to-face survey (CAPI)", "Paper survey (PAPI)", "In-depth interview (IDI)", "Focus group (FGD)", "Online community", "Diary study", "Ethnography", "Mystery shopping", "Product test (IHUT)", "Central location test (CLT)", "Recruitment only", "Sample only", "Programming and hosting", "Data processing"]),
  l("audiences", "Target audiences", "target audience", "Who takes part", ["General population", "Nationally representative", "Main grocery shoppers", "Parents with children", "Students", "Employed adults", "Seniors 60+", "High income households", "B2B decision makers", "C-level executives", "IT decision makers", "HR decision makers", "Finance decision makers", "Small business owners", "Physicians", "Nurses", "Pharmacists", "Patients", "Caregivers", "Smokers", "Car owners", "Smartphone users"]),
  l("settings", "Settings", "setting", "Where groups, interviews and visits take place", ["Online", "Telephone", "Central facility", "At home", "At work", "In store"]),
  l("recruitment", "Recruitment", "recruitment source", "Who recruits the participants and how", ["Included, from our panel", "Included, by local recruiters", "From the client's list", "Done by the client"]),
  l("incentives", "Incentives", "incentive", "Who pays the participants' incentive", ["Included in the price", "Billed at cost", "Paid by the client", "No incentive"]),
  l("deliverables", "Deliverables", "deliverable", "What the client receives at the end", ["Audio recordings", "Video recordings", "Transcripts", "Simultaneous translation", "Translated transcripts", "Data file", "Data tables", "Field notes", "Photos", "Topline report", "Full report", "Presentation"]),
  l("ages", "Age groups", "age group", "Age range of the audience", ["13-17", "16-24", "18+", "18-24", "18-34", "18-44", "18-54", "18-64", "18-65", "21+", "25-34", "25-44", "25-54", "35-54", "45-64", "50+", "55+", "65+"]),
  l("genders", "Gender", "gender quota", "Gender quota", ["Any", "Female only", "Male only", "50% female, 50% male", "Nationally representative"]),
  l("durations", "Project durations", "project duration", "How long the whole project takes", ["1 week", "2 weeks", "3 weeks", "4 weeks", "6 weeks", "8 weeks", "3 months", "6 months", "12 months", "Ongoing tracker"]),
  l("timelines", "Fieldwork timelines", "fieldwork timeline", "Days in field", ["3 days", "5 days", "7 days", "10 days", "14 days", "21 days", "30 days", "45 days"]),
  l("designations", "Contact designations", "designation", "Job title of contact persons", ["Bid Manager", "Project Manager", "Research Manager", "Research Director", "Procurement Manager", "Sales Manager", "Account Manager", "Operations Manager", "Finance Manager", "Director", "CEO", "Founder"]),
  l("products", "Products and services", "product or service", "Lines you sell apart from completes", ["Survey programming", "Translation", "Data processing", "Coding", "Report writing", "Project management", "Moderation", "Transcription"]),
  l("units", "Units", "unit", "What a price is for: a month, an hour, a project", PRICING_UNITS),
  l("pricingModels", "Pricing models", "pricing model", "How a service is charged", ["Fixed price", "Per unit", "Hourly", "Monthly retainer", "Per project", "Milestone based", "Subscription", "Volume based"]),
  l("taxCategories", "Tax categories", "tax category", "Kinds of tax on a quotation", ["GST", "VAT", "Sales tax", "Withholding tax", "Zero-rated", "Exempt"]),
  l("regions", "Regions", "region", "Parts of the world, for plans and reports", ["North America", "Latin America", "Western Europe", "Eastern Europe", "Nordics", "Middle East", "Africa", "South Asia", "South-East Asia", "East Asia", "Oceania"]),
];
/** Lists that came after the first release of Master Data. Organisations that already had their lists get these with the predefined entries. */
export const NEWER_LISTS = ["businessCategories", "companyTypes", "companySizes", "departments", "timeZones", "emailPatterns", "paymentTerms", "engagementTypes", "vendorTypes"];
export type MasterItem = { id: string; value: string; note?: string | null; active: boolean };
export const masterList = (key: string) => MASTER_LISTS.find((x) => x.key === key);
/** Added with the second edition. Organisations that had their lists before get it once. */
export const SECOND_EDITION = ["currencies"];
/** Added with the third edition: lists of the catalogue and of the terms engine, together with the sectors of the company website that were not in the list of industries. */
export const THIRD_EDITION = ["units", "pricingModels", "taxCategories", "regions", "pricingMethods", "sampleTypes", "clauseSections"];
export const SECTORS = ["Agriculture", "Fishing", "Horticulture", "Tobacco", "Wood and Timber", "Mining", "Pulp and Paper", "Water", "Manufacturing", "Aerospace", "Automotive", "Chemical", "Pharmaceutical", "Construction", "Steel", "Shipbuilding", "Textile", "Industrial Robots and Automation", "Electronics", "Semiconductor", "Electric Power", "Energy", "Petroleum, Oil and Gas", "Defence", "Arms and Security Equipment", "Government", "Information Technology", "Software", "Telecommunications", "Internet Services", "Information Services", "Food and Beverage", "Meat and Poultry", "Retail", "Fashion", "Floral", "Hospitality", "Leisure", "Sport", "Real Estate", "Transport and Logistics", "Creative Services", "Advertising", "Culture and Heritage", "Education", "Entertainment", "Film", "Gaming and Betting", "Music", "Video Games", "Mass Media", "Broadcasting", "News Media", "Publishing", "Financial Services", "Insurance", "Healthcare", "Professional Services"];
/** An entry as the list writes it. Currency codes are capitals. */
export const masterTidy = (list: string, v: string) => (list === "currencies" ? v.trim().toUpperCase() : v.trim());
/** Why an entry does not fit its list, or null. */
export const masterProblem = (list: string, v: string) => (list === "currencies" && !/^[A-Z]{3}$/.test(v) ? "Write the currency as its three-letter code, such as USD" : null);
/** Same entry apart from capitals and spaces. */
export const masterKey = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
/** Same entry in another spelling: "Food & Beverage" and "Food and Beverages". */
export const masterLooseKey = (v: string) => v.toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}+#]/gu, "").replace(/s$/, "");
const first = (v: string) => Number(/\d[\d,]*/.exec(v)?.[0].replace(/,/g, "") ?? NaN);
/** The order people expect: company sizes by number, "3 days" before "10 days", "Other" at the end. */
export function sortMaster<T extends { value: string }>(list: string, rows: T[]): T[] {
  const last = (v: string) => /^others?\b/i.test(v);
  return [...rows].sort((a, b) => Number(last(a.value)) - Number(last(b.value)) || (list === "companySizes" && first(a.value) - first(b.value)) || a.value.localeCompare(b.value, "en", { numeric: true, sensitivity: "base" }));
}
