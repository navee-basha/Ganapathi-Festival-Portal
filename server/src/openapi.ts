import { z } from 'zod';
import { docs } from './lib/api.js';

const schema = (s: z.ZodType) => { const { $schema, ...rest } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as any; return rest; };
/** Built from the same definitions that check every request, so it cannot go out of date. */
export function openapi() {
  const paths: Record<string, any> = {};
  for (const { method, path, o } of docs) {
    const url = path.replace(/:(\w+)/g, '{$1}').replace(/(.)\/$/, '$1');
    const parameters: any[] = [...path.matchAll(/:(\w+)/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: m[1] === 'id' ? 'integer' : 'string' } }));
    if (o.query) { const q = schema(o.query); for (const [name, s] of Object.entries(q.properties ?? {})) parameters.push({ name, in: 'query', required: !!q.required?.includes(name), schema: s }); }
    if (o.roles && method !== 'get') parameters.push({ name: 'X-CSRF-Token', in: 'header', required: true, schema: { type: 'string' }, description: 'From GET /api/auth/me' });
    const body = o.body ? schema(o.body) : undefined;
    const error = (description: string) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
    (paths[url] ??= {})[method] = {
      tags: [o.tag], summary: o.summary, parameters,
      description: o.roles ? `Roles: ${o.roles === 'any' ? 'any logged-in person' : o.roles.join(', ')}${o.perm ? `. Officers need the permission "${o.perm}"` : ''}` : 'Public',
      security: o.roles ? [{ session: [] }] : [],
      ...(o.file ? { requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { ...body?.properties, [o.file]: { type: 'string', format: 'binary' } }, required: body?.required } } } } }
        : body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
      responses: {
        [o.status ?? 200]: { description: 'Success', content: { [o.produces ?? 'application/json']: {} } }, 400: error('Invalid input'), 429: error('Too many requests'),
        ...(o.roles ? { 401: error('Login required'), 403: error('No access'), 404: error('Not found, or not yours') } : {}), ...(method !== 'get' ? { 409: error('Not possible in the current state') } : {}),
      },
    };
  }
  return {
    openapi: '3.1.0', info: { title: 'Ganapathi Festival Portal API', version: '1.0.0', description: 'Errors always look like {"error":{"code","message","fields"}}. The code is translated by the website.' }, paths,
    components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'gfp_session' } }, schemas: { Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' } } } } } } } },
  };
}
