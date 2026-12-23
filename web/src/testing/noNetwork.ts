/**
 * Loaded before every test file: the tests make no real network requests. An unstubbed `fetch` answers "not found",
 * which is what the loaders see for a file that is not there; a test that needs more stubs `fetch` itself.
 */
globalThis.fetch = (() => Promise.resolve(new Response('', { status: 404 }))) as typeof fetch;
