import { z } from 'zod/v4';
import { LassoHttpError } from '../errors.js';
import type { LassoClient } from './client.js';
import { parseEmployeeInterval } from './segment.js';

/*
 * cvr_company_profile: one company in a fixed answer form (MCP outputSchema). The company's CVR record and its annual
 * reports are read and mapped into exactly the shape below, so a host and the AI read a company the same way every
 * time. Conventions (as in borgels/mcp-server-template, src/example/invoices.ts):
 *
 * - Amounts as decimal strings with a dot and exactly two decimals ("6539409.00"), next to an ISO 4217 currency code.
 *   Never a float.
 * - Dates as ISO 8601 dates ("2026-11-27"). Lasso X gives local times without an offset, so only the date is kept.
 * - A value Lasso X did not give is `null`, never left out.
 * - Ids as strings. Codes (status, company form, employee interval) as CVR gives them, never translated.
 * - `complete` is false when a part of the answer could not be read (the annual reports): the rest still stands.
 *
 * Nothing else of the record is passed on: no addresses or contact details of people, only the company's own.
 */

const DECIMAL = /^-?\d+\.\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

/** At most this many people in management and owners; `total` says how many there are. */
export const PROFILE_MAX_PEOPLE = 10;

const date = () => z.string().regex(ISO_DATE).nullable();
const amount = (what: string) =>
  z.string().regex(DECIMAL).nullable().describe(`${what}, as a decimal string with two decimals, in the report's currency.`);
const whole = () => z.number().int().nullable();

const reportShape = z.strictObject({
  year: whole().describe('The financial year the report is for (reportYear).'),
  periodFrom: date().describe('First day of the financial year, YYYY-MM-DD. A financial year can be longer than 12 months.'),
  periodTo: date().describe('Last day of the financial year, YYYY-MM-DD.'),
  publishedOn: date().describe('The day the report was published, YYYY-MM-DD.'),
  currency: z.string().regex(CURRENCY).nullable().describe('ISO 4217 currency of the amounts.'),
  revenue: amount('Revenue (omsætning); many small companies do not report it'),
  grossProfit: amount('Gross profit (bruttofortjeneste)'),
  operatingProfit: amount('Profit from ordinary operating activities (resultat af primær drift)'),
  profitBeforeTax: amount('Profit before tax (resultat før skat)'),
  profit: amount('Profit for the year (årets resultat)'),
  equity: amount('Equity (egenkapital)'),
  assets: amount('Total assets (balance)'),
  currentAssets: amount('Current assets (omsætningsaktiver)'),
  cashHoldings: amount('Cash and cash equivalents (likvider)'),
  shortTermLiabilities: amount('Short-term liabilities other than provisions (kortfristet gæld)'),
  averageEmployees: z.number().nonnegative().nullable().describe('Average number of employees in the year, as reported.'),
  flagged: z
    .boolean()
    .describe('True when Lasso X marks one of these figures as a possible or certain error in the XBRL data: check the report itself.'),
});

const personShape = z.strictObject({
  name: z.string().describe('Name as registered in CVR.'),
  lassoId: z.string().nullable().describe('Lasso ID of the person or company (CVR-3-… or CVR-1-…).'),
  role: z.string().nullable().describe('The role as CVR gives it, e.g. "Direktør" (management only).'),
});

const ownerShape = z.strictObject({
  name: z.string().describe('Name as registered in CVR.'),
  lassoId: z.string().nullable().describe('Lasso ID of the owner (CVR-3-… person or CVR-1-… company).'),
  isCompany: z.boolean().nullable().describe('True when the owner is a company, false for a person.'),
  shareFrom: z.number().min(0).max(1).nullable().describe('Lower end of the registered ownership interval, 0..1.'),
  shareTo: z.number().min(0).max(1).nullable().describe('Upper end of the registered ownership interval, 0..1.'),
});

/** The answer of cvr_company_profile. Strict: a field the mapping does not fill is a bug, not data. */
export const companyProfileOutputShape = {
  lassoId: z.string().regex(/^CVR-1-\d+$/).describe('Lasso ID of the company, CVR-1-{cvr}.'),
  cvr: z.string().regex(/^\d{8}$/).nullable().describe('CVR number, 8 digits.'),
  name: z.string().nullable().describe('Current name.'),
  status: z
    .string()
    .nullable()
    .describe(
      'Status code as CVR gives it, untranslated: e.g. NORMAL, Aktiv, UNDERKONKURS, UNDERFRIVILLIGLIKVIDATION, UNDERTVANGSOPLØSNING, OPLØSTEFTERKONKURS, OPLØST, Ophørt.',
    ),
  statusSince: date().describe('The day the status last changed, YYYY-MM-DD.'),
  phone: z.string().nullable().describe("The company's own phone number in CVR."),
  email: z.string().nullable().describe("The company's own mail address in CVR."),
  website: z.string().nullable().describe("The company's website in CVR."),
  advertisingProtected: z
    .boolean()
    .nullable()
    .describe('True when the company is protected against unsolicited marketing in CVR (reklamebeskyttet).'),
  form: z.strictObject({
    code: z.string().nullable().describe('CVR company form code, e.g. "80".'),
    shortName: z.string().nullable().describe('Short form, e.g. "ApS".'),
    name: z.string().nullable().describe('Long form, e.g. "Anpartsselskab".'),
  }),
  address: z.strictObject({
    street: z.string().nullable().describe('Street, number, floor and door, as one line.'),
    postalCode: z.string().nullable(),
    city: z.string().nullable().describe('Postal district.'),
    municipality: z.string().nullable(),
    countryCode: z.string().nullable(),
  }),
  industry: z.strictObject({
    code: z.string().nullable().describe('Main DB07 industry code, e.g. "620100".'),
    text: z.string().nullable().describe('The industry as CVR names it (Danish).'),
  }),
  founded: date().describe('Start of the company, YYYY-MM-DD.'),
  ended: date().describe('End of the company, YYYY-MM-DD; null while it exists.'),
  employees: z.strictObject({
    count: whole().describe('Number of employees in the latest CVR registration.'),
    fullTimeEquivalents: z.number().nonnegative().nullable().describe('Full-time equivalents in that registration.'),
    interval: z.string().nullable().describe('The interval code as CVR gives it, e.g. "ANTAL_10_19".'),
    intervalMin: whole(),
    intervalMax: whole(),
    registration: z.string().nullable().describe('How CVR registered the figure: "Monthly", "Quarterly" or "Yearly".'),
    year: whole(),
    month: whole().describe('Month 1-12 of a monthly registration.'),
    quarter: whole().describe('Quarter 1-4 of a quarterly registration.'),
  }),
  management: z.strictObject({
    total: z.number().int().nonnegative(),
    people: z.array(personShape).max(PROFILE_MAX_PEOPLE).describe('The CEO first, then the rest of the management.'),
  }),
  owners: z
    .strictObject({
      total: z.number().int().nonnegative(),
      hasOwnersUnderFivePercent: z.boolean().nullable(),
      people: z.array(ownerShape).max(PROFILE_MAX_PEOPLE).describe('Legal owners, the largest share first.'),
    })
    .nullable()
    .describe('Legal owners; null when the Lasso X subscription does not include ownership data.'),
  latestReport: reportShape.nullable().describe('The latest annual report (the company\'s own, not the group report).'),
  previousReport: reportShape.nullable().describe('The annual report before it, for comparison.'),
  reportCount: whole().describe('Number of annual reports read; null when they could not be read.'),
  complete: z
    .boolean()
    .describe('False when the annual reports could not be read, or Lasso X answered with something that is not a list of reports; the CVR part still stands.'),
};

export const companyProfileOutputSchema = z.strictObject(companyProfileOutputShape);
export type CompanyProfile = z.infer<typeof companyProfileOutputSchema>;
type Report = z.infer<typeof reportShape>;

export interface CompanyProfileInput {
  cvr?: string | number;
  lassoId?: string;
}

/** The company's Lasso ID from exactly one of cvr and lassoId. */
export function companyProfileLassoId(input: CompanyProfileInput): string {
  const hasCvr = input.cvr !== undefined && input.cvr !== null && String(input.cvr).trim() !== '';
  const hasId = typeof input.lassoId === 'string' && input.lassoId.trim() !== '';
  if (hasCvr === hasId) {
    throw new Error('Provide exactly one of cvr and lassoId.');
  }
  if (hasCvr) {
    const cvr = String(input.cvr).trim();
    if (!/^\d{8}$/.test(cvr)) throw new Error('CVR must be exactly 8 digits.');
    return `CVR-1-${cvr}`;
  }
  const lassoId = (input.lassoId as string).trim();
  if (!/^CVR-1-\d{8}$/.test(lassoId)) {
    throw new Error('Company profiles are for companies: use a Lasso ID like CVR-1-41526374.');
  }
  return lassoId;
}

export async function getCompanyProfile(client: LassoClient, input: CompanyProfileInput): Promise<CompanyProfile> {
  const lassoId = companyProfileLassoId(input);
  // Both at once; the record decides whether there is an answer, the reports only whether it is complete.
  const [entity, reports] = await Promise.all([
    client.get<unknown>(`/${lassoId}`),
    client.get<unknown>(`/${lassoId}/reports`).then(
      value => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
  ]);
  return companyProfile(lassoId, entity, reports);
}

type ReportsOutcome = { ok: true; value: unknown } | { ok: false; error: unknown };

/** The profile from the CVR record and the outcome of the reports request. Pure: tested with recorded examples. */
export function companyProfile(lassoId: string, entityValue: unknown, reports: ReportsOutcome): CompanyProfile {
  const entity = record(entityValue);
  const form = record(entity.form);
  const address = record(entity.address);
  const industry = record(entity.industry);
  const lifeTime = record(entity.lifeTime);
  const employees = record(entity.employees);
  const interval = text(employees.interval);
  const [intervalMin, intervalMax] = parseEmployeeInterval(interval) ?? [null, null];

  let list: Report[] | null;
  if (reports.ok) {
    list = yearlyReports(reports.value);
  } else if (reports.error instanceof LassoHttpError && reports.error.status === 404) {
    // No annual reports (for example a sole proprietorship): that is the answer, not a gap.
    list = [];
  } else {
    list = null;
  }

  const cvr = digits(entity.cvr) ?? lassoId.slice('CVR-1-'.length);
  return {
    lassoId,
    cvr: /^\d{8}$/.test(cvr) ? cvr : null,
    name: text(entity.name),
    status: text(entity.status),
    statusSince: isoDate(entity.lastStatusChange),
    phone: text(entity.phone),
    email: text(entity.email),
    website: text(entity.website),
    advertisingProtected: typeof entity.commerciallyProtected === 'boolean' ? entity.commerciallyProtected : null,
    form: { code: digits(form.code), shortName: text(form.shortDescription), name: text(form.longDescription) },
    address: {
      street: text(address.address1),
      postalCode: digits(address.postalCode),
      city: text(address.postalDistrict) ?? text(address.cityName),
      municipality: text(record(address.municipality).name),
      countryCode: text(address.countryCode),
    },
    industry: { code: digits(industry.code), text: text(industry.text) },
    founded: isoDate(lifeTime.from),
    ended: isoDate(lifeTime.to),
    employees: {
      count: count(employees.count),
      fullTimeEquivalents: nonNegative(employees.fullTimeEquivalentCount),
      interval,
      intervalMin,
      intervalMax,
      registration: text(employees.type),
      year: count(employees.year),
      month: inRange(employees.month, 1, 12),
      quarter: inRange(employees.quarter, 1, 4),
    },
    management: management(record(entity.management)),
    owners: owners(entity.ownership),
    latestReport: list?.[0] ?? null,
    previousReport: list?.[1] ?? null,
    reportCount: list === null ? null : list.length,
    complete: list !== null,
  };
}

function management(value: Record<string, unknown>): CompanyProfile['management'] {
  const seen = new Set<string>();
  const people: Array<CompanyProfile['management']['people'][number]> = [];
  for (const entry of [value.ceo, ...(Array.isArray(value.members) ? value.members : [])]) {
    const person = record(entry);
    const name = text(person.name);
    if (!name) continue;
    const lassoId = text(person.lassoId);
    const key = lassoId ?? `name:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({ name, lassoId, role: text(record(person.role).type) });
  }
  return { total: people.length, people: people.slice(0, PROFILE_MAX_PEOPLE) };
}

function owners(value: unknown): CompanyProfile['owners'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const ownership = value as Record<string, unknown>;
  const people = (Array.isArray(ownership.owners) ? ownership.owners : [])
    .map(entry => {
      const owner = record(entry);
      const name = text(owner.name);
      if (!name) return null;
      const share = record(owner.ownership);
      const type = text(owner.type);
      return {
        name,
        lassoId: text(owner.lassoId),
        isCompany: type === null ? null : type.toUpperCase() === 'VIRKSOMHED',
        shareFrom: ratio(share.from),
        shareTo: ratio(share.to),
      };
    })
    .filter((owner): owner is NonNullable<typeof owner> => owner !== null)
    .sort((a, b) => (b.shareTo ?? b.shareFrom ?? -1) - (a.shareTo ?? a.shareFrom ?? -1));
  return {
    total: people.length,
    hasOwnersUnderFivePercent: typeof ownership.hasOwnersUnderFivePercent === 'boolean' ? ownership.hasOwnersUnderFivePercent : null,
    people: people.slice(0, PROFILE_MAX_PEOPLE),
  };
}

/**
 * The company's own yearly reports, the latest first; group reports (groupReport) are left out. Null when the answer is
 * not a list of reports (each an object with a report year or a period end): then the reports count as not read.
 */
function yearlyReports(value: unknown): Report[] | null {
  if (!Array.isArray(value)) return null;
  const isReport = (entry: unknown): boolean =>
    !!entry &&
    typeof entry === 'object' &&
    !Array.isArray(entry) &&
    (count((entry as Record<string, unknown>).reportYear) !== null ||
      isoDate(record((entry as Record<string, unknown>).period).to) !== null);
  if (!value.every(isReport)) return null;
  return value
    .map(record)
    .filter(report => text(report.reportType) === null || text(report.reportType)?.toLowerCase() === 'yearly')
    .map(report => ({ report, end: isoDate(record(report.period).to) ?? '' }))
    .sort((a, b) => b.end.localeCompare(a.end) || (count(b.report.reportYear) ?? 0) - (count(a.report.reportYear) ?? 0))
    .map(({ report }) => yearlyReport(report));
}

const MONEY_FIGURES = {
  revenue: 'revenue',
  grossProfit: 'grossResult',
  operatingProfit: 'profitFromOrdinaryOperatingActivities',
  profitBeforeTax: 'resultBeforeTax',
  profit: 'result',
  equity: 'equity',
  assets: 'assets',
  currentAssets: 'currentAssets',
  cashHoldings: 'cashHoldings',
  shortTermLiabilities: 'shorttermLiabilities',
} as const;

function yearlyReport(report: Record<string, unknown>): Report {
  const period = record(report.period);
  const currencies = Array.isArray(report.currencies) ? report.currencies.map(currencyCode).filter(Boolean) : [];
  // The currency of the amounts: the report's one currency, or else the unit of its first amount.
  let currency: string | null = currencies.length === 1 ? (currencies[0] as string) : null;
  if (currency === null) {
    for (const field of Object.values(MONEY_FIGURES)) {
      currency = currencyCode(record(report[field]).unit);
      if (currency) break;
    }
  }
  let flagged = false;
  const figure = (field: string): string | null => {
    const value = report[field];
    if (!value || typeof value !== 'object') return null;
    const item = value as Record<string, unknown>;
    if (item.possibleError === true || item.error === true) flagged = true;
    // An amount in another unit than the report's currency is not passed on as if it were in it.
    if (currency === null || currencyCode(item.unit) !== currency) return null;
    return decimalString(item.value);
  };
  const money = Object.fromEntries(
    Object.entries(MONEY_FIGURES).map(([name, field]) => [name, figure(field)]),
  ) as Record<keyof typeof MONEY_FIGURES, string | null>;
  const employees = record(report.employees);
  if (employees.possibleError === true || employees.error === true) flagged = true;
  return {
    year: count(report.reportYear),
    periodFrom: isoDate(period.from),
    periodTo: isoDate(period.to),
    publishedOn: isoDate(report.publicationTime),
    currency,
    ...money,
    averageEmployees: nonNegative(employees.value),
    flagged,
  };
}

/**
 * An amount as a decimal string with two decimals. A number is read in its shortest decimal form and padded as text,
 * never through float arithmetic. Anything with more decimals than two, or written with an exponent, is null rather than
 * rounded.
 */
export function decimalString(value: unknown): string | null {
  if (typeof value === 'number') {
    // The number's own shortest decimal form, read as text: no multiplying or rounding through a float.
    if (!Number.isFinite(value) || Math.abs(value) >= 1e15) return null;
    value = String(value);
  }
  if (typeof value !== 'string') return null;
  const match = /^(-?\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return `${match[1]}.${(match[2] ?? '').padEnd(2, '0')}`;
}

/** The date part of an ISO 8601 date or timestamp; null for anything else. */
function isoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(value.trim());
  return match?.[1] ?? null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** A code or number written with digits only, as a string ("80", "620100", "1550"). */
function digits(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? value.trim() : null;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function inRange(value: unknown, min: number, max: number): number | null {
  const n = count(value);
  return n !== null && n >= min && n <= max ? n : null;
}

function nonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function ratio(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

function currencyCode(value: unknown): string | null {
  return typeof value === 'string' && CURRENCY.test(value.trim().toUpperCase()) ? value.trim().toUpperCase() : null;
}
