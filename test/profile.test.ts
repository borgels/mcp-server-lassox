import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';
import { createLassoxGateway, lassoxToolCatalog } from '../src/gateway.js';
import { LassoHttpError } from '../src/errors.js';
import { LassoClient } from '../src/lasso/client.js';
import {
  companyProfile,
  companyProfileLassoId,
  companyProfileOutputSchema,
  decimalString,
  PROFILE_MAX_PEOPLE,
} from '../src/lasso/profile.js';
import { OUTPUT_NOT_IN_FORM_NOTE, registerCvrTools, structuredToolResult } from '../src/tools/cvr.js';

// Made-up data in the shape of Lasso X' documented examples: no real company, person or address.
const COMPANY = 'CVR-1-41526374';
const KEY = 'tenant-a-key-0123456789abcdef';
const BASE = 'https://lassox.example.test';

const person = (id: string, name: string, type: string) => ({
  address: { address1: 'Opdigtet Vej 1', postalCode: 9999, postalDistrict: 'Ingenby' },
  name,
  type: 'PERSON',
  lassoId: id,
  role: { mainType: 'LEDELSESORGAN', type, originalType: 'DIREKTION', attributes: [] },
  from: '2019-01-01T00:00:00',
});

const ENTITY = {
  lassoId: COMPANY,
  cvr: 41526374,
  name: 'Testfirma ApS',
  status: 'NORMAL',
  lastStatusChange: '2019-03-01T00:00:00',
  lifeTime: { from: '2019-03-01T00:00:00', to: null },
  phone: '10203040',
  email: 'kontakt@testfirma.example',
  website: 'www.testfirma.example',
  commerciallyProtected: true,
  address: {
    address1: 'Opdigtet Vej 12, 2. tv.',
    address2: '9999 Ingenby',
    streetName: 'Opdigtet Vej',
    postalCode: 9999,
    postalDistrict: 'Ingenby',
    cityName: null,
    municipality: { name: 'INGENBY', code: 999 },
    countryCode: 'DK',
  },
  form: { code: 80, shortDescription: 'ApS', longDescription: 'Anpartsselskab' },
  industry: { text: 'Computerprogrammering', code: '620100' },
  employees: { count: 14, fullTimeEquivalentCount: 12.5, interval: 'ANTAL_10_19', type: 'Monthly', month: 10, year: 2026 },
  management: {
    ceo: person('CVR-3-4000000001', 'Anne Opdigtet', 'Administrerende Direktør'),
    members: [
      person('CVR-3-4000000001', 'Anne Opdigtet', 'Direktør'),
      person('CVR-3-4000000002', 'Bo Eksempel', 'Direktør'),
    ],
  },
  ownership: {
    hasOwnersUnderFivePercent: false,
    owners: [
      { ownership: { from: 0.1, to: 0.1499 }, name: 'Bo Eksempel', type: 'PERSON', lassoId: 'CVR-3-4000000002' },
      { ownership: { from: 0.5, to: 0.6666 }, name: 'Holdingselskabet ApS', type: 'VIRKSOMHED', lassoId: 'CVR-1-47362514' },
    ],
  },
};

const figure = (value: number, extra: Record<string, unknown> = {}) => ({
  unit: 'DKK',
  value,
  sources: ['X'],
  possibleError: false,
  error: false,
  ...extra,
});

const report = (year: number, values: { gross: number; result: number; equity: number }, extra: Record<string, unknown> = {}) => ({
  cvr: 41526374,
  reportType: 'Yearly',
  period: { from: `${year}-01-01T00:00:00`, to: `${year}-12-31T00:00:00`, instant: null },
  publicationTime: `${year + 1}-05-31T09:02:47`,
  reportYear: year,
  currencies: ['DKK'],
  revenue: null,
  grossResult: figure(values.gross),
  profitFromOrdinaryOperatingActivities: figure(values.result + 1000),
  resultBeforeTax: figure(values.result + 500),
  result: figure(values.result),
  equity: figure(values.equity),
  assets: figure(12964887),
  currentAssets: figure(5234250),
  cashHoldings: figure(2310832),
  shorttermLiabilities: figure(7453294),
  employees: { unit: 'pure', value: 12, sources: ['AverageNumberOfEmployees'], possibleError: false, error: false },
  ...extra,
});

const REPORTS = [
  report(2024, { gross: 6100000, result: 180000, equity: 400000 }),
  report(2025, { gross: 6539409, result: 255267, equity: 588478 }, { grossResult: figure(6539409, { possibleError: true }) }),
  { ...report(2025, { gross: 1, result: 1, equity: 1 }), reportType: 'Interim' },
];

const EXPECTED = {
  lassoId: COMPANY,
  cvr: '41526374',
  name: 'Testfirma ApS',
  status: 'NORMAL',
  statusSince: '2019-03-01',
  phone: '10203040',
  email: 'kontakt@testfirma.example',
  website: 'www.testfirma.example',
  advertisingProtected: true,
  form: { code: '80', shortName: 'ApS', name: 'Anpartsselskab' },
  address: { street: 'Opdigtet Vej 12, 2. tv.', postalCode: '9999', city: 'Ingenby', municipality: 'INGENBY', countryCode: 'DK' },
  industry: { code: '620100', text: 'Computerprogrammering' },
  founded: '2019-03-01',
  ended: null,
  employees: {
    count: 14,
    fullTimeEquivalents: 12.5,
    interval: 'ANTAL_10_19',
    intervalMin: 10,
    intervalMax: 19,
    registration: 'Monthly',
    year: 2026,
    month: 10,
    quarter: null,
  },
  management: {
    total: 2,
    people: [
      { name: 'Anne Opdigtet', lassoId: 'CVR-3-4000000001', role: 'Administrerende Direktør' },
      { name: 'Bo Eksempel', lassoId: 'CVR-3-4000000002', role: 'Direktør' },
    ],
  },
  owners: {
    total: 2,
    hasOwnersUnderFivePercent: false,
    people: [
      { name: 'Holdingselskabet ApS', lassoId: 'CVR-1-47362514', isCompany: true, shareFrom: 0.5, shareTo: 0.6666 },
      { name: 'Bo Eksempel', lassoId: 'CVR-3-4000000002', isCompany: false, shareFrom: 0.1, shareTo: 0.1499 },
    ],
  },
  latestReport: {
    year: 2025,
    periodFrom: '2025-01-01',
    periodTo: '2025-12-31',
    publishedOn: '2026-05-31',
    currency: 'DKK',
    revenue: null,
    grossProfit: '6539409.00',
    operatingProfit: '256267.00',
    profitBeforeTax: '255767.00',
    profit: '255267.00',
    equity: '588478.00',
    assets: '12964887.00',
    currentAssets: '5234250.00',
    cashHoldings: '2310832.00',
    shortTermLiabilities: '7453294.00',
    averageEmployees: 12,
    flagged: true,
  },
  previousReport: {
    year: 2024,
    periodFrom: '2024-01-01',
    periodTo: '2024-12-31',
    publishedOn: '2025-05-31',
    currency: 'DKK',
    revenue: null,
    grossProfit: '6100000.00',
    operatingProfit: '181000.00',
    profitBeforeTax: '180500.00',
    profit: '180000.00',
    equity: '400000.00',
    assets: '12964887.00',
    currentAssets: '5234250.00',
    cashHoldings: '2310832.00',
    shortTermLiabilities: '7453294.00',
    averageEmployees: 12,
    flagged: false,
  },
  reportCount: 2,
  complete: true,
};

function fakeApi(reports: () => Response) {
  return vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input));
    if (url.pathname === `/${COMPANY}`) return Response.json(ENTITY);
    if (url.pathname === `/${COMPANY}/reports`) return reports();
    return new Response('not found', { status: 404 });
  });
}

describe('cvr_company_profile mapping', () => {
  it('maps the CVR record and the yearly reports into the fixed form, the latest report first', () => {
    const profile = companyProfile(COMPANY, ENTITY, { ok: true, value: REPORTS });
    expect(profile).toEqual(EXPECTED);
    expect(companyProfileOutputSchema.safeParse(profile).success).toBe(true);
    // Nothing of the record beyond the form: no addresses of people.
    expect(JSON.stringify(profile)).not.toContain('"Opdigtet Vej 1"');
  });

  it('treats a missing reports resource (404) as no reports, and any other failure as incomplete', () => {
    const none = companyProfile(COMPANY, ENTITY, {
      ok: false,
      error: new LassoHttpError({ status: 404, method: 'GET', url: `${BASE}/${COMPANY}/reports` }),
    });
    expect(none).toMatchObject({ latestReport: null, previousReport: null, reportCount: 0, complete: true });

    const failed = companyProfile(COMPANY, ENTITY, {
      ok: false,
      error: new LassoHttpError({ status: 503, method: 'GET', url: `${BASE}/${COMPANY}/reports` }),
    });
    expect(failed).toMatchObject({ latestReport: null, previousReport: null, reportCount: null, complete: false });
    expect(companyProfileOutputSchema.safeParse(failed).success).toBe(true);
  });

  it('counts an answer that is not a list of reports as not read', () => {
    for (const value of [{}, { error: 'unavailable' }, [null], [{}], 'x', null]) {
      const profile = companyProfile(COMPANY, ENTITY, { ok: true, value });
      expect(profile, JSON.stringify(value)).toMatchObject({ latestReport: null, previousReport: null, reportCount: null, complete: false });
    }
    expect(companyProfile(COMPANY, ENTITY, { ok: true, value: [] })).toMatchObject({ reportCount: 0, complete: true });
  });

  it('gives null for what Lasso X did not give, and owners null without ownership data', () => {
    const profile = companyProfile(COMPANY, { lassoId: COMPANY }, { ok: true, value: [] });
    expect(profile).toMatchObject({
      cvr: '41526374',
      name: null,
      status: null,
      owners: null,
      management: { total: 0, people: [] },
      employees: { count: null, interval: null, intervalMin: null, intervalMax: null },
      reportCount: 0,
      complete: true,
    });
    expect(companyProfileOutputSchema.safeParse(profile).success).toBe(true);
  });

  it('keeps at most ten people and says how many there are', () => {
    const members = Array.from({ length: 14 }, (_, i) => person(`CVR-3-40000001${String(i).padStart(2, '0')}`, `Person ${i}`, 'Direktør'));
    const profile = companyProfile(COMPANY, { ...ENTITY, management: { members } }, { ok: true, value: [] });
    expect(profile.management.total).toBe(14);
    expect(profile.management.people).toHaveLength(PROFILE_MAX_PEOPLE);
  });

  it('passes no amount in another unit than the report currency, and never rounds', () => {
    const odd = report(2025, { gross: 1, result: 2, equity: 3 }, { equity: figure(3, { unit: 'EUR' }), assets: figure(1.005) });
    const profile = companyProfile(COMPANY, ENTITY, { ok: true, value: [odd] });
    expect(profile.latestReport).toMatchObject({ currency: 'DKK', equity: null, assets: null, grossProfit: '1.00' });
    expect(decimalString(1.005)).toBe(null);
    expect(decimalString(1.000000001)).toBe(null);
    expect(decimalString(1e-7)).toBe(null);
    expect(decimalString(1000000000.01)).toBe('1000000000.01');
    expect(decimalString(-0.5)).toBe('-0.50');
    expect(decimalString(1e15)).toBe(null);
    expect(decimalString(12.5)).toBe('12.50');
    expect(decimalString('-7')).toBe('-7.00');
  });

  it('takes exactly one of cvr and lassoId, for a company only', () => {
    expect(companyProfileLassoId({ cvr: 41526374 })).toBe(COMPANY);
    expect(companyProfileLassoId({ lassoId: COMPANY })).toBe(COMPANY);
    expect(() => companyProfileLassoId({})).toThrow(/exactly one/);
    expect(() => companyProfileLassoId({ cvr: '41526374', lassoId: COMPANY })).toThrow(/exactly one/);
    expect(() => companyProfileLassoId({ lassoId: 'CVR-3-4000000001' })).toThrow(/companies/);
  });
});

describe('cvr_company_profile through the gateway', () => {
  it('lists the output form in the catalog, for this tool only, as an object schema', () => {
    const withForm = lassoxToolCatalog.filter(entry => entry.outputSchema !== undefined).map(entry => entry.name);
    expect(withForm).toEqual(['cvr_company_profile']);
    const schema = lassoxToolCatalog.find(entry => entry.name === 'cvr_company_profile')!.outputSchema!;
    expect(schema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(schema.required).toEqual(Object.keys(EXPECTED));
    expect(JSON.stringify(schema)).not.toContain('"format"');
  });

  it('returns the profile as structuredContent, and the same data as JSON in the text', async () => {
    const fetchImpl = fakeApi(() => Response.json(REPORTS));
    const gateway = createLassoxGateway({ apiKey: KEY, baseUrl: BASE, fetchImpl });
    const result = await gateway.callTool('cvr_company_profile', { cvr: '41526374' });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(EXPECTED);
    const [summary, json] = result.content[0]!.text.split('\n\n');
    expect(summary).toBe('Company profile.');
    expect(JSON.parse(json!)).toEqual(EXPECTED);
    expect(fetchImpl.mock.calls.map(([input]) => new URL(String(input)).pathname).sort()).toEqual([
      `/${COMPANY}`,
      `/${COMPANY}/reports`,
    ]);
  });

  it('says complete=false when the reports cannot be read, and still answers', async () => {
    const gateway = createLassoxGateway({
      apiKey: KEY,
      baseUrl: BASE,
      fetchImpl: fakeApi(() => new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } })),
    });
    const result = await gateway.callTool('cvr_company_profile', { lassoId: COMPANY });
    expect(result.structuredContent).toMatchObject({ name: 'Testfirma ApS', reportCount: null, complete: false });
  });

  it('is an error when the CVR record cannot be read', async () => {
    const gateway = createLassoxGateway({
      apiKey: KEY,
      baseUrl: BASE,
      fetchImpl: vi.fn<typeof fetch>(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })),
    });
    const result = await gateway.callTool('cvr_company_profile', { lassoId: COMPANY });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.failure).toMatchObject({ httpStatus: 404 });
  });

  it('passes an answer that does not fit the form on as text only, behind the note, never as structuredContent', async () => {
    // A key that is also a number in the record: redaction replaces the employee count by a marker text, so the
    // redacted answer no longer fits the form (the count must be a whole number).
    const numericKey = '7351946208135792';
    const entity = { ...ENTITY, employees: { ...ENTITY.employees, count: Number(numericKey) } };
    const fetchImpl = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input));
      return url.pathname.endsWith('/reports') ? Response.json(REPORTS) : Response.json(entity);
    });
    const gateway = createLassoxGateway({ apiKey: numericKey, baseUrl: BASE, fetchImpl });
    const result = await gateway.callTool('cvr_company_profile', { lassoId: COMPANY });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(2);
    expect(result.content[0]!.text).toBe(OUTPUT_NOT_IN_FORM_NOTE);
    const data = JSON.parse(result.content[1]!.text) as typeof EXPECTED;
    expect(data.name).toBe('Testfirma ApS');
    expect(typeof data.employees.count).toBe('string');
    expect(result.content[1]!.text).not.toContain(numericKey);
  });
});

describe('cvr_company_profile on the MCP server', () => {
  async function connect(fetchImpl: typeof fetch) {
    const server = new McpServer({ name: 'test', version: '0.0.0' });
    registerCvrTools(server, new LassoClient({ apiKey: KEY, baseUrl: BASE, fetchImpl, credentialEnv: {} }));
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    return client;
  }

  it('declares the output form and answers with structuredContent the SDK client accepts', async () => {
    const client = await connect(fakeApi(() => Response.json(REPORTS)));
    const { tools } = await client.listTools();
    const tool = tools.find(entry => entry.name === 'cvr_company_profile');
    expect(tool?.outputSchema).toMatchObject({ type: 'object' });
    const result = await client.callTool({ name: 'cvr_company_profile', arguments: { cvr: '41526374' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(EXPECTED);
    expect(JSON.parse((result.content as Array<{ text: string }>)[0]!.text)).toEqual(EXPECTED);
    await client.close();
  });

  it('gives an answer that does not fit as text behind the note, marked as an error for the protocol only', () => {
    const result = structuredToolResult(companyProfileOutputSchema, { ...EXPECTED, complete: 'yes' });
    expect(result).toEqual({
      isError: true,
      content: [
        { type: 'text', text: OUTPUT_NOT_IN_FORM_NOTE },
        { type: 'text', text: JSON.stringify({ ...EXPECTED, complete: 'yes' }) },
      ],
    });
    expect(structuredToolResult(companyProfileOutputSchema, EXPECTED)).toMatchObject({ structuredContent: EXPECTED });
  });
});
