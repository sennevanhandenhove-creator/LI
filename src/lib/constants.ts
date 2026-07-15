// Client-safe shared constants (no server-only imports here).

// LinkedIn invitation notes are capped at 300 characters; we keep a little
// headroom so drafts never get truncated at send time.
export const CONNECTION_NOTE_LIMIT = 280;
