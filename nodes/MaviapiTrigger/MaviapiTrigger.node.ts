import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	type FlowRow,
	type FlowRowsPage,
	getFlowOptions,
	maviapiRequest,
	rowToJson,
} from '../Maviapi/GenericFunctions';

// How many ids the node remembers. Newer rows come first, so old ids drop off the end.
const MAX_SEEN = 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

export class MaviapiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'maviapi Trigger',
		name: 'maviapiTrigger',
		icon: { light: 'file:maviapi.svg', dark: 'file:maviapi.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{ "New row in a flow" }}',
		description: 'Starts the workflow when a maviapi flow finishes a new row',
		defaults: {
			name: 'maviapi Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'maviapiApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'New Row in a Flow',
						value: 'newRow',
						description: 'A saved flow finished a row you have not seen yet',
					},
				],
				default: 'newRow',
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
			},
		],
	};

	methods = {
		loadOptions: {
			async getFlows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await getFlowOptions(this);
			},
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const flowId = (this.getNodeParameter('flowId') as string).trim();
		if (!flowId) {
			throw new NodeOperationError(this.getNode(), 'Choose a flow');
		}
		const path = `/v1/me/flows/${encodeURIComponent(flowId)}/rows`;

		// Manual run (the Test step button): return the newest row even if it was seen.
		if (this.getMode() === 'manual') {
			const { body } = await maviapiRequest(this, path, { limit: 1 }, { requireKey: true });
			const rows = ((body ?? {}) as FlowRowsPage).rows ?? [];
			if (rows.length === 0) return null;
			return [this.helpers.returnJsonArray(rows.map(rowToJson))];
		}

		const staticData = this.getWorkflowStaticData('node') as {
			flowId?: string;
			seen?: string[];
		};

		// First poll, or another flow than last time: remember what is there, send nothing.
		const firstRun = staticData.flowId !== flowId || staticData.seen === undefined;
		const seen = new Set<string>(firstRun ? [] : (staticData.seen ?? []));

		const fresh: FlowRow[] = [];
		const newestIds: string[] = [];
		let cursor: string | null | undefined;
		let pages = 0;
		let reachedSeen = false;
		do {
			const qs: IDataObject = { limit: PAGE_SIZE };
			if (cursor) qs.cursor = cursor;
			const { body } = await maviapiRequest(this, path, qs, { requireKey: true });
			const page = (body ?? {}) as FlowRowsPage;
			for (const row of page.rows ?? []) {
				newestIds.push(row.id);
				if (seen.has(row.id)) {
					reachedSeen = true;
				} else {
					fresh.push(row);
				}
			}
			cursor = page.next;
			pages++;
		} while (cursor && !reachedSeen && !firstRun && pages < MAX_PAGES);

		const merged = [...newestIds, ...seen].filter((id, index, all) => all.indexOf(id) === index);
		staticData.flowId = flowId;
		staticData.seen = merged.slice(0, MAX_SEEN);

		if (firstRun || fresh.length === 0) return null;

		// Oldest first, so the workflow sees rows in the order they finished.
		fresh.reverse();
		return [this.helpers.returnJsonArray(fresh.map(rowToJson))];
	}
}
