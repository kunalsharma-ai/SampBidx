import { DEFAULT_PROJECT_CATEGORIES } from "./bidOps";

/** The closed lists behind every dropdown. Each organisation starts with these entries and keeps its own copy in Master Data. */
export interface MasterListDef { key: string; label: string; one: string; hint: string; defaults: string[] }
const l = (key: string, label: string, one: string, hint: string, defaults: string[]): MasterListDef => ({ key, label, one, hint, defaults });

export const MASTER_LISTS: MasterListDef[] = [
  l("industries", "Industries", "industry", "Industry on bids and clients", [
    "Agriculture", "Automotive", "Banking and Financial Services", "Beauty and Personal Care", "Chemicals", "Construction and Real Estate", "Consumer Electronics", "Education", "Energy and Utilities", "Entertainment and Media",
    "Fashion and Apparel", "FMCG", "Food and Beverages", "Gaming", "Government and Public Sector", "Healthcare", "Hospitality", "Insurance", "Logistics and Transportation", "Luxury Goods", "Manufacturing", "Non-profit",
    "Pharmaceuticals", "Professional Services", "Retail and E-commerce", "Sports and Fitness", "Technology and Software", "Telecommunications", "Tobacco and Nicotine", "Travel and Tourism",
  ]),
  l("languages", "Languages", "language", "Survey and interview languages", [
    "Arabic", "Bengali", "Bulgarian", "Chinese (Simplified)", "Chinese (Traditional)", "Croatian", "Czech", "Danish", "Dutch", "English", "Estonian", "Finnish", "French", "French (Canada)", "German", "Greek", "Gujarati", "Hebrew", "Hindi", "Hungarian",
    "Indonesian", "Italian", "Japanese", "Kannada", "Korean", "Latvian", "Lithuanian", "Malay", "Malayalam", "Marathi", "Norwegian", "Polish", "Portuguese", "Portuguese (Brazil)", "Punjabi", "Romanian", "Russian", "Serbian", "Sinhala", "Slovak",
    "Slovenian", "Spanish", "Spanish (Latin America)", "Swahili", "Swedish", "Tagalog", "Tamil", "Telugu", "Thai", "Turkish", "Ukrainian", "Urdu", "Vietnamese",
  ]),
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
];
export type MasterItem = { id: string; value: string; note?: string | null; active: boolean };
export const masterList = (key: string) => MASTER_LISTS.find((x) => x.key === key);
/** Same entry apart from capitals and spaces. */
export const masterKey = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
