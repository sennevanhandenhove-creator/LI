import type { Settings } from "./types";

// The default targeting reflects the initial brief: grow presence in
// Belgium & Luxembourg and with Cisco & Splunk. Everything is editable
// from the Settings page.
export const DEFAULT_SETTINGS: Settings = {
  profile: {
    name: "",
    headline: "",
    about: "",
    voice:
      "Warm, concise, and genuinely curious. I add a specific insight or question rather than generic praise. I avoid buzzwords and never sound like a bot.",
  },
  audiences: [
    { id: "aud_be", label: "Belgium", type: "location", value: "Belgium", enabled: true },
    { id: "aud_lu", label: "Luxembourg", type: "location", value: "Luxembourg", enabled: true },
    { id: "aud_cisco", label: "Cisco", type: "company", value: "Cisco", enabled: true },
    { id: "aud_splunk", label: "Splunk", type: "company", value: "Splunk", enabled: true },
  ],
  keywords: [
    "observability",
    "networking",
    "cybersecurity",
    "SIEM",
    "cloud",
    "SASE",
    "automation",
    "SOC",
  ],
  caps: {
    likes: 25,
    comments: 10,
    connects: 15,
  },
  llmEnabled: true,
};
