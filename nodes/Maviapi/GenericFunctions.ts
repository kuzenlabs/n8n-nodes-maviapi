import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const BASE_URL = 'https://api.maviapi.com';
export const SITE_URL = 'https://maviapi.com';
export const CREDENTIAL_NAME = 'maviapiApi';

// Some site APIs read the site live, so give them more time than the default.
const TIMEOUT_MS = 120000;

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

export interface MaviapiResponse {
	body: unknown;
	headers: IDataObject;
	statusCode: number;
}

/** True when the node has a maviapi credential selected. */
export async function hasCredentials(ctx: Context): Promise<boolean> {
	try {
		const credentials = await ctx.getCredentials(CREDENTIAL_NAME);
		return Boolean(credentials?.apiKey);
	} catch {
		return false;
	}
}

function errorMessage(statusCode: number, body: unknown): string {
	const data = (body && typeof body === 'object' ? body : {}) as IDataObject;
	const text =
		typeof data.message === 'string'
			? data.message
			: typeof data.error === 'string'
				? data.error
				: typeof body === 'string' && body.length > 0
					? body.slice(0, 300)
					: `HTTP ${statusCode}`;
	const detail = text.trim().replace(/\.+$/, '');

	switch (statusCode) {
		case 401:
			return `maviapi did not accept the API key: ${detail}. Check the key on https://maviapi.com/dashboard/keys`;
		case 402: {
			const cost = data.cost !== undefined ? ` This call costs ${String(data.cost)} credits.` : '';
			return `Not enough credits: ${detail}.${cost} Failed requests are free, so nothing was charged.`;
		}
		case 429:
			return `Rate limit reached: ${detail}`;
		default:
			return `maviapi answered ${statusCode}: ${detail}`;
	}
}

/**
 * GET a maviapi route. Sends the API key when one is set (or when `requireKey`
 * is true, in which case a missing key is an error). Non 2xx answers become a
 * NodeApiError that carries maviapi's JSON error body.
 */
export async function maviapiRequest(
	ctx: Context,
	path: string,
	qs: IDataObject = {},
	{
		requireKey = false,
		itemIndex,
		method = 'GET',
		body,
		timeout = TIMEOUT_MS,
	}: {
		requireKey?: boolean;
		itemIndex?: number;
		method?: 'GET' | 'POST';
		body?: IDataObject;
		timeout?: number;
	} = {},
): Promise<MaviapiResponse> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		qs,
		...(body !== undefined ? { body } : {}),
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout,
		headers: { Accept: 'application/json' },
	};

	const withKey = await hasCredentials(ctx);
	if (requireKey && !withKey) {
		throw new NodeOperationError(
			ctx.getNode(),
			'This needs a maviapi API key. Add a maviapi credential to this node.',
			{
				itemIndex,
				description:
					'Create a key at https://maviapi.com/dashboard/keys. The Free plan gives 1,000 credits a month and needs no card.',
			},
		);
	}

	const response = (
		withKey
			? await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_NAME, options)
			: await ctx.helpers.httpRequest(options)
	) as { body: unknown; headers: IDataObject; statusCode: number };

	if (response.statusCode >= 400) {
		const errorBody: JsonObject =
			response.body && typeof response.body === 'object'
				? (response.body as JsonObject)
				: { error: String(response.body ?? '') };
		throw new NodeApiError(ctx.getNode(), errorBody, {
			httpCode: String(response.statusCode),
			message: errorMessage(response.statusCode, response.body),
			description: JSON.stringify(response.body),
			itemIndex,
		});
	}

	return { body: response.body, headers: response.headers ?? {}, statusCode: response.statusCode };
}

/** The credits a call cost, from the x-maviapi-credits header. */
export function creditsFromHeaders(headers: IDataObject): number | undefined {
	const raw = headers['x-maviapi-credits'];
	if (raw === undefined || raw === null || raw === '') return undefined;
	const value = Number(Array.isArray(raw) ? raw[0] : raw);
	return Number.isFinite(value) ? value : undefined;
}

// OpenAPI

interface OpenApiSchema {
	type?: string;
	enum?: unknown[];
	default?: unknown;
	anyOf?: OpenApiSchema[];
}

interface OpenApiParameter {
	$ref?: string;
	name?: string;
	in?: string;
	required?: boolean;
	description?: string;
	schema?: OpenApiSchema;
}

interface OpenApiOperation {
	summary?: string;
	description?: string;
	operationId?: string;
	parameters?: OpenApiParameter[];
	'x-credits'?: number;
}

export interface OpenApiDocument {
	paths?: Record<string, Record<string, OpenApiOperation>>;
	components?: { parameters?: Record<string, OpenApiParameter> };
}

export interface EndpointParameter {
	name: string;
	in: string;
	required: boolean;
	type?: string;
	enum?: unknown[];
	default?: unknown;
	description?: string;
}

export interface EndpointInfo {
	method: string;
	path: string;
	summary: string;
	description?: string;
	credits?: number;
	parameters: EndpointParameter[];
}

function schemaType(schema?: OpenApiSchema): string | undefined {
	if (!schema) return undefined;
	if (schema.type) return schema.type;
	const types = (schema.anyOf ?? []).map((s) => s.type).filter((t) => t && t !== 'null');
	return types[0];
}

/** The GET operations of an API's openapi.json, with their parameters resolved. */
export function listEndpoints(doc: OpenApiDocument): EndpointInfo[] {
	const shared = doc.components?.parameters ?? {};
	const endpoints: EndpointInfo[] = [];
	for (const [path, methods] of Object.entries(doc.paths ?? {})) {
		const operation = methods?.get;
		if (!operation) continue;
		const parameters: EndpointParameter[] = [];
		for (const raw of operation.parameters ?? []) {
			const param = raw.$ref ? shared[raw.$ref.split('/').pop() ?? ''] : raw;
			if (!param?.name) continue;
			parameters.push({
				name: param.name,
				in: param.in ?? 'query',
				required: Boolean(param.required),
				type: schemaType(param.schema),
				enum: param.schema?.enum,
				default: param.schema?.default,
				description: param.description,
			});
		}
		endpoints.push({
			method: 'GET',
			path,
			summary: operation.summary ?? operation.operationId ?? path,
			description: operation.description,
			credits: operation['x-credits'],
			parameters,
		});
	}
	return endpoints;
}

export async function getEndpoints(
	ctx: Context,
	slug: string,
	itemIndex?: number,
): Promise<EndpointInfo[]> {
	const { body } = await maviapiRequest(
		ctx,
		`/v1/apis/${encodeURIComponent(slug)}/openapi.json`,
		{},
		{ itemIndex },
	);
	return listEndpoints((body ?? {}) as OpenApiDocument);
}

// Calls

/** Turns a parameter value into the string maviapi expects in a URL. */
export function toParamString(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value === 'string') return value === '' ? undefined : value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (Array.isArray(value)) return value.map((v) => String(v)).join(',');
	return JSON.stringify(value);
}

/**
 * Fills `{name}` placeholders in an endpoint path from `params` and returns the
 * filled path plus the remaining params as the query string.
 */
export function buildCall(
	endpoint: string,
	params: Record<string, unknown>,
): { path: string; qs: IDataObject; missing: string[] } {
	let path = endpoint.trim();
	if (!path.startsWith('/')) path = `/${path}`;
	const qs: IDataObject = {};
	const used = new Set<string>();
	path = path.replace(/\{([^}]+)\}/g, (match, name: string) => {
		const value = toParamString(params[name]);
		if (value === undefined) return match;
		used.add(name);
		return encodeURIComponent(value);
	});
	for (const [name, raw] of Object.entries(params)) {
		if (used.has(name) || name === '') continue;
		const value = toParamString(raw);
		if (value !== undefined) qs[name] = value;
	}
	const missing = Array.from(path.matchAll(/\{([^}]+)\}/g), (m) => m[1]);
	return { path, qs, missing };
}

function getPath(source: unknown, dotPath: string): unknown {
	let current: unknown = source;
	for (const key of dotPath.split('.').filter(Boolean)) {
		if (current === null || typeof current !== 'object') return undefined;
		current = (current as IDataObject)[key];
	}
	return current;
}

/**
 * Finds the list to split. With a field path, that field. Without one: `data`
 * when it is a list, else the first list inside `data`.
 */
export function findList(body: unknown, field: string): unknown[] | undefined {
	if (field.trim() !== '') {
		const value = getPath(body, field.trim());
		return Array.isArray(value) ? value : undefined;
	}
	if (Array.isArray(body)) return body;
	const data = getPath(body, 'data');
	if (Array.isArray(data)) return data;
	if (data && typeof data === 'object') {
		for (const value of Object.values(data as IDataObject)) {
			if (Array.isArray(value)) return value;
		}
	}
	return undefined;
}

export interface FlowSummary {
	id: string;
	name: string;
	saved?: boolean;
}

/** Saved flows of the key's owner, as a dropdown. Drafts are not offered outside. */
export async function getFlowOptions(ctx: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const { body } = await maviapiRequest(ctx, '/v1/me/flows', {}, { requireKey: true });
	const list = Array.isArray(body) ? body : (body as { flows?: unknown })?.flows;
	const flows = (Array.isArray(list) ? list : []) as FlowSummary[];
	return flows
		.filter((flow) => flow.saved === true)
		.map((flow) => ({ name: flow.name || flow.id, value: flow.id }));
}

export interface FlowRow {
	id: string;
	at: string;
	data: IDataObject;
}

export interface FlowRowsPage {
	flow?: { id: string; name: string };
	fields?: string[];
	rows?: FlowRow[];
	next?: string | null;
}

/** A row as an n8n item: the flow's own field names, plus the row id and time. */
export function rowToJson(row: FlowRow): IDataObject {
	return { ...row.data, row_id: row.id, row_at: row.at };
}
