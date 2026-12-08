import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	buildCall,
	creditsFromHeaders,
	findList,
	type FlowRow,
	type FlowRowsPage,
	getEndpoints,
	getFlowOptions,
	maviapiRequest,
	rowToJson,
	SITE_URL,
} from './GenericFunctions';

interface CatalogApi {
	slug: string;
	name: string;
	description?: string;
	endpoint_count?: number;
}

function truncate(text: string | undefined, max: number): string | undefined {
	if (!text) return undefined;
	const firstParagraph = text.split('\n\n')[0];
	return firstParagraph.length > max ? `${firstParagraph.slice(0, max - 3)}...` : firstParagraph;
}

function toItems(values: unknown[], itemIndex: number, extra: IDataObject): INodeExecutionData[] {
	return values.map((value) => ({
		json:
			value && typeof value === 'object' && !Array.isArray(value)
				? { ...(value as IDataObject), ...extra }
				: { value: value as IDataObject[keyof IDataObject], ...extra },
		pairedItem: { item: itemIndex },
	}));
}

export class Maviapi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'maviapi',
		name: 'maviapi',
		icon: { light: 'file:maviapi.svg', dark: 'file:maviapi.dark.svg' },
		group: ['input'],
		version: 1,
		subtitle:
			'={{ $parameter["operation"] === "callEndpoint" ? ($parameter["api"].value || "") + ($parameter["endpoint"] || "") : $parameter["operation"] === "getApi" ? "Get " + ($parameter["api"].value || "API") : "List APIs" }}',
		description:
			'Live JSON from websites that have no official API (flights, hotels, shops, events and more)',
		defaults: {
			name: 'maviapi',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'maviapiApi',
				required: false,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'API', value: 'api' },
					{ name: 'Flow', value: 'flow' },
				],
				default: 'api',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['api'],
					},
				},
				options: [
					{
						name: 'Call Endpoint',
						value: 'callEndpoint',
						description: 'Call an endpoint of a maviapi site API and get its JSON',
						action: 'Call an endpoint',
					},
					{
						name: 'Get',
						value: 'getApi',
						description: 'Get one API with its endpoints and their parameters',
						action: 'Get an API',
					},
					{
						name: 'List APIs',
						value: 'listApis',
						description: 'List the APIs in the maviapi catalog',
						action: 'List the API catalog',
					},
				],
				default: 'callEndpoint',
			},

			// Flow
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['flow'],
					},
				},
				options: [
					{
						name: 'Get Rows',
						value: 'getRows',
						description: 'Get the finished rows of a flow, newest first',
						action: 'Get rows of a flow',
					},
					{
						name: 'Run',
						value: 'runFlow',
						description: 'Start a run of a flow, or send it rows when it starts by a call',
						action: 'Run a flow',
					},
				],
				default: 'getRows',
			},
			{
				displayName: 'Flow Name or ID',
				name: 'flowId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getFlows',
				},
				default: '',
				required: true,
				description:
					'Only saved flows are listed. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: {
					show: {
						resource: ['flow'],
					},
				},
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['getRows'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['getRows'],
						returnAll: [false],
					},
				},
			},
			{
				displayName: 'Rows to Run',
				name: 'runRows',
				type: 'number',
				typeOptions: {
					minValue: 0,
				},
				default: 0,
				description:
					'For a flow that starts from a list: the most rows to take. Use 0 to take the flow own setting.',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['runFlow'],
					},
				},
			},
			{
				displayName: 'Send Input Rows',
				name: 'sendInput',
				type: 'boolean',
				default: false,
				description:
					'Whether to send rows to a flow that starts by a call, the way its address takes them. Leave off for a flow that starts from a list.',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['runFlow'],
					},
				},
			},
			{
				displayName: 'Input Rows (JSON)',
				name: 'inputRows',
				type: 'json',
				default: '[{}]',
				required: true,
				description: 'One object or a list of up to 100 objects, each up to 32 KB',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['runFlow'],
						sendInput: [true],
					},
				},
			},
			{
				displayName: 'Wait (Seconds)',
				name: 'wait',
				type: 'number',
				typeOptions: {
					minValue: 0,
					maxValue: 25,
				},
				default: 0,
				description:
					'Hold the answer until the run ends, up to this many seconds, and then return its rows. Use 0 to return at once.',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['runFlow'],
					},
				},
			},
			{
				displayName: 'Split Rows Into Items',
				name: 'splitRows',
				type: 'boolean',
				default: false,
				description:
					'Whether to output one item per finished row instead of one item with the run and its rows. Only applies when the run ended within Wait.',
				displayOptions: {
					show: {
						resource: ['flow'],
						operation: ['runFlow'],
					},
				},
			},

			// Call Endpoint and Get API
			{
				displayName: 'API',
				name: 'api',
				type: 'resourceLocator',
				default: { mode: 'list', value: '' },
				required: true,
				description: 'The site API to use',
				displayOptions: {
					show: {
						operation: ['callEndpoint', 'getApi'],
					},
				},
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						placeholder: 'Select an API...',
						typeOptions: {
							searchListMethod: 'searchApis',
							searchable: true,
						},
					},
					{
						displayName: 'By Slug',
						name: 'slug',
						type: 'string',
						placeholder: 'e.g. kiwi',
						validation: [
							{
								type: 'regex',
								properties: {
									regex: '^[a-z0-9][a-z0-9-]*$',
									errorMessage: 'A slug is lower case letters, digits and dashes, e.g. kiwi',
								},
							},
						],
					},
				],
			},

			// Call Endpoint
			{
				displayName: 'Endpoint Name or ID',
				name: 'endpoint',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getEndpointOptions',
					loadOptionsDependsOn: ['api.value'],
				},
				default: '',
				required: true,
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: {
					show: {
						operation: ['callEndpoint'],
					},
				},
			},
			{
				displayName: 'Specify Parameters',
				name: 'specifyParameters',
				type: 'options',
				options: [
					{
						name: 'Using Fields Below',
						value: 'keypair',
					},
					{
						name: 'Using JSON',
						value: 'json',
					},
				],
				default: 'keypair',
				description: 'How to give the endpoint parameters',
				displayOptions: {
					show: {
						operation: ['callEndpoint'],
					},
				},
			},
			{
				displayName: 'Parameters',
				name: 'parameters',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
				},
				placeholder: 'Add Parameter',
				default: { parameter: [] },
				description:
					'Query and path parameters of the endpoint. Path parameters such as {ID} are filled into the path, the rest go into the query string.',
				displayOptions: {
					show: {
						operation: ['callEndpoint'],
						specifyParameters: ['keypair'],
					},
				},
				options: [
					{
						name: 'parameter',
						displayName: 'Parameter',
						values: [
							{
								displayName: 'Name or ID',
								name: 'name',
								type: 'options',
								typeOptions: {
									loadOptionsMethod: 'getParameterOptions',
									loadOptionsDependsOn: ['api.value', 'endpoint'],
								},
								default: '',
								description:
									'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
							},
							{
								displayName: 'Value',
								name: 'value',
								type: 'string',
								default: '',
								description: 'Leave empty to use the endpoint default',
							},
						],
					},
				],
			},
			{
				displayName: 'Parameters (JSON)',
				name: 'parametersJson',
				type: 'json',
				default: '{}',
				required: true,
				description:
					'An object of parameter names and values, e.g. {"from": "london", "to": "istanbul"}',
				displayOptions: {
					show: {
						operation: ['callEndpoint'],
						specifyParameters: ['json'],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['callEndpoint'],
					},
				},
				options: [
					{
						displayName: 'Field to Split',
						name: 'splitField',
						type: 'string',
						default: '',
						placeholder: 'e.g. data.itineraries',
						description:
							'Dot path of the list to split. Leave empty to split data when it is a list, else the first list inside data.',
						displayOptions: {
							show: {
								splitIntoItems: [true],
							},
						},
					},
					{
						displayName: 'Include Credit Cost',
						name: 'includeCredits',
						type: 'boolean',
						default: false,
						description:
							'Whether to add the credits the call cost (from the x-maviapi-credits header) as _credits on each item',
					},
					{
						displayName: 'Split Into Items',
						name: 'splitIntoItems',
						type: 'boolean',
						default: false,
						description:
							'Whether to output one item per row of the result list instead of one item with the whole answer',
					},
				],
			},

			// List APIs
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: true,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						resource: ['api'],
						operation: ['listApis'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						resource: ['api'],
						operation: ['listApis'],
						returnAll: [false],
					},
				},
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				placeholder: 'e.g. flights',
				description: 'Only return APIs whose name, slug or description contains this text',
				displayOptions: {
					show: {
						resource: ['api'],
						operation: ['listApis'],
					},
				},
			},
		],
	};

	methods = {
		listSearch: {
			async searchApis(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const { body } = await maviapiRequest(this, '/v1/apis');
				const term = (filter ?? '').trim().toLowerCase();
				const apis = ((Array.isArray(body) ? body : []) as CatalogApi[]).filter(
					(api) =>
						term === '' ||
						api.slug.toLowerCase().includes(term) ||
						api.name.toLowerCase().includes(term) ||
						(api.description ?? '').toLowerCase().includes(term),
				);
				return {
					results: apis.map((api) => ({
						name: `${api.name} (${api.slug})`,
						value: api.slug,
						url: `${SITE_URL}/apis/${api.slug}`,
						description: truncate(api.description, 200),
					})),
				};
			},
		},

		loadOptions: {
			async getFlows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await getFlowOptions(this);
			},

			async getEndpointOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const slug = this.getCurrentNodeParameter('api', { extractValue: true }) as string;
				if (!slug) return [];
				const endpoints = await getEndpoints(this, slug);
				return endpoints.map((endpoint) => ({
					name: `${endpoint.summary} (GET ${endpoint.path})`,
					value: endpoint.path,
					description: [
						truncate(endpoint.description, 240),
						endpoint.credits !== undefined ? `${endpoint.credits} credits a call.` : undefined,
					]
						.filter(Boolean)
						.join(' '),
				}));
			},

			async getParameterOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const slug = this.getCurrentNodeParameter('api', { extractValue: true }) as string;
				const path = this.getCurrentNodeParameter('endpoint') as string;
				if (!slug || !path) return [];
				const endpoint = (await getEndpoints(this, slug)).find((e) => e.path === path);
				if (!endpoint) return [];
				return endpoint.parameters.map((param) => {
					const notes = [
						param.in === 'path' ? 'Path parameter, required.' : undefined,
						param.enum ? `One of: ${param.enum.join(', ')}.` : undefined,
						param.default !== undefined && param.default !== null
							? `Default: ${String(param.default)}.`
							: undefined,
					].filter(Boolean);
					return {
						name: param.required ? `${param.name} (required)` : param.name,
						value: param.name,
						description: [param.description, ...notes].filter(Boolean).join(' '),
					};
				});
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i, 'api') as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource === 'flow') {
					const flowId = (this.getNodeParameter('flowId', i) as string).trim();
					if (!flowId) {
						throw new NodeOperationError(this.getNode(), 'Choose a flow', { itemIndex: i });
					}
					const flowPath = `/v1/me/flows/${encodeURIComponent(flowId)}`;

					if (operation === 'getRows') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
						const rows: FlowRow[] = [];
						let cursor: string | null | undefined;
						do {
							const qs: IDataObject = { limit: Math.min(100, limit - rows.length) };
							if (cursor) qs.cursor = cursor;
							const { body } = await maviapiRequest(this, `${flowPath}/rows`, qs, {
								requireKey: true,
								itemIndex: i,
							});
							const page = (body ?? {}) as FlowRowsPage;
							rows.push(...(page.rows ?? []));
							cursor = page.next;
						} while (cursor && rows.length < limit);
						for (const row of rows.slice(0, limit)) {
							returnData.push({ json: rowToJson(row), pairedItem: { item: i } });
						}
						continue;
					}

					if (operation !== 'runFlow') {
						throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
							itemIndex: i,
						});
					}

					const requestBody: IDataObject = {};
					const runRows = this.getNodeParameter('runRows', i) as number;
					if (runRows > 0) requestBody.rows = runRows;
					const wait = this.getNodeParameter('wait', i) as number;
					if (wait > 0) requestBody.wait = wait;
					const sendInput = this.getNodeParameter('sendInput', i) as boolean;
					const rawInput = sendInput ? (this.getNodeParameter('inputRows', i, '') as unknown) : '';
					let input: unknown = rawInput;
					if (typeof rawInput === 'string') {
						try {
							input = rawInput.trim() === '' ? undefined : JSON.parse(rawInput);
						} catch {
							throw new NodeOperationError(this.getNode(), 'Input Rows (JSON) is not valid JSON', {
								itemIndex: i,
							});
						}
					}
					if (input !== undefined && input !== null && input !== '') {
						if (typeof input !== 'object') {
							throw new NodeOperationError(
								this.getNode(),
								'Input Rows (JSON) must be an object or a list of objects',
								{ itemIndex: i },
							);
						}
						requestBody.input = input as IDataObject;
					}

					const { body } = await maviapiRequest(
						this,
						`${flowPath}/run`,
						{},
						{
							requireKey: true,
							itemIndex: i,
							method: 'POST',
							body: requestBody,
						},
					);
					const answer = (body ?? {}) as IDataObject & { rows?: FlowRow[] };
					const splitRows = this.getNodeParameter('splitRows', i) as boolean;
					if (splitRows && answer.done === true && Array.isArray(answer.rows)) {
						for (const row of answer.rows) {
							returnData.push({
								json: { ...rowToJson(row), run_id: (answer.run as IDataObject | undefined)?.id },
								pairedItem: { item: i },
							});
						}
					} else {
						returnData.push({ json: answer, pairedItem: { item: i } });
					}
					continue;
				}

				if (operation === 'listApis') {
					const returnAll = this.getNodeParameter('returnAll', i) as boolean;
					const search = (this.getNodeParameter('search', i, '') as string).trim().toLowerCase();
					const { body } = await maviapiRequest(this, '/v1/apis', {}, { itemIndex: i });
					let apis = (Array.isArray(body) ? body : []) as IDataObject[];
					if (search !== '') {
						apis = apis.filter((api) =>
							[api.slug, api.name, api.description].some((v) =>
								String(v ?? '')
									.toLowerCase()
									.includes(search),
							),
						);
					}
					if (!returnAll) {
						const limit = this.getNodeParameter('limit', i) as number;
						apis = apis.slice(0, limit);
					}
					returnData.push(...toItems(apis, i, {}));
					continue;
				}

				const slug = this.getNodeParameter('api', i, '', { extractValue: true }) as string;
				if (!slug) {
					throw new NodeOperationError(this.getNode(), 'Choose an API', { itemIndex: i });
				}

				if (operation === 'getApi') {
					const { body } = await maviapiRequest(
						this,
						`/v1/apis/${encodeURIComponent(slug)}`,
						{},
						{ itemIndex: i },
					);
					const endpoints = await getEndpoints(this, slug, i);
					returnData.push({
						json: {
							...((body ?? {}) as IDataObject),
							page_url: `${SITE_URL}/apis/${slug}`,
							openapi_url: `https://api.maviapi.com/v1/apis/${slug}/openapi.json`,
							call_base_url: `https://api.maviapi.com/v1/sites/${slug}`,
							endpoints: endpoints as unknown as IDataObject[],
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation !== 'callEndpoint') {
					throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
						itemIndex: i,
					});
				}

				const endpoint = (this.getNodeParameter('endpoint', i) as string).trim();
				if (!endpoint) {
					throw new NodeOperationError(this.getNode(), 'Choose an endpoint', { itemIndex: i });
				}

				const specifyParameters = this.getNodeParameter('specifyParameters', i) as string;
				let params: Record<string, unknown> = {};
				if (specifyParameters === 'json') {
					const raw = this.getNodeParameter('parametersJson', i, '{}') as unknown;
					let parsed: unknown = raw;
					if (typeof raw === 'string') {
						try {
							parsed = raw.trim() === '' ? {} : JSON.parse(raw);
						} catch {
							throw new NodeOperationError(this.getNode(), 'Parameters (JSON) is not valid JSON', {
								itemIndex: i,
							});
						}
					}
					if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
						throw new NodeOperationError(
							this.getNode(),
							'Parameters (JSON) must be an object, e.g. {"q": "paris"}',
							{ itemIndex: i },
						);
					}
					params = parsed as Record<string, unknown>;
				} else {
					const collection = this.getNodeParameter('parameters', i, {}) as {
						parameter?: Array<{ name: string; value: unknown }>;
					};
					for (const { name, value } of collection.parameter ?? []) {
						if (name) params[name] = value;
					}
				}

				const call = buildCall(endpoint, params);
				if (call.missing.length > 0) {
					throw new NodeOperationError(
						this.getNode(),
						`Set the ${call.missing.join(', ')} parameter: it is part of the endpoint path`,
						{ itemIndex: i },
					);
				}

				const options = this.getNodeParameter('options', i, {}) as {
					splitIntoItems?: boolean;
					splitField?: string;
					includeCredits?: boolean;
				};

				const response = await maviapiRequest(
					this,
					`/v1/sites/${encodeURIComponent(slug)}${call.path}`,
					call.qs,
					{ requireKey: true, itemIndex: i },
				);

				const extra: IDataObject = {};
				if (options.includeCredits) {
					const credits = creditsFromHeaders(response.headers);
					if (credits !== undefined) extra._credits = credits;
				}

				if (options.splitIntoItems) {
					const list = findList(response.body, options.splitField ?? '');
					if (!list) {
						throw new NodeOperationError(
							this.getNode(),
							options.splitField
								? `The answer has no list at ${options.splitField}`
								: 'The answer has no list to split',
							{
								itemIndex: i,
								description:
									'Set Field to Split to the dot path of the list, e.g. data.itineraries, or turn Split Into Items off.',
							},
						);
					}
					returnData.push(...toItems(list, i, extra));
				} else {
					returnData.push(...toItems([response.body], i, extra));
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Both constructors hand back an error that is already of their type.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
