// Full approved config: <1.27M UTF-16 units, at most 6 JSON bytes per unit,
// plus bounded field names, identifiers, resource/actor/timestamp metadata (<64KiB).
// Thus even a fully JSON-escaped record fits 8MiB; collections are also byte-bounded.
export const AI_REQUEST_BYTES=8*1024*1024;
export const AI_RESPONSE_BYTES=9*1024*1024;
export const AI_PAGE_BYTES=8*1024*1024;
export const AI_PAGE_ROWS=20;
