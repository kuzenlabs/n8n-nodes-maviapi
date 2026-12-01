import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class MaviapiApi implements ICredentialType {
	name = 'maviapiApi';

	displayName = 'Maviapi API';

	icon: Icon = {
		light: 'file:../nodes/Maviapi/maviapi.svg',
		dark: 'file:../nodes/Maviapi/maviapi.dark.svg',
	};

	documentationUrl = 'https://github.com/kuzenlabs/n8n-nodes-maviapi#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'mvk_live_...',
			description:
				'Your maviapi API key. Create one at https://maviapi.com/dashboard/keys (the Free plan needs no card).',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// GET /v1/me/key describes the key itself and costs no credits.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.maviapi.com',
			url: '/v1/me/key',
			method: 'GET',
		},
	};
}
