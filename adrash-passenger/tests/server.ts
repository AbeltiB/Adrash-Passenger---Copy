// Stands in for the Adrash API. Tests say what each address answers; nothing
// ever leaves this computer.

import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

export interface Request {
    method: string;
    path: string;
    query: Record<string, string>;
    body: Record<string, unknown>;
    headers: Record<string, string>;
}

class Reply {
    constructor(readonly status: number, readonly body: unknown) {}
}

/** An answer that is not a plain success. */
export const reply = (status: number, body: unknown = {}) => new Reply(status, body);

/** One page of a long list. */
export const page = (items: unknown[], currentPage = 1, totalPages = 1) =>
    reply(200, { success: true, data: items, errors: [], meta: { currentPage, totalPages } });

/** An answer that never arrives: the connection drops. */
export const dropped = Symbol('dropped');

type Handler = (req: Request) => unknown;
let handlers: { route: string; handler: Handler }[] = [];

export const server = {
    offline: false,
    requests: [] as Request[],

    /** `route` is a method and path, where * stands for one part: 'GET /bookings/*'. */
    on(route: string, answer: Handler | object): void {
        handlers.unshift({ route, handler: typeof answer === 'function' ? answer as Handler : () => answer });
    },

    /** How often a route was asked for. */
    count(route: string): number {
        return this.requests.filter((r) => matches(route, r)).length;
    },

    reset(): void {
        this.offline = false;
        this.requests = [];
        handlers = [];
    },
};

function matches(route: string, req: Request): boolean {
    const wanted = route.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+');
    return new RegExp(`^${wanted}$`).test(`${req.method} ${req.path}`);
}

async function answer(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    await new Promise((resolve) => { setImmediate(resolve); });

    const url = new URL(axios.getUri(config), 'http://api.test');
    const req: Request = {
        method:  (config.method ?? 'get').toUpperCase(),
        path:    url.pathname.replace(/^\/api\/v1/, ''),
        query:   Object.fromEntries(url.searchParams),
        body:    typeof config.data === 'string' ? JSON.parse(config.data) : config.data ?? {},
        headers: Object.fromEntries(Object.entries(config.headers.toJSON()).map(([k, v]) => [k.toLowerCase(), String(v)])),
    };
    const lost = () => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    if (server.offline) throw lost();
    server.requests.push(req);

    const found = handlers.find((h) => matches(h.route, req));
    const result = found ? await found.handler(req) : reply(404, { detail: `No answer set for ${req.method} ${req.path}` });
    if (result === dropped) throw lost();

    const { status, body } = result instanceof Reply
        ? result
        : reply(200, { success: true, data: result, errors: [], meta: { currentPage: 1, totalPages: 1 } });
    const response: AxiosResponse = { status, statusText: '', data: body, headers: {}, config, request: {} };
    if (status >= 400) throw new AxiosError(`Status ${status}`, undefined, config, {}, response);
    return response;
}

// Set before the app creates its own client, which copies these defaults.
axios.defaults.adapter = answer;
